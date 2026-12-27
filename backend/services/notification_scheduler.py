import logging
from datetime import date, datetime, time, timedelta, timezone

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

from config import get_settings
from database import get_supabase
from services import notification_service as ns
from services import water_link
from services.daytime_service import local_now
from services.db_tolerance import describe_db_error, is_transient_db_error, sweep_guard
from services.effective_targets import effective_calorie_target
from services.notification_copy import label, notification_text
from services.push_service import send_to_user
from services.streak_service import days_from_summary, on_target

logger = logging.getLogger("notification_scheduler")

# How often the sweep runs, as minutes past the hour. MUST stay an exact
# divisor of 60: the sweep is scheduled on a WALL-CLOCK cron trigger
# (":00, :02, :04, …" — see register_job), so a non-divisor would leave an
# uneven gap straddling the top of the hour.
#
# Why cron and not APScheduler's "interval" trigger: "interval" anchors its
# very first fire to the moment the process started, then repeats from
# there — so every redeploy silently reshuffles the sweep's phase, and an
# "HH:MM" reminder ends up landing a different, arbitrary 0–N minutes past
# the hour after each deploy (the single biggest reason the timing "feels
# off" — it's not just late, it's inconsistently late). A cron trigger has
# no process-start anchor: worst-case lateness for a fixed-time reminder is
# a predictable, deploy-independent "< CHECK_INTERVAL_MINUTES".
#
# 2 minutes (down from 5) keeps both fixed-time and interval-mode reminders
# inside a 2-minute window of when the user asked for them. What makes that
# cadence affordable is that a tick normally costs only three batched reads,
# whatever the number of users — see "Keeping the sweep cheap" below.
CHECK_INTERVAL_MINUTES = 2

_DEFAULT_REMINDER_TIME = time(19, 0)
_DEFAULT_QUIET_START = time(22, 0)
_DEFAULT_QUIET_END = time(8, 0)
_DEFAULT_INTERVAL_HOURS = 4

# Deep-link target per notification kind — tapping the notification should
# land the user on the relevant screen, not a bare dashboard. Value is
# resolved against the PWA's own scope by frontend/sw.js's notificationclick
# handler (so it's correct for both a root and a project-subpath GH Pages
# deploy), and read as a `?view=` query param by src/router/routes.ts on boot. Any kind not
# listed falls through to "/" (the dashboard) — unchanged behaviour.
_DEEP_LINK_BY_KIND = {"weekly_recap": "?view=weekly_recap"}

# How long each is worth delivering to a phone that was off (push_service).
_HOURS = 3600
_TTL_BY_KIND = {"daily_reminder": 4 * _HOURS, "food_nudge": 2 * _HOURS, "water_nudge": 2 * _HOURS, "discover_pick": 2 * _HOURS}

# When each of Ollie's own was last sent: one of each a day.
_OLLIES = {"food_nudge": "last_food_nudge_sent", "water_nudge": "last_water_nudge_sent", "discover_pick": "last_discover_pick_sent"}


# Transient-vs-real error classification is shared with pet_scheduler (and
# any future sweep) — see services/db_tolerance.py for the failure it was
# written against and why the two are logged differently.

# --- Keeping the sweep cheap (2026-10-01 log-ingestion audit) ---------------
#
# Every Supabase request leaves a log line that counts toward the project's
# Log Ingestion quota (1 GB/month on the free plan). Measured before this
# change: ~434 requests an hour, around the clock, ~82% of the project's
# entire traffic — with nobody using the app at all. It came from this sweep
# doing a fixed set of reads for every push-enabled user on every 2-minute
# tick: a profile, today's food, today's water, at 3am as much as at 3pm, and
# for users who had no device to send to (2 of the 3 push-enabled accounts at
# the time). The sweep now reads only what can still change a decision:
#
#   1. Users with no push_subscriptions row are skipped before anything else
#      is read. Nothing can reach them, so nothing about them matters.
#   2. Profiles are read in ONE query for every remaining user, not one each.
#   3. Each of Ollie's own first asks whether it could be sent at all now (the
#      hour, how many went out today); only then are the day's rows read. When
#      this person usually eats is read once a day (_USUAL).
#   4. A query answer that settles a nudge for the rest of the day (food was
#      logged, the water target was met, too little budget left for dinner)
#      is remembered for that local day — see _SETTLED_TODAY.
#   5. A send that fails is retried after _SEND_RETRY_BACKOFF, not on the
#      very next tick — see _RETRY_AFTER.
#
# Both dicts below are in-memory, which is fine for the same reason the rest
# of this module is: one process (--workers 1). A restart just forgets them,
# costing at most one extra query or one earlier retry. They hold at most one
# entry per (user, notification kind), overwritten in place, so they cannot
# grow past users x kinds.

# (user_id, kind) -> the user's local date (ISO) on which that kind's
# condition was found settled. Settled means "cannot fire again today":
# deleting the only food log after it was counted would, in principle, make
# the food nudge eligible again — an accepted miss for a once-a-day nudge,
# in exchange for not re-reading the same rows every 2 minutes all evening.
_SETTLED_TODAY: dict[tuple[str, str], str] = {}

# (user_id, kind) -> UTC time before which a failed send is not retried (or, for
# dinner, an empty day not looked at again).
# Without this a failure (all of a user's endpoints erroring, or the device
# row vanishing between the sweep's check and the send) was retried on every
# tick until the nudge window closed — one subscription read plus one call
# to the push service every 2 minutes, for hours.
_RETRY_AFTER: dict[tuple[str, str], datetime] = {}
_SEND_RETRY_BACKOFF = timedelta(minutes=30)


# user_id -> (local date, their usual meals; None: nothing written down all week).
_USUAL: dict[str, tuple[str, list[ns.Meal] | None]] = {}

# user_id -> when something was last sent to them (UTC), to keep them apart.
_LAST_SENT: dict[str, datetime] = {}

# user_id -> when their own reminder was. The database has it too; but if it
# could not take the note, the reminder would come again every two minutes.
_OWN_SENT: dict[str, datetime] = {}


def _is_settled(user_id: str, kind: str, today_str: str) -> bool:
    return _SETTLED_TODAY.get((user_id, kind)) == today_str


def _settle(user_id: str, kind: str, today_str: str) -> None:
    _SETTLED_TODAY[(user_id, kind)] = today_str


def _backing_off(user_id: str, kind: str) -> bool:
    retry_after = _RETRY_AFTER.get((user_id, kind))
    return retry_after is not None and datetime.now(timezone.utc) < retry_after


def _send_and_track(user_id: str, language: str, kind: str, text: str | None = None, **format_args) -> bool:
    """_send, plus the retry bookkeeping: a failure arms the backoff for this
    (user, kind), a success clears it. Returns whether it was delivered."""
    if _send(user_id, language, kind, text or kind, **format_args):
        _RETRY_AFTER.pop((user_id, kind), None)
        _LAST_SENT[user_id] = datetime.now(timezone.utc)
        return True
    _RETRY_AFTER[(user_id, kind)] = datetime.now(timezone.utc) + _SEND_RETRY_BACKOFF
    logger.info("Push %s for user %s was not delivered; next attempt in %s", kind, user_id, _SEND_RETRY_BACKOFF)
    return False


def _reset_sweep_memory() -> None:
    """Tests only: forget settled nudges and retry backoffs."""
    _SETTLED_TODAY.clear()
    _RETRY_AFTER.clear()
    _USUAL.clear()
    _LAST_SENT.clear()
    _OWN_SENT.clear()


def _guard(user_id: str, what: str):
    """One notification kind's queries + send, isolated.

    Per KIND rather than per user: the kinds are independent, so a 504 on the
    water_logs query is no reason to also withhold this user's food nudge or
    tonight's weekly recap. Skipping one kind costs at most
    CHECK_INTERVAL_MINUTES of lateness, since the next sweep re-evaluates it
    from scratch."""
    return sweep_guard(logger, what, user_id)


def _send(user_id: str, language: str, kind: str, text: str, **format_args) -> bool:
    """One notification, once per device (push_service.send_to_user). `kind` is
    also its tag: a new one takes the place of the last of its kind on the
    phone (frontend/public/sw.js). `text` is which of notification_copy's."""
    title, body = notification_text(language, text, **format_args)
    payload = {
        "title": title,
        "body": body,
        "url": _DEEP_LINK_BY_KIND.get(kind, "/"),
        "tag": kind,
        "actions": [{"action": "open", "title": label(language, "open")}],
    }
    if kind == "water_nudge":
        glass = water_link.GLASS_ML
        payload["actions"].insert(0, {"action": "water", "title": label(language, "add_water").format(ml=glass)})
        payload["water"] = {
            "token": water_link.make(user_id),
            "added": label(language, "water_added").replace("{ml}", str(glass)),
            "failed": label(language, "water_failed"),
        }
    if kind in _TTL_BY_KIND:
        return send_to_user(user_id, payload, ttl=_TTL_BY_KIND[kind]) > 0
    return send_to_user(user_id, payload) > 0


def _mark_sent(user_id: str, column: str, value: str) -> None:
    get_supabase().table("notification_preferences").update({column: value}).eq("user_id", user_id).execute()


def _parse_sent_at(value: str | None, local_tz) -> datetime | None:
    """Parses notification_preferences.last_daily_reminder_sent_at (a
    Supabase timestamptz, back as an ISO string) into a datetime in the
    SAME tzinfo as `now` — should_send_daily_reminder requires its `now`/
    `last_sent_at` pair to already share awareness (see that function's own
    docstring), so the conversion happens here, once, rather than inside
    the pure function itself."""
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(local_tz)
    except ValueError:
        return None


def _local(value: str, tz) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(tz)


def _usual_meals(supabase, user_id: str, now: datetime) -> list[ns.Meal] | None:
    """Read once a day. None: nothing written down all week, and somebody who
    has stopped is not to be asked about lunch every day."""
    today = now.date()
    known = _USUAL.get(user_id)
    if known and known[0] == today.isoformat():
        return known[1]
    rows = (
        supabase.table("daily_logs")
        .select("logged_at,log_date,calories")
        .eq("user_id", user_id)
        .gte("log_date", (today - timedelta(days=7)).isoformat())
        .execute()
        .data
        or []
    )
    logs = [(_local(row["logged_at"], now.tzinfo), date.fromisoformat(row["log_date"]), row["calories"]) for row in rows]
    # Not today's: it is not over.
    meals = ns.usual_meals(log for log in logs if log[1] < today) or [ns.ANY_MEAL] if rows else None
    _USUAL[user_id] = (today.isoformat(), meals)
    return meals


def _todays_logs(supabase, user_id: str, now: datetime) -> list[dict]:
    rows = (
        supabase.table("daily_logs")
        .select("logged_at,calories")
        .eq("user_id", user_id)
        .eq("log_date", now.date().isoformat())
        .execute()
        .data
        or []
    )
    return [{"at": _local(row["logged_at"], now.tzinfo), "calories": row["calories"]} for row in rows]


def _process_user(supabase, prefs: dict, profile: dict) -> None:
    """Everything one user may be sent now. `profile` was read for everyone at
    once by the caller. Each kind has its own `_guard`: a hiccup on one's query
    must not withhold the others."""
    user_id = prefs["user_id"]
    now = local_now(profile.get("timezone") or "UTC")
    today_str = now.date().isoformat()
    language = prefs.get("language") or "en"
    quiet = (
        ns.parse_hhmm(prefs.get("quiet_hours_start"), _DEFAULT_QUIET_START),
        ns.parse_hhmm(prefs.get("quiet_hours_end"), _DEFAULT_QUIET_END),
    )
    # "End day": nothing can be written down until midnight.
    day_over = str(profile.get("day_ended_date") or "")[:10] == today_str

    # --- What the user set ------------------------------------------------
    own = prefs.get("daily_reminder_enabled", True)
    repeats = prefs.get("reminder_mode") == "interval"
    own_time = ns.parse_hhmm(prefs.get("daily_reminder_time"), _DEFAULT_REMINDER_TIME)
    own_sent = [at for at in (_parse_sent_at(prefs.get("last_daily_reminder_sent_at"), now.tzinfo), _OWN_SENT.get(user_id)) if at]
    own_sent_at = max(own_sent).astimezone(now.tzinfo) if own_sent else None
    with _guard(user_id, "daily reminder"):
        if (
            not day_over
            and not _backing_off(user_id, "daily_reminder")
            and ns.should_send_daily_reminder(
                enabled=own,
                mode="interval" if repeats else "fixed",
                reminder_time=own_time,
                interval_hours=prefs.get("reminder_interval_hours") or _DEFAULT_INTERVAL_HOURS,
                now=now,
                quiet_start=quiet[0],
                quiet_end=quiet[1],
                last_sent_at=own_sent_at,
            )
            and _send_and_track(user_id, language, "daily_reminder")
        ):
            _OWN_SENT[user_id] = datetime.now(timezone.utc)
            _mark_sent(user_id, "last_daily_reminder_sent_at", datetime.now(timezone.utc).isoformat())

    recap = prefs.get("weekly_recap_enabled", True)
    with _guard(user_id, "weekly recap"):
        if (
            not _is_settled(user_id, "weekly_recap", today_str)
            and not _backing_off(user_id, "weekly_recap")
            and ns.should_send_weekly_recap(
                enabled=recap,
                now=now,
                quiet_start=quiet[0],
                quiet_end=quiet[1],
                already_sent_today=prefs.get("last_weekly_recap_sent") == today_str,
            )
        ):
            _send_recap(supabase, user_id, language, now)

    # --- What Ollie adds --------------------------------------------------
    if day_over or not prefs.get("smart_nudges_enabled", True):
        return
    room = ns.left_for_ollie(
        own_reminder=own and (repeats or not ns.in_quiet_hours(own_time, *quiet)),
        recap=recap and now.weekday() == ns.RECAP_WEEKDAY,
        sent=sum(prefs.get(column) == today_str or _is_settled(user_id, f"{kind} sent", today_str) for kind, column in _OLLIES.items()),
    )
    last_sent = _LAST_SENT.get(user_id)
    if not room or (last_sent and datetime.now(timezone.utc) - last_sent < ns.APART) or (own_sent_at and now - own_sent_at < ns.APART):
        return

    def may(kind: str) -> bool:
        # A project without the column cannot note that it was sent.
        column = _OLLIES[kind]
        return (
            column in prefs
            and prefs[column] != today_str
            and not _is_settled(user_id, kind, today_str)
            and not _is_settled(user_id, f"{kind} sent", today_str)
            and not _backing_off(user_id, kind)
        )

    def send(kind: str, text: str | None = None) -> bool:
        if not _send_and_track(user_id, language, kind, text):
            return False
        # Here too: if the database does not take the note below, it must not
        # be sent again in two minutes.
        _settle(user_id, f"{kind} sent", today_str)
        _mark_sent(user_id, _OLLIES[kind], today_str)
        return True

    # One at a time: they are kept apart (APART).
    with _guard(user_id, "food nudge"):
        # A reminder every few hours is about food already.
        if may("food_nudge") and not (own and repeats) and not ns.in_quiet_hours(now.time(), *quiet):
            meals = _usual_meals(supabase, user_id, now)
            meal = ns.meal_due(meals or [], now, *quiet, own_time if own else None)
            if meal and not _is_settled(user_id, meal.kind, today_str):
                since = meal.since
                if any(log["at"].hour * 60 + log["at"].minute >= since for log in _todays_logs(supabase, user_id, now)):
                    _settle(user_id, meal.kind, today_str)
                elif send("food_nudge", meal.kind):
                    return

    with _guard(user_id, "water nudge"):
        if may("water_nudge") and ns.water_due(now, *quiet):
            rows = (
                supabase.table("water_logs")
                .select("amount_ml,log_date")
                .eq("user_id", user_id)
                .gte("log_date", (now.date() - timedelta(days=6)).isoformat())
                .execute()
                .data
                or []
            )
            today_ml = sum(row["amount_ml"] for row in rows if row["log_date"] == today_str)
            # Only for those who count their water, and are not on pace.
            if not rows or today_ml >= (profile.get("daily_water_ml") or 3000) * ns.WATER_ON_PACE:
                _settle(user_id, "water_nudge", today_str)
            elif send("water_nudge"):
                return

    with _guard(user_id, "discover pick"):
        if may("discover_pick") and ns.dinner_due(now, *quiet):
            logs = _todays_logs(supabase, user_id, now)
            left = effective_calorie_target(profile, now.date()) - sum(log["calories"] for log in logs)
            # What is left is only known once the day has something in it. And
            # from four on, it may well be dinner that was written down.
            if any(log["at"].hour >= ns.DINNER_LOGGED_FROM_HOUR for log in logs) or (logs and left < ns.DINNER_MIN_CALORIES):
                _settle(user_id, "discover_pick", today_str)
            elif logs:
                send("discover_pick")
            else:
                _RETRY_AFTER[(user_id, "discover_pick")] = datetime.now(timezone.utc) + _SEND_RETRY_BACKOFF


def _send_recap(supabase, user_id: str, language: str, now: datetime) -> None:
    """Each day is judged by the target it had, as everywhere (streak_service)."""
    today_str = now.date().isoformat()
    rows = (
        supabase.table("daily_calorie_summary")
        .select("date,calories,target")
        .eq("user_id", user_id)
        .gte("date", (now.date() - timedelta(days=6)).isoformat())
        .execute()
        .data
        or []
    )
    days = [day for day in days_from_summary(rows).values() if day[0] > 0]
    if not days:
        _settle(user_id, "weekly_recap", today_str)  # nothing to look back on
        return
    good = sum(on_target(*day) for day in days)
    text = "weekly_recap_good" if len(days) >= 3 and good * 2 >= len(days) else "weekly_recap"
    if _send_and_track(user_id, language, "weekly_recap", text, adherent=good, logged=len(days)):
        _settle(user_id, "weekly_recap", today_str)
        _mark_sent(user_id, "last_weekly_recap_sent", today_str)


def check_and_send_notifications() -> None:
    """The single sweep the APScheduler job below calls every
    CHECK_INTERVAL_MINUTES. Plain sync function (not async) — same shape as
    cleanup_service.delete_old_logs, which AsyncIOScheduler already runs on
    its default thread-pool executor, so this doesn't block the event loop
    despite using the sync supabase-py client throughout.

    One iteration per user with push_enabled=true; a failure for one user
    (bad timezone data, a transient Supabase hiccup) is caught and logged,
    never allowed to abort the sweep for everyone else — the whole point of
    a background job like this is that nobody is watching it fail in real
    time, so one user's bad row must not silently stop reminders for
    everyone. Nothing raised out of this function: APScheduler would only
    log it and the next tick would run anyway, so an escaping exception buys
    nothing and costs a stack trace that reads like a dead scheduler.
    """
    settings = get_settings()
    if not settings.vapid_configured:
        return  # push not configured on this deploy — nothing to do

    supabase = get_supabase()
    try:
        prefs_rows = supabase.table("notification_preferences").select("*").eq("push_enabled", True).execute().data or []
    except Exception as exc:
        # The one query with no per-user fallback, and the one place a
        # Supabase blip genuinely did take reminders down for EVERYONE: a
        # 504 here used to propagate straight out of the sweep (as an
        # APIError, or as the raw pydantic ValidationError described above),
        # so nobody got notified for that tick. There is nothing to iterate
        # without these rows, so skip this sweep entirely; the next cron
        # tick retries CHECK_INTERVAL_MINUTES later, which for a reminder
        # window measured in hours is not a miss.
        if is_transient_db_error(exc):
            logger.warning("Notification sweep skipped — could not load preferences: %s", describe_db_error(exc))
        else:
            logger.exception("Notification sweep skipped — could not load preferences")
        return

    if not prefs_rows:
        return

    # Two batched reads instead of one profile read per user per tick (see
    # "Keeping the sweep cheap" above). A failure here skips this tick for
    # everyone, exactly like the preferences read: the sweep is idempotent and
    # the next tick is 2 minutes away.
    try:
        user_ids = [prefs["user_id"] for prefs in prefs_rows]
        reachable = {
            row["user_id"]
            for row in (
                supabase.table("push_subscriptions").select("user_id").in_("user_id", user_ids).execute().data or []
            )
        }
        # Push is on in settings but no device is registered (the browser
        # dropped the subscription, or every endpoint was pruned as dead):
        # nothing can reach these users, so nothing about them is read.
        prefs_rows = [prefs for prefs in prefs_rows if prefs["user_id"] in reachable]
        if not prefs_rows:
            return
        profiles_by_id = {
            row["id"]: row
            for row in (
                supabase.table("profiles")
                .select("id,timezone,daily_calories,daily_water_ml,temp_calorie_override,temp_override_date,day_ended_date")
                .in_("id", [prefs["user_id"] for prefs in prefs_rows])
                .execute()
                .data
                or []
            )
        }
    except Exception as exc:
        if is_transient_db_error(exc):
            logger.warning("Notification sweep skipped — could not load devices/profiles: %s", describe_db_error(exc))
        else:
            logger.exception("Notification sweep skipped — could not load devices/profiles")
        return

    for prefs in prefs_rows:
        try:
            _process_user(supabase, prefs, profiles_by_id.get(prefs["user_id"], {}))
        except Exception as exc:
            if is_transient_db_error(exc):
                logger.warning("Skipping user %s this sweep: %s", prefs.get("user_id"), describe_db_error(exc))
            else:
                logger.exception("Notification sweep failed for user %s", prefs.get("user_id"))
            continue


def register_job(scheduler: AsyncIOScheduler) -> None:
    """Adds this sweep to the app's single shared APScheduler instance (see
    main.py's lifespan) — deliberately NOT a second scheduler: this backend
    runs with --workers 1 specifically so in-memory/single-process
    assumptions like this one hold (see backend/Dockerfile's own comment),
    and one AsyncIOScheduler per process is that same assumption applied to
    scheduled jobs.

    Cron (wall-clock aligned to ":00, :02, :04, …") rather than "interval" —
    see CHECK_INTERVAL_MINUTES's comment for why the process-start anchor
    that "interval" carries is what made reminder timing feel arbitrary.
    The scheduler itself runs in UTC; the eligibility checks all convert to
    each user's own local time, so the sweep cadence's zone is irrelevant.

    max_instances=1 — a sweep still running when the next tick fires must
    never stack a second concurrent pass over the same users. coalesce=True
    + misfire_grace_time (a full interval, vs. APScheduler's 1-second
    default) means: a tick the busy event loop delivers a few seconds late
    still runs instead of being dropped, and after real downtime the backend
    runs exactly ONE catch-up sweep on restart — enough for an interval-mode
    reminder that came due while it was down to fire promptly — rather than
    replaying every tick it missed.
    """
    scheduler.add_job(
        check_and_send_notifications,
        CronTrigger(minute=f"*/{CHECK_INTERVAL_MINUTES}", timezone="UTC"),
        id="notification_sweep",
        max_instances=1,
        coalesce=True,
        misfire_grace_time=CHECK_INTERVAL_MINUTES * 60,
    )
    logger.info("Started push-notification sweep (cron, every %d minutes)", CHECK_INTERVAL_MINUTES)
