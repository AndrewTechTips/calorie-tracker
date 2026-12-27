import re
from datetime import date, datetime
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field, StringConstraints


# ---------------------------------------------------------------------------
# Profile cover (TargetsUpdate.profile_banner)
# ---------------------------------------------------------------------------
# Must match frontend/src/settings/profileBanner.ts::BANNER_PRESETS and the files in
# frontend/public/assets/banners/<id>.webp — kept in sync by hand.
PROFILE_BANNER_PRESETS = frozenset({"ember", "aurora", "citrus", "glacier", "iron", "grove"})
# Raster formats only. SVG is deliberately excluded even though the bundled
# presets are SVGs: a user-supplied SVG is a document that can carry script
# and external references, and nothing about a photo needs it.
_PROFILE_BANNER_DATA_URI = re.compile(r"data:image/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}")


def is_valid_profile_banner(value: str) -> bool:
    """True for "" (clear back to the default), "preset:<known id>", or a
    base64 JPEG/PNG/WebP data: URI. Anything else — an unknown preset, a
    URL, an SVG, a javascript: string — is refused before it is stored."""
    if value == "":
        return True
    if value.startswith("preset:"):
        return value[len("preset:"):] in PROFILE_BANNER_PRESETS
    return _PROFILE_BANNER_DATA_URI.fullmatch(value) is not None


# ---------------------------------------------------------------------------
# Targets / profile
# ---------------------------------------------------------------------------
class TargetsUpdate(BaseModel):
    # Upper bounds below are all deliberately generous (no realistic target
    # comes remotely close) — they exist only to stop a single request from
    # writing an absurd value that then bloats every future read of this
    # profile row, not to second-guess a legitimate target.
    daily_calories: float = Field(gt=0, le=20000)
    daily_protein: float = Field(ge=0, le=2000)
    daily_carbs: float = Field(ge=0, le=2000)
    daily_fats: float = Field(ge=0, le=2000)
    # Defaulted (unlike the other daily_* targets above, which are always
    # sent as a complete set by the settings form): a profile row written
    # before this column existed, or a request from a not-yet-migrated
    # Supabase project (see db_tolerance.py), should still validate as a
    # normal profile with a sensible default rather than erroring.
    daily_fiber: float = Field(ge=0, default=30, le=500)
    daily_water_ml: int = Field(gt=0, le=20000)
    # Optional — used only for the dashboard greeting ("Good morning,
    # Andrew"). None/omitted is valid and leaves it unset.
    display_name: Optional[str] = Field(default=None, max_length=40)
    # Optional profile picture, a data: URI (see sql/schema.sql's column
    # comment for why this is stored inline rather than in a Storage
    # bucket). frontend/src/lib/avatar.ts compresses/resizes client-side to a
    # small square JPEG before ever sending this — the generous max_length
    # here is a sanity ceiling against abuse, not the real expected size
    # (~15-40KB base64 in practice), same "upper bounds are generous, not a
    # second-guess of a legitimate value" spirit as every other Field above.
    avatar_url: Optional[str] = Field(default=None, max_length=400000)
    # Settings' profile-card cover (sql/schema.sql's profiles.profile_banner).
    # Either "preset:<id>" for one of the bundled covers
    # (frontend/public/assets/banners/<id>.webp) or the user's own photo as a
    # data: URI, compressed client-side the same way as avatar_url. Shape is
    # enforced by is_valid_profile_banner() in routers/targets.py rather
    # than a field validator here: TargetsResponse inherits this class, and a
    # validator would turn one malformed stored value into a 500 on every
    # GET /targets instead of just refusing new bad writes.
    profile_banner: Optional[str] = Field(default=None, max_length=400000)
    # Defaulted, same reasoning as daily_fiber above — a not-yet-migrated
    # profile row has no goal_type column yet. "maintain" also happens to be
    # the value that keeps calorieStatus.ts's existing calorie-overage tone
    # completely unchanged, so an unset goal never alters today's behavior.
    goal_type: Literal["cut", "maintain", "bulk"] = "maintain"

    # ---------------------------------------------------------------------
    # Optional biometrics for services/analytics_service.py's Predictive
    # Analytics engine (weight forecast + adaptive goals) — see
    # sql/schema.sql's profiles.age/height_cm/biological_sex/activity_level
    # column comments for why these are collected via the existing target
    # calculator rather than a new onboarding form. All three of
    # age/height_cm/biological_sex are optional and independently nullable:
    # analytics_service.py's BMR estimate falls back to a weight-only formula
    # when any is missing, so a partially-filled set (or none at all) still
    # produces a usable, just less personalized, estimate.
    # ---------------------------------------------------------------------
    age: Optional[int] = Field(default=None, gt=0, lt=120)
    height_cm: Optional[float] = Field(default=None, gt=0, lt=300)
    biological_sex: Optional[Literal["male", "female"]] = None
    # Defaulted, same reasoning as goal_type above — matches the calculator's
    # own <select> default (index.html's #calc-activity) so an unset value
    # reads identically wherever it's used.
    activity_level: Literal["sedentary", "light", "moderate", "active", "very_active"] = "moderate"
    # Adaptive Goals "Macro Lock" — see sql/schema.sql's profiles.locked_macro
    # column comment. None means "no lock, rebalance all three".
    locked_macro: Optional[Literal["protein", "carbs", "fats"]] = None


class DayTotal(BaseModel):
    """A day's calories and the target it had."""

    date: date
    calories: float
    target: float


class TargetsResponse(TargetsUpdate):
    id: str
    email: Optional[str] = None
    # Read-only surface of the IANA timezone the day/date system is using for
    # this user — set via PUT /day/timezone, not through this endpoint (the
    # settings form never sends it back through TargetsUpdate).
    timezone: str = "UTC"
    # "Trim tomorrow" one-day override (sql/schema.sql's profiles.temp_*),
    # surfaced read-only so the frontend can show/expire it. Set only by
    # POST /coach/damage-control/trim-tomorrow, never through PUT /targets.
    temp_calorie_override: Optional[float] = None
    temp_override_date: Optional[date] = None
    # daily_calories, OR temp_calorie_override when temp_override_date is the
    # user's local today (services/effective_targets.py). This is the number
    # the dashboard ring / "calories left" / coach banner should use for
    # today; daily_calories stays the persistent goal shown in Settings.
    effective_daily_calories: Optional[float] = None
    # Account signup date, for the "Member since" badge on the profile card:
    # the profile's own, which a database trigger creates in the same
    # transaction as the account. A missing value just hides the badge.
    created_at: Optional[datetime] = None
    # Count of rows in daily_calorie_summary for this user — "how many
    # distinct days have you logged at least one food item", for the
    # Settings profile card's Wrapped-style stat (frontend/src/settings/ProfileCard.tsx).
    # NOT a true lifetime total: that table is pruned at
    # Settings.summary_retention_days (90, see sql/schema.sql's own comment
    # on why 90 days is enough for the longitudinal features it exists for)
    # — for any user younger than that window it IS their real lifetime
    # total, and for an older account it's "days logged in roughly the last
    # 90 days", which is why the frontend copy says "Days logged", never
    # "Lifetime".
    days_logged: int = 0
    # Those days, oldest first: the streak is worked out from them, here
    # (services/streak_service.py) and in the app alike.
    recent_days: list[DayTotal] = []
    # When this account finished the first-run onboarding. None both for "not
    # yet" and for a project that has not run that migration; the frontend tells
    # the two apart with days_logged and its own per-device record.
    onboarding_completed_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Day/date tracking — see backend/services/daytime_service.py
# ---------------------------------------------------------------------------
class OnboardingCompleteResponse(BaseModel):
    # False when the column does not exist yet on this project, so the
    # frontend knows to remember completion on the device instead.
    stored: bool
    onboarding_completed_at: Optional[datetime] = None


class DayStateResponse(BaseModel):
    date: str  # YYYY-MM-DD, the user's local calendar date
    ended: bool


class TimezoneUpdate(BaseModel):
    timezone: str = Field(max_length=100)


class PetStateResponse(BaseModel):
    hearts: int
    mood: str  # derived server-side from hearts, see services/pet_service.mood_for_hearts
    max_hearts: int  # services/pet_service.MAX_HEARTS — one source of truth, not a frontend-hardcoded 4
    # services/wardrobe.py. None: this database has nowhere to keep them yet.
    owned: Optional[list[str]] = None
    worn: Optional["Worn"] = None


class Worn(BaseModel):
    """What he has on, one thing at most in each place."""

    head: Optional[str] = Field(default=None, max_length=20)
    face: Optional[str] = Field(default=None, max_length=20)
    body: Optional[str] = Field(default=None, max_length=20)
    hand: Optional[str] = Field(default=None, max_length=20)


class WardrobeUpdate(BaseModel):
    """A name the server does not know is left out, not refused: the app may be
    a version ahead of it."""

    owned: list[Annotated[str, Field(max_length=20)]] = Field(max_length=40)
    worn: Worn


# ---------------------------------------------------------------------------
# Account management (routers/account.py) — both Reset Progress and Delete
# Account require this exact body, not just a bare POST/DELETE with no
# payload, as a deliberate extra guard against an irreversible action ever
# firing from a stray/automated/retried request instead of real, deliberate
# frontend intent (the frontend's own confirmation sheet is the primary
# guard; this is defense-in-depth on the backend, same spirit as every other
# destructive endpoint in this app requiring a real authenticated user).
# ---------------------------------------------------------------------------
class AccountActionConfirm(BaseModel):
    confirm: bool = False


# ---------------------------------------------------------------------------
# Web Push notifications (routers/notifications.py, sql/schema.sql's
# push_subscriptions/notification_preferences tables)
# ---------------------------------------------------------------------------
HHMM_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"


class PushSubscriptionKeys(BaseModel):
    """The two opaque values from the browser's own PushSubscriptionJSON.keys
    — not credentials this app issues, just what the Web Push encryption
    spec (RFC 8291) requires to address this specific subscription."""

    p256dh: str = Field(min_length=1, max_length=512)
    auth: str = Field(min_length=1, max_length=512)


class PushSubscriptionCreate(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2048)
    keys: PushSubscriptionKeys
    user_agent: str | None = Field(default=None, max_length=512)
    # Client-generated, localStorage-persisted per-install UUID — the upsert
    # key that guarantees exactly one row per device across every endpoint
    # rotation (see sql/schema.sql's push_subscriptions.device_id comment).
    # Optional so a request from an older frontend still succeeds (it just
    # falls back to endpoint-keyed upsert with no rotation collapsing).
    device_id: str | None = Field(default=None, max_length=64)


class PushUnsubscribe(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2048)


class NotificationPreferences(BaseModel):
    push_enabled: bool = False
    daily_reminder_enabled: bool = True
    # "fixed" = one reminder at daily_reminder_time; "interval" = a repeating
    # check-in every reminder_interval_hours — see sql/schema.sql's column
    # comment for the reasoning. Both fields below are always present/valid
    # regardless of which mode is active (the inactive one is simply unused
    # by services/notification_service.py), rather than making one of them
    # optional depending on the other — simpler contract, and the frontend
    # settings UI already keeps both inputs populated with a sane value even
    # while only one is visible.
    reminder_mode: Literal["fixed", "interval"] = "fixed"
    daily_reminder_time: str = Field(default="19:00", pattern=HHMM_PATTERN)
    reminder_interval_hours: int = Field(default=4, ge=1, le=12)
    smart_nudges_enabled: bool = True
    weekly_recap_enabled: bool = True
    quiet_hours_start: str = Field(default="22:00", pattern=HHMM_PATTERN)
    quiet_hours_end: str = Field(default="08:00", pattern=HHMM_PATTERN)
    # Drives which language backend/services/notification_copy.py generates
    # the actual push body text in — a background sweep has no live request/
    # Accept-Language header to read, so the frontend's current UI language
    # (src/i18n getLanguage()) is pushed here on every preferences save.
    language: Literal["en", "ro"] = "en"


class NotificationPreferencesResponse(NotificationPreferences):
    """GET /notifications/preferences' shape: the stored preferences plus one
    read-only fact the client cannot know on its own.

    `device_count` — how many devices (push_subscriptions rows) this account
    can currently be reached on. push_enabled is the user's WISH; this is
    whether anything can actually deliver it. The two drift apart silently
    when a browser drops its subscription (cleared site data, an uninstalled
    home-screen app, a permission auto-revoked for disuse) and the backend
    prunes the dead endpoint — push stays "on" in Settings while nothing
    arrives anywhere (found 2026-10-01: 2 of 3 push-enabled accounts). The
    frontend uses it to repair or flag that. None when it could not be read:
    unknown, which the client must not treat as zero.

    Never accepted on PUT: NotificationPreferences ignores unknown fields, and
    this subclass is only ever a response_model."""

    device_count: int | None = None


# ---------------------------------------------------------------------------
# Per-ingredient breakdown — shared by AI scan results, daily logs, and saved
# meals (see sql/schema.sql's daily_logs.ingredients / saved_meals.ingredients
# columns). Every food entry has at least one of these (a plain single-food
# log is just a 1-item list) so the frontend never needs to branch on whether
# a breakdown exists — see gemini_service.py::_finalize_ingredients and
# routers/barcode.py for how single-item lists get constructed.
# ---------------------------------------------------------------------------
# The absolute magnitude ceilings one ingredient's figures have to satisfy.
# Named constants rather than literals inline in the Field(...) calls below
# because gemini_service.py has to clamp its AI-derived ingredients to exactly
# these numbers before returning them, and two hand-kept copies of the same
# five figures is precisely how that drifts apart again.
#
# Why the clamp is load-bearing rather than belt-and-braces: every route
# returning a ScanResult declares it as `response_model=`, and FastAPI
# validates a handler's return value during *serialization* — after the
# handler has returned, and therefore outside the try/except that handler
# wrapped its own work in. An ingredient one unit over any bound here is
# consequently NOT catchable by routers/scan.py, and costs the user twice: it
# falls through to main.py's generic 500 instead of one of that router's
# specific, friendly messages, AND — because the refund lives in that same
# unreachable except block — the scan stays spent, so a user burns one of
# their few daily scans on a request that returned nothing.
MAX_INGREDIENT_NAME_CHARS = 100
MAX_INGREDIENT_WEIGHT_G = 10000
MAX_INGREDIENT_CALORIES = 20000
# protein / carbs / fats / sugar — all grams, all the same ceiling.
MAX_INGREDIENT_MACRO_G = 2000
MAX_INGREDIENT_FIBER_G = 500
MAX_INGREDIENT_SODIUM_MG = 20000


class IngredientItem(BaseModel):
    food_name: str = Field(min_length=1, max_length=MAX_INGREDIENT_NAME_CHARS)
    weight_g: float = Field(ge=0, le=MAX_INGREDIENT_WEIGHT_G)
    calories: float = Field(ge=0, le=MAX_INGREDIENT_CALORIES)
    protein: float = Field(ge=0, le=MAX_INGREDIENT_MACRO_G)
    carbs: float = Field(ge=0, le=MAX_INGREDIENT_MACRO_G)
    fats: float = Field(ge=0, le=MAX_INGREDIENT_MACRO_G)
    fiber: float = Field(ge=0, default=0, le=MAX_INGREDIENT_FIBER_G)
    # Defaulted, same reasoning as fiber above — an older cached frontend
    # build or a pre-migration row simply has "not tracked" for these two
    # rather than failing validation. sugar is grams (already counted inside
    # carbs, same relationship fiber has); sodium is milligrams (the
    # conventional nutrition-label unit — grams would be sub-1 for almost
    # every real food and awkward to display).
    sugar: float = Field(ge=0, default=0, le=MAX_INGREDIENT_MACRO_G)
    sodium: float = Field(ge=0, default=0, le=MAX_INGREDIENT_SODIUM_MG)
    # Where THIS ingredient's macro figures actually came from — "usda"/
    # "openfoodfacts" (a verified nutrition_db_service database match),
    # "user_stated" (the user explicitly typed the number, e.g. "300 kcal"
    # in a description), or "ai_estimate" (a database lookup found nothing
    # confident, so a model's own recalled figure was used as the last
    # resort — see gemini_service.py::_resolve_ingredient). Optional/
    # defaulted to None: a manually-edited or barcode-attached ingredient
    # (routers/scan.py's attached_items, DailyLogCorrection.ingredients)
    # never sets this, and an older cached frontend build won't send it
    # either — None just means "not tagged," never "guessed."
    # "user_custom" is the highest-trust value and MUST be listed here: as of
    # the personal-foods change, _resolve_ingredient prices an ingredient from
    # public.custom_foods ahead of USDA/Open Food Facts, and this Literal is
    # what ScanResult validates each ingredient against — an unlisted value
    # fails validation and turns a perfectly good scan into a 500 for exactly
    # the users who have saved the most corrections.
    macro_source: Optional[
        Literal["user_custom", "usda", "openfoodfacts", "ai_estimate", "user_stated"]
    ] = None


# ---------------------------------------------------------------------------
# AI scan
# ---------------------------------------------------------------------------
class ScanResult(BaseModel):
    food_name: str
    weight_g: float
    # Always a whole number (see gemini_service.py's _reconcile_calories /
    # barcode_lookup.py) — matches the top-level meal circle UI. Unlike
    # protein/carbs/fats below, which keep 1-decimal precision.
    calories: int
    protein: float
    carbs: float
    fats: float
    # Defaulted rather than required: a stray Gemini response missing this
    # one field (unlikely, but possible on a bad day from a smaller model)
    # should degrade to "fiber not estimated" instead of failing the whole
    # scan the user is waiting on.
    fiber: float = 0
    # Same "degrade gracefully, never fail the scan" reasoning as fiber above
    # — see IngredientItem.sugar/sodium for units (g / mg respectively).
    sugar: float = 0
    sodium: float = 0
    confidence_note: Optional[str] = None
    # Always populated by the backend before this model is constructed (see
    # gemini_service.py::_finalize_ingredients / routers/barcode.py) — never
    # actually None/empty in a real response, but Optional so a caller
    # constructing this manually (e.g. a future code path) isn't forced to.
    ingredients: Optional[list[IngredientItem]] = Field(default=None, max_length=15)
    # Barcode-only (routers/barcode.py) — Open Food Facts product photo/brand,
    # passed through as-is when present. None on every AI-scan/manual result;
    # the frontend simply omits the image/brand UI when these are unset.
    image_url: Optional[str] = Field(default=None, max_length=500)
    brand: Optional[str] = Field(default=None, max_length=200)


class DescriptionScanRequest(BaseModel):
    # Capped here, before it ever reaches Gemini — bounds cost/abuse on the
    # no-photo "describe what I ate" path (routers/scan.py's POST
    # /scan/describe). 800 chars comfortably covers a multi-item meal
    # description ("2 eggs scrambled with cheese, 2 slices whole wheat toast
    # with butter, a cup of orange juice, and a banana on the side") while
    # still bounding a single request's token cost. Defaulted to "" (not
    # required) rather than min_length=1: a request can be description-only,
    # attached_items-only (see below), or both — routers/scan.py validates
    # that at least one of the two is actually present.
    description: str = Field(default="", max_length=800)
    # Barcode-scanned product(s) the user attaches alongside a text
    # description (or, on POST /scan, alongside a photo) — see
    # routers/scan.py's _merge_attached_items/_sum_attached_items. Each entry
    # already carries the user-confirmed weight and its macros scaled to that
    # weight (frontend does the scaling, same "known values, not a guess"
    # convention as DailyLogCorrection). Capped at 3: together with the up to
    # 12 ingredients Gemini can return, this stays within ScanResult.
    # ingredients' own max_length=15 cap after routers/scan.py merges them.
    attached_items: list[IngredientItem] = Field(default_factory=list, max_length=3)
    # The user's current app display language — steers Gemini's food_name/
    # confidence_note output to match (see gemini_service.py's
    # _output_language_block). Defaulted, not required: an older cached
    # frontend build that doesn't send this yet just gets the pre-existing
    # English-default behavior, not a validation error.
    language: Literal["en", "ro"] = "en"


class AIFeatureUsage(BaseModel):
    """One row of GET /ai-usage's payload — this user's own count today
    against one AI feature's daily quota (services/ai_usage_service.py).
    Unlike the old shared, provider-wide GET /scan/usage number (removed —
    superseded entirely by this per-user system), this is per-user:
    `feature` is a stable key (e.g. "scan", "coach_chat") the frontend maps
    to its own localized label, never a display string
    itself — see CLAUDE.md's i18n section for why backend strings stay
    English-only/non-presentational.

    monthly_* are None for every feature except the handful with an actual
    monthly gate (currently just "weekly_recap" —
    ai_usage_service.py's _FEATURE_MONTHLY_LIMIT_SETTINGS): most features'
    real usage pattern is genuinely daily, so a monthly axis would just be
    redundant math on top of the daily one. The frontend renders a second
    "this month" bar only when these are non-None."""

    feature: str
    used: int
    limit: int
    remaining: int
    monthly_used: int | None = None
    monthly_limit: int | None = None
    monthly_remaining: int | None = None


class AIUsageSummary(BaseModel):
    """GET /ai-usage's full response — every known AI feature's quota state
    for this user today, always the same set of features regardless of
    whether they've touched all of them (used=0 for ones they haven't), so
    the frontend never has to special-case a missing entry."""

    features: list[AIFeatureUsage]


# ---------------------------------------------------------------------------
# Daily logs
# ---------------------------------------------------------------------------
class DailyLogCreate(BaseModel):
    # Bounds here are all deliberately generous (see TargetsUpdate above for
    # why) — a single log entry writing e.g. a megabyte-long name or an
    # absurd calorie value would otherwise bloat every future GET /logs and
    # GET /trends read for this user, on a storage-capped Supabase project.
    food_name: str = Field(min_length=1, max_length=200)
    weight_g: float = Field(gt=0, le=10000)
    # Always a whole number — matches the top-level meal circle UI. Unlike
    # protein/carbs/fats/fiber below, which keep 1-decimal precision. The
    # frontend always rounds calories before submitting (see
    # frontend/src/lib/nutritionMath.ts's scaleMacrosByWeight/caloriesFromMacros
    # and the ingredient editor's); this int type is the
    # backend's own guarantee of that same contract.
    calories: int = Field(ge=0, le=20000)
    protein: float = Field(ge=0, le=2000)
    carbs: float = Field(ge=0, le=2000)
    fats: float = Field(ge=0, le=2000)
    # Unlike the AI-scan path, a manual entry has no estimator to fall back
    # on — defaulted to 0 so the field is simply "not tracked for this entry"
    # rather than forcing every manual-entry submission to specify it.
    fiber: float = Field(ge=0, default=0, le=500)
    # Same "not tracked unless given" defaulting as fiber above.
    sugar: float = Field(ge=0, default=0, le=2000)
    sodium: float = Field(ge=0, default=0, le=20000)
    # Optional meal-timing tag relative to a workout — user-set (never
    # AI-inferred), surfaced to the AI Coach chat (see gemini_service.py's
    # COACH_CHAT_PROMPT) so it can give timing-aware nudges. Defaults to
    # "regular" (not tied to a workout), matching sql/schema.sql's column
    # default so an unset tag reads identically whichever side defaults it.
    workout_tag: Literal["pre_workout", "post_workout", "regular"] = "regular"
    source: Literal["ai", "manual", "saved_meal"] = "manual"
    # Backdates this entry into a past day instead of today — used by the
    # Daily History "edit a past day" flow (see backend/routers/day.py's
    # get_day_context and the routers/logs.py::create_log validation of this
    # field). None/omitted means "today", the normal case.
    log_date: Optional[date] = None
    # Optional per-ingredient breakdown — see IngredientItem above. The
    # frontend always sends this (at minimum a 1-item list matching the
    # aggregate fields); None only for very old clients that predate this
    # field, which still work fine as a plain aggregate-only entry.
    ingredients: Optional[list[IngredientItem]] = Field(default=None, max_length=15)
    # Which saved meal this entry came from, when it came from one (see
    # sql/schema.sql's daily_logs.saved_meal_id). Sent only by the Saved tab's
    # multi-serving path, which scales a recipe client-side and posts it here
    # as an ordinary log; the plain quick-log path goes through
    # POST /meals/{id}/log instead, which sets this itself from the URL.
    # None for every other caller. It exists so a journal entry deleted LATER
    # can decrement that specific meal's usage tally — `source: "saved_meal"`
    # alone could never say which one.
    saved_meal_id: Optional[str] = Field(default=None, max_length=64)
    # Which of `ingredients` (by position) had their nutrition figures typed by
    # the person, not only their weight. Those are kept as their own foods; it
    # is a request-only field, never stored. Absent (an older app) means none:
    # an edit sends every figure back, so nothing else can tell the two apart.
    corrected: Optional[list[Annotated[int, Field(ge=0, lt=15)]]] = Field(default=None, max_length=15)


class DailyLogCorrection(BaseModel):
    """Used when the user edits a log entry.

    - If food_name changes, the backend re-derives fresh macros via a
      text-only Gemini call at the given weight (no image) — calories/protein/
      carbs/fats/fiber passed alongside a name change are ignored, since
      they're presumed to describe the *old* food, not the new one.
    - Otherwise, whatever of weight_g/calories/protein/carbs/fats/fiber are
      provided are applied directly, as-is — this is a plain edit, not a
      guess. (The frontend rescales the macro fields proportionally in the
      form itself when the user changes only the weight, then submits the
      resulting values here like any other direct edit.)
    """

    food_name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    weight_g: Optional[float] = Field(default=None, gt=0, le=10000)
    # Always a whole number — see DailyLogCreate.calories above.
    calories: Optional[int] = Field(default=None, ge=0, le=20000)
    protein: Optional[float] = Field(default=None, ge=0, le=2000)
    carbs: Optional[float] = Field(default=None, ge=0, le=2000)
    fats: Optional[float] = Field(default=None, ge=0, le=2000)
    fiber: Optional[float] = Field(default=None, ge=0, le=500)
    sugar: Optional[float] = Field(default=None, ge=0, le=2000)
    sodium: Optional[float] = Field(default=None, ge=0, le=20000)
    # Editable independently of a food-name change (unlike calories/protein/
    # etc., which only apply on a direct edit) — retagging "this was actually
    # my post-workout meal" shouldn't require re-triggering a macro
    # re-estimate. None means "leave whatever it already is."
    workout_tag: Optional[Literal["pre_workout", "post_workout", "regular"]] = None
    # Passed through as-is on a direct edit, same as every other field above;
    # explicitly cleared server-side on a food-name change instead (see
    # routers/logs.py::correct_log) since a rename collapses back to one
    # implicit ingredient rather than carrying over a now-stale breakdown.
    ingredients: Optional[list[IngredientItem]] = Field(default=None, max_length=15)
    # As in DailyLogCreate.
    corrected: Optional[list[Annotated[int, Field(ge=0, lt=15)]]] = Field(default=None, max_length=15)


class DailyLogListItem(BaseModel):
    """One logged entry WITHOUT its per-ingredient breakdown.

    Perf audit Sprint 3 (NET-1). This is the shape `GET /logs` returns, and it
    exists because that route serves the whole retention window on every app
    open while `ingredients` is only ever read when the user opens one specific
    entry to edit it, appends a scan to it, or saves it as a meal.

    The asymmetry is large: an IngredientItem carries ten fields and a row may
    hold up to fifteen of them (see sql/schema.sql's
    daily_logs_ingredients_bounded), so a multi-ingredient log's breakdown is
    routinely three to four times the size of every other column on that row
    combined — multiplied by a week of logs, on the request that gates first
    paint.

    DailyLogResponse below extends this with the breakdown, rather than this
    being a trimmed copy of it, so the two can never drift: a field added for
    the full shape is inherited here automatically, and omitting `ingredients`
    stays a single deliberate line instead of a list that has to be maintained
    in negative.
    """

    id: str
    food_name: str
    weight_g: float
    calories: float
    protein: float
    carbs: float
    fats: float
    # Defaulted for rows written before this column existed (see
    # db_tolerance.py) — reads back as "not tracked" instead of failing.
    fiber: float = 0
    sugar: float = 0
    sodium: float = 0
    workout_tag: str = "regular"
    source: str
    log_date: str
    logged_at: datetime
    # Set only when this row was logged from a Discover catalog recipe (see
    # sql/schema.sql's daily_logs.discover_recipe_id) — None for every other
    # logging path. Defaulted so rows read back from a project that hasn't
    # run that migration yet (the column simply isn't in the response)
    # validate fine, same as fiber/sugar/sodium above.
    discover_recipe_id: Optional[str] = None
    # Set only when this row was logged from a saved meal (see
    # sql/schema.sql's daily_logs.saved_meal_id). Defaulted for the same two
    # reasons as discover_recipe_id above: rows written before this column
    # existed, and projects that have not run that migration yet, both read
    # back without the key and must still validate. A null here is what tells
    # the frontend "this entry cannot be attributed" — see the frontend's
    # deleteJournalEntry, which then leaves every tally untouched rather than
    # guessing by name.
    saved_meal_id: Optional[str] = None


class DailyLogResponse(DailyLogListItem):
    """A logged entry WITH its per-ingredient breakdown.

    Returned by the routes that deal in one specific entry — POST /logs,
    PATCH /logs/{id}, and GET /logs/{id} — where the caller either just supplied
    the breakdown or is about to edit it. GET /logs returns DailyLogListItem
    above instead; see its docstring for why.
    """

    ingredients: Optional[list[IngredientItem]] = None

    # NOT a database column — a per-response signal set only by POST /logs and
    # PATCH /logs/{id}, and only when a correction was actually persisted
    # to public.custom_foods as a reusable per-100g fact.
    #
    # It exists so the frontend never has to re-derive whether a save
    # happened. Whether one does depends on rules that live entirely in
    # custom_food_service.save_from_portion — a minimum portion weight, a
    # complete macro set, per-field bounds — and a client guessing at those
    # would drift the moment any of them changed, showing "saved for next
    # time" for a correction that was actually declined. The server did the
    # work, so the server reports it.
    custom_food_saved: bool = False


# ---------------------------------------------------------------------------
# Custom foods — the user's own per-100g nutrition facts (public.custom_foods)
# ---------------------------------------------------------------------------
class CustomFoodResponse(BaseModel):
    """One saved food, as the Saved > My Foods list renders it. Per-100g
    throughout, because that is what the row actually stores — the portion a
    correction happened to be made on is not kept."""

    id: str
    display_name: str
    calories_per_100g: float
    protein_per_100g: float
    carbs_per_100g: float
    fats_per_100g: float
    fiber_per_100g: float = 0
    sugar_per_100g: float = 0
    sodium_per_100g: float = 0
    updated_at: datetime


class CustomFoodUpdate(BaseModel):
    """A correction to a saved food. Every field optional — the editor sends
    only what changed.

    Bounds MUST mirror sql/schema.sql's own CHECK constraints and
    custom_food_service._FIELD_CEILINGS. A saved food outranks USDA in the
    pricing trust order, so this is the one write path where a bad number is
    worse than no number: it would misprice that food on every future log
    while wearing the "Your label" chip."""

    display_name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    calories_per_100g: Optional[float] = Field(default=None, ge=0, le=1000)
    protein_per_100g: Optional[float] = Field(default=None, ge=0, le=100)
    carbs_per_100g: Optional[float] = Field(default=None, ge=0, le=100)
    fats_per_100g: Optional[float] = Field(default=None, ge=0, le=100)
    fiber_per_100g: Optional[float] = Field(default=None, ge=0, le=100)
    sugar_per_100g: Optional[float] = Field(default=None, ge=0, le=100)
    sodium_per_100g: Optional[float] = Field(default=None, ge=0, le=100000)


# ---------------------------------------------------------------------------
# Saved meals (favorites/templates)
# ---------------------------------------------------------------------------
class SavedMealCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    weight_g: float = Field(gt=0, le=10000)
    # Always a whole number — see DailyLogCreate.calories above.
    calories: int = Field(ge=0, le=20000)
    protein: float = Field(ge=0, le=2000)
    carbs: float = Field(ge=0, le=2000)
    fats: float = Field(ge=0, le=2000)
    fiber: float = Field(ge=0, default=0, le=500)
    sugar: float = Field(ge=0, default=0, le=2000)
    sodium: float = Field(ge=0, default=0, le=20000)
    # Defaulted, not required — same reasoning as fiber above: a request from
    # a not-yet-migrated Supabase project, or a saved meal written before
    # this column existed, must still validate rather than erroring.
    type: Literal["meal", "product"] = "meal"
    ingredients: Optional[list[IngredientItem]] = Field(default=None, max_length=15)
    # How many servings weight_g/the macro fields above represent — plain
    # single-serving meals/products default to 1 (unchanged behavior). A
    # Recipe Builder result can set this >1; POST /meals/{id}/log still logs
    # the stored snapshot verbatim regardless — any per-serving scaling
    # happens client-side before that call (see frontend/src/).
    servings: float = Field(gt=0, default=1, le=100)


class SavedMealLogRequest(BaseModel):
    """Optional body for POST /meals/{id}/log. Every existing caller (the
    Saved Meals quick-log button, offline write replay) sends no body at all
    and gets the all-None default; the Discover recipe-log path
    (frontend/src/discover/recipes.ts::persistRecipeLog) sends
    {"discover_recipe_id": "<recipe id>"} so the resulting daily_logs row is
    tagged as a Discover "cook" for the read-time activity aggregation."""

    discover_recipe_id: Optional[str] = Field(default=None, max_length=64)


class SavedMealResponse(SavedMealCreate):
    id: str
    created_at: datetime
    # Widened back to float, overriding SavedMealCreate.calories' stricter
    # int: this model also serializes existing rows read straight from the
    # DB (GET /meals), which can predate the fix that made every calorie
    # computation round to a whole integer — those legacy rows may still
    # carry a fractional value, and response validation must tolerate that
    # rather than 500ing on every read. New saves are unaffected: the write
    # path (POST/PUT /meals) validates against SavedMealCreate's int field
    # first, so anything actually written from here on is already whole.
    calories: float


# ---------------------------------------------------------------------------
# Body measurements (gym-tracking upgrade) — kept indefinitely, same
# reasoning as weight_logs below. Unlike weight, the user names the
# measurement themselves (e.g. "Waist", "Left bicep") and logged_at is
# user-specified rather than always "now" — measurements are often logged
# after the fact, at whatever day/time they were actually taken.
# ---------------------------------------------------------------------------
class MeasurementCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    value: float = Field(gt=0, lt=1000)
    unit: str = Field(default="cm", max_length=10)
    logged_at: Optional[datetime] = None


class MeasurementUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=60)
    value: Optional[float] = Field(default=None, gt=0, lt=1000)
    unit: Optional[str] = Field(default=None, max_length=10)
    logged_at: Optional[datetime] = None


class MeasurementResponse(BaseModel):
    id: str
    name: str
    value: float
    unit: str
    logged_at: datetime
    created_at: datetime


# ---------------------------------------------------------------------------
# Workout Diary — training log (backend/routers/workouts.py,
# backend/services/workout_service.py). A session is one gym visit
# (session_date/name/notes/started_at/ended_at/calories_burned); its sets
# are the individual set-by-set entries (exercise_name/category/set_number/
# reps/weight_kg/rpe) underneath it. Both kept indefinitely, same reasoning
# as weight_logs/measurements above — see sql/schema.sql's table comments.
# ---------------------------------------------------------------------------
class WorkoutSetCreate(BaseModel):
    exercise_name: str = Field(min_length=1, max_length=100)
    # Muscle-group/category snapshot from the exercise library at logging
    # time — see sql/schema.sql's workout_sets.category comment. Optional:
    # a freehand exercise name typed outside the library picker has none.
    category: Optional[str] = Field(default=None, max_length=100)
    reps: int = Field(gt=0, le=200)
    weight_kg: float = Field(ge=0, lt=500, default=0)
    # Rate of Perceived Exertion, 1-10, half-point increments allowed — see
    # sql/schema.sql's workout_sets.rpe comment. Optional: a user can log a
    # set without rating it.
    rpe: Optional[float] = Field(default=None, ge=1, le=10)


class WorkoutSetUpdate(BaseModel):
    exercise_name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    category: Optional[str] = Field(default=None, max_length=100)
    reps: Optional[int] = Field(default=None, gt=0, le=200)
    weight_kg: Optional[float] = Field(default=None, ge=0, lt=500)
    rpe: Optional[float] = Field(default=None, ge=1, le=10)


class WorkoutSetResponse(BaseModel):
    id: str
    session_id: str
    exercise_name: str
    category: Optional[str] = None
    set_number: int
    reps: int
    weight_kg: float
    rpe: Optional[float] = None
    logged_at: datetime
    created_at: datetime


class WorkoutSessionCreate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=100)
    notes: Optional[str] = Field(default=None, max_length=1000)
    # Defaults to today (server-side) when omitted — see routers/workouts.py.
    session_date: Optional[date] = None
    # Optional duration-based cardio shortcut (Damage Control's "Move it"
    # action, and any future quick-cardio entry). When BOTH are provided, the
    # router estimates calories_burned directly via
    # workout_service.estimate_cardio_calories() and the session needs no sets
    # — a strength session (the default) still leaves both null and gets its
    # burn from summed sets exactly as before. `activity` is matched
    # case-insensitively against workout_service.CARDIO_MET_BY_ACTIVITY, with
    # a brisk-walk MET as the fallback for anything unrecognised.
    activity: Optional[str] = Field(default=None, max_length=60)
    duration_minutes: Optional[float] = Field(default=None, gt=0, le=600)


class WorkoutSessionUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=100)
    notes: Optional[str] = Field(default=None, max_length=1000)
    # Set true from the Workout Diary's "Finish workout" action — locks in
    # ended_at = now() server-side (see routers/workouts.py), which in turn
    # switches estimate_session_duration_hours from its in-progress estimate
    # to the session's real elapsed time.
    finish: Optional[bool] = None


# ---------------------------------------------------------------------------
# Cardio — see services/cardio_service.py for the equations and
# sql/schema.sql's cardio_sessions for why this is its own table rather than a
# widening of workout_sets.
# ---------------------------------------------------------------------------
class CardioSegmentCreate(BaseModel):
    """One constant-effort stretch. A whole cardio effort is a LIST of these:
    a warm-up, the work, a cool-down — each with its own console
    readings, priced separately and summed. A single-segment list is the
    ordinary case and needs no special handling anywhere."""

    machine: str = Field(min_length=1, max_length=60)
    # Per-machine console readings; the keys differ by machine, which is why
    # this is a free dict rather than a fixed shape. cardio_service validates
    # by using them — a missing or nonsensical key degrades to a flagged
    # estimate rather than a 422, because the effort still happened.
    params: dict = Field(default_factory=dict)
    duration_minutes: float = Field(gt=0, le=600)


class CardioCreate(BaseModel):
    segments: list[CardioSegmentCreate] = Field(min_length=1, max_length=20)
    # Gross includes the resting metabolism the user would have spent anyway;
    # net is what the effort cost on top of it. Defaults to net because that is
    # the honest answer to "what did this session cost me", and because a
    # figure that silently included resting would inflate every cardio entry.
    net: bool = True


class CardioUpdate(BaseModel):
    """Correcting a cardio entry after the fact.

    Every field is optional and only what is sent is changed, exactly like
    WorkoutSetUpdate. The important part is what happens on the server: the row
    is RE-PRICED from whatever its inputs are after the edit, against the
    current bodyweight and the current equations — see routers/workouts.py's
    update_cardio for why that matters and what it closes.

    `net` is here for the same reason CardioCreate carries it: the stored
    figure's basis is part of what an edit can change, and a row that silently
    kept its old basis after being re-priced would be worse than one that could
    not be edited at all.
    """

    machine: Optional[str] = Field(default=None, min_length=1, max_length=60)
    params: Optional[dict] = None
    duration_minutes: Optional[float] = Field(default=None, gt=0, le=600)
    net: Optional[bool] = None


class CardioResponse(BaseModel):
    id: str
    session_id: str
    machine: str
    params: dict
    duration_minutes: float
    calories_burned: Optional[float] = None
    equation_id: Optional[str] = None
    is_estimate: bool = False
    # "net" | "gross" — which basis calories_burned is on. Optional because a
    # project that has not added the column yet simply has no value
    # here; every such row is net (see routers/workouts.py's _cardio_net_kcal).
    basis: Optional[str] = None
    logged_at: datetime
    created_at: datetime


class WorkoutSessionResponse(BaseModel):
    id: str
    session_date: date
    name: Optional[str] = None
    started_at: datetime
    ended_at: Optional[datetime] = None
    notes: Optional[str] = None
    calories_burned: Optional[float] = None
    created_at: datetime
    sets: list[WorkoutSetResponse] = []
    # Empty for a pure strength session, and for any project that has not run
    # the cardio_sessions migration yet — see routers/workouts.py's read path.
    cardio: list[CardioResponse] = []


# ---------------------------------------------------------------------------
# Routines / weekly plan — Weekly Plan Builder (routers/routines.py). A
# routine is a reusable template; assigning it to a weekday is a separate
# step (weekly_plan_days). See sql/schema.sql's own comment on why
# `exercises` is a JSONB list here rather than a join table.
# ---------------------------------------------------------------------------
class RoutineExercise(BaseModel):
    exercise_name: str = Field(min_length=1, max_length=100)
    category: Optional[str] = Field(default=None, max_length=100)
    target_sets: Optional[int] = Field(default=None, ge=1, le=20)
    target_reps: Optional[int] = Field(default=None, ge=1, le=200)


class RoutineCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    exercises: list[RoutineExercise] = Field(default_factory=list, max_length=50)


class RoutineUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    exercises: Optional[list[RoutineExercise]] = Field(default=None, max_length=50)


class RoutineResponse(BaseModel):
    id: str
    name: str
    exercises: list[RoutineExercise]
    created_at: datetime
    updated_at: datetime


class WeeklyPlanDayAssign(BaseModel):
    routine_id: str


class WeeklyPlanDayResponse(BaseModel):
    weekday: int
    routine_id: str
    routine_name: str
    exercises: list[RoutineExercise]


# ---------------------------------------------------------------------------
# Water
# ---------------------------------------------------------------------------
class WaterLogCreate(BaseModel):
    amount_ml: int = Field(gt=0, le=5000, default=250)
    # Same backdating mechanism as DailyLogCreate.log_date above.
    log_date: Optional[date] = None


class WaterQuickAdd(BaseModel):
    """A tap on the water reminder's "+250 ml" (services/water_link.py)."""

    token: str = Field(min_length=1, max_length=512)


class WaterQuickResponse(BaseModel):
    total_ml: int
    target_ml: int


class WaterLogResponse(BaseModel):
    id: str
    amount_ml: int
    log_date: str
    logged_at: datetime


class WaterSummaryResponse(BaseModel):
    total_ml: int
    target_ml: int
    entries: list[WaterLogResponse]


# ---------------------------------------------------------------------------
# Body weight — kept indefinitely (not subject to the 7-day log retention),
# see sql/schema.sql's weight_logs table comment for why.
# ---------------------------------------------------------------------------
class WeightLogCreate(BaseModel):
    weight_kg: float = Field(gt=0, lt=500)


class WeightLogResponse(BaseModel):
    id: str
    weight_kg: float
    logged_at: datetime


# ---------------------------------------------------------------------------
# Trends / streak (computed at read time from daily_logs/water_logs/
# weight_logs — no separate aggregate table; see backend/routers/trends.py)
# ---------------------------------------------------------------------------
class DayTrend(BaseModel):
    date: str  # YYYY-MM-DD, the day's actual calendar-date identity now
    calories: float
    protein: float
    carbs: float
    fats: float
    water_ml: int
    weight_kg: Optional[float] = None
    # Display-only (see CLAUDE.md's Workouts section / analytics_service
    # for why burned calories never adjust `calories`/`adherent` above) —
    # summed workout_sessions.calories_burned for this date, 0 when no
    # session happened.
    calories_burned: float = 0.0
    adherent: bool


class TrendsResponse(BaseModel):
    days: list[DayTrend]
    streak: int


# ---------------------------------------------------------------------------
# Predictive Analytics — weight forecast + Adaptive Goals engine
# (backend/services/analytics_service.py, routers/analytics.py). Pure
# deterministic math (Mifflin-St Jeor, empirical TDEE regression, a dynamic
# day-by-day energy-balance simulation, and a Goldberg-EI:BMR-style
# under-logging heuristic) — no AI/LLM call anywhere in this path, computed
# fresh at read time from daily_logs/weight_logs, same "no separate summary
# table" philosophy as TrendsResponse above.
# ---------------------------------------------------------------------------
class AnomalyDay(BaseModel):
    """One day whose logged calories are implausibly low against this user's
    estimated BMR — see analytics_service.py's UNDER_LOGGING_RATIO_THRESHOLD.
    Surfaced for transparency (so a user can see *why* a day was excluded
    from the forecast's intake average), not just silently dropped."""

    date: str  # YYYY-MM-DD
    calories: float
    bmr_estimate: float
    ratio: float  # calories / bmr_estimate, always < the flagging threshold


class WeightForecastPoint(BaseModel):
    days: int
    weight_kg: float


class WeightForecastResponse(BaseModel):
    # False when there isn't even one weight_logs entry to project from — in
    # that case every field below except this one and `anomalies` is null/
    # empty, and the frontend shows a "log your weight to unlock this" state
    # instead of a forecast.
    data_sufficient: bool
    # "regression": enough weight-log history (see
    # analytics_service.MIN_WEIGHT_ENTRIES_FOR_REGRESSION) to back out this
    # user's real empirical TDEE from their own observed weight trend vs
    # logged intake — the more accurate path, and the default once enough
    # history exists.
    # "formula": not enough weight-log history yet for a regression to mean
    # anything, so TDEE falls back to Mifflin-St Jeor (or the weight-only
    # approximation) x an activity multiplier instead.
    # "insufficient": no current weight at all (data_sufficient=False).
    method: Literal["regression", "formula", "insufficient"]
    current_weight_kg: Optional[float] = None
    bmr_estimate: Optional[float] = None
    tdee_estimate: Optional[float] = None
    # This forecast's own starting rate of change, kg/week (negative = losing)
    # — the empirical regression slope under "regression", or the calorie-
    # balance-implied rate (avg intake vs TDEE) under "formula".
    weekly_rate_kg: Optional[float] = None
    # Empty when data_sufficient is False. Always exactly the 30/60/90-day
    # horizons analytics_service.FORECAST_HORIZONS_DAYS defines.
    projections: list[WeightForecastPoint] = Field(default_factory=list)
    # Days within the retention window whose logged calories were flagged as
    # implausibly low (see AnomalyDay above) and excluded from the average
    # intake this forecast is based on.
    anomalies: list[AnomalyDay] = Field(default_factory=list)
    # How many days of daily_logs were actually examined for anomalies/intake
    # averaging — equal to Settings.retention_days, surfaced so the frontend
    # can caption "based on the last N days" without hardcoding that number.
    anomaly_window_days: int


class AdaptiveGoalSuggestion(BaseModel):
    # "on_track": observed weight trend already matches (or is close enough
    #   to) what this goal_type implies — no real adjustment suggested.
    # "stalled_no_progress" / "stalled_wrong_direction": a cut/bulk goal
    #   whose observed rate is too slow, flat, or moving the wrong way.
    # "drifting": a maintain goal whose weight is moving more than the
    #   drift-tolerance in either direction.
    # "insufficient_data": not enough weight-log history for a regression —
    #   suggested_* fields below still reflect a plain formula-based estimate
    #   (same as WeightForecastResponse's "formula" method), just less
    #   confident, so the frontend can still show *something* rather than
    #   nothing while making clear it's a rougher estimate.
    reason: Literal["on_track", "stalled_no_progress", "stalled_wrong_direction", "drifting", "insufficient_data"]
    suggested_daily_calories: float
    suggested_protein: float
    suggested_carbs: float
    suggested_fats: float
    locked_macro: Optional[Literal["protein", "carbs", "fats"]] = None


class AnalyticsInsightsResponse(BaseModel):
    forecast: WeightForecastResponse
    # None only when there's no current weight at all (mirrors
    # WeightForecastResponse.data_sufficient — an adaptive suggestion is
    # meaningless with no weight signal to evaluate progress against).
    adaptive_goal: Optional[AdaptiveGoalSuggestion] = None
    # 7-day average of workout_sessions.calories_burned (0 if the Workout
    # Diary has no sessions in that window) — always surfaced, even when
    # forecast.method == "regression" and it therefore had no influence on
    # tdee_estimate (see analytics_service.calculate_tdee_with_logged_activity
    # for why it's only ever applied on the "formula" method), so the
    # frontend can label it consistently either way.
    avg_daily_calories_burned: float = 0.0


# ---------------------------------------------------------------------------
# AI coach — weekly recap (routers/coach.py, services/recap_service.py,
# services/coach_cache_service.py). Rebuilt as a deterministic insights
# engine + a thin AI caption:
#   - `metrics` + `insights` are 100% computed from the user's own rows
#     (recap_service.compute_recap) — the "Spotify-Wrapped" number cards and
#     ranked findings the frontend renders with bold typography.
#   - `caption` is the ONE AI-written field: 1-2 sentences tying the top
#     insights together (gemini_service.generate_weekly_recap). It sees only
#     the pre-computed insights, never raw data, and can be "" (quota spent,
#     model error) — the recap is fully usable without it.
# Insight prose is NOT here: each insight is a stable `kind` + `variant` +
# numeric `data`, and the frontend renders the localized sentence from
# the app's dictionaries (recap.insights.*), keeping the backend free of user-facing prose.
# ---------------------------------------------------------------------------
class RecapInsight(BaseModel):
    kind: str
    variant: str
    family: str
    score: float
    data: dict


class RecapHeadline(BaseModel):
    kind: Literal["streak", "onTarget", "quiet"]
    value: int
    of: Optional[int] = None


class RecapBestDay(BaseModel):
    date: str
    weekday: int  # 0=Mon … 6=Sun
    calories: int


class RecapSparkPoint(BaseModel):
    date: str
    calories: int
    logged: bool
    adherent: bool


class RecapMetrics(BaseModel):
    days_logged: int
    window_days: int
    days_adherent: int
    adherence_pct: int
    streak: int
    avg_calories: int
    target_calories: int
    prev_week_avg_calories: Optional[int] = None
    baseline_avg_calories: Optional[int] = None
    baseline_days: int
    avg_protein: int
    target_protein: int
    protein_hit_days: int
    avg_water_ml: int
    target_water_ml: int
    water_hit_days: int
    weigh_ins: int
    weight_change_kg: Optional[float] = None
    best_day: Optional[RecapBestDay] = None
    headline: RecapHeadline
    spark: list[RecapSparkPoint]


class WeeklyRecapResponse(BaseModel):
    week_start: str  # YYYY-MM-DD
    week_end: str
    caption: str  # AI-written, may be "" — see class comment
    insights: list[RecapInsight]  # top 1-2, most notable first
    metrics: RecapMetrics


# ---------------------------------------------------------------------------
# AI coach — capped free-text chat (routers/coach.py, services/
# ai_usage_service.py). Chat history is client-side only (kept in
# the frontend's own JS state, cleared on reload) — there is no server-side
# transcript table, so `history` here is round-tripped by the client on
# every turn, not read back from storage. Because of that, it is untrusted
# input just like `message` (a tampered client could inject fake turns into
# it) — see gemini_service.py's COACH_CHAT_PROMPT for how it's framed.
# ---------------------------------------------------------------------------
class ChatTurn(BaseModel):
    role: Literal["user", "coach"]
    content: str = Field(min_length=1, max_length=800)


class CoachChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    # Capped at 12 turns (~6 exchanges) — enough for real conversational
    # context without letting the prompt (and therefore token cost) grow
    # unbounded across a long-running chat.
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)
    language: str = "en"


class CoachChatResponse(BaseModel):
    reply: str
    messages_remaining_today: int


# ---------------------------------------------------------------------------
# "Damage Control" intervention (GET /coach/damage-control,
# services/damage_control_service.py) — triggered client-side
# (frontend/src/coach/damageModel.ts) right after a log that pushes today's
# calories well past target. 100% deterministic now: every field is computed
# from this user's own daily_logs / daily_calorie_summary / profiles rows.
# No AI, no request body — the frontend already knows the trigger food name
# and owns that bit of copy itself.
# ---------------------------------------------------------------------------
class DeflationInfo(BaseModel):
    spread_days: int
    per_day_kcal: int
    fat_equiv_g: int


class SparklinePoint(BaseModel):
    date: str  # YYYY-MM-DD
    calories: float
    target: float
    is_today: bool
    logged: bool  # False = no food logged that day (rendered as a gap, not a zero bar)


class DamageControlResponse(BaseModel):
    calories_over: float
    target_calories: float
    remaining_protein: float
    remaining_carbs: float
    remaining_fats: float
    deflation: DeflationInfo
    # Oldest first, exactly config.damage_control_sparkline_days entries,
    # ending today — the "zoom-out" chart data.
    sparkline: list[SparklinePoint]
    trailing_avg: int  # mean calories over logged days incl. today
    trailing_avg_excl_today: int  # the "your average barely moves" baseline
    walk_minutes: int  # "Move it" prefill — brisk-walk minutes ≈ the overage
    trimmed_tomorrow_target: int  # what "Trim tomorrow" would set


class TrimTomorrowResponse(BaseModel):
    temp_calorie_override: float
    temp_override_date: date


# ---------------------------------------------------------------------------
# Smart Meal Suggester (routers/coach.py, services/gemini_service.py's
# MEAL_SUGGESTION_PROMPT) — filters are a fixed enum, never free text, so
# (combined with the server-computed remaining-macros input) this whole
# request is trusted data end to end; no invalid_input escape hatch needed
# on the Gemini side for this one.
# ---------------------------------------------------------------------------
class MealSuggestionRequest(BaseModel):
    filters: list[Literal["high_protein", "low_fat", "budget", "fast_prep"]] = Field(
        default_factory=list, max_length=4
    )
    language: str = "en"


class MealSuggestion(BaseModel):
    name: str
    # Typical serving weight for the WHOLE suggestion, in grams — lets a
    # logged suggestion support the same weight-based rescale every other
    # food entry in this app gets (see nutritionMath.ts's
    # scaleMacrosByWeight), instead of being a dead flat number forever.
    # NOT part of Gemini's own per-suggestion schema (see
    # gemini_service.py::_MEAL_SUGGESTION_ITEM_SCHEMA's own comment on why) —
    # always computed server-side as the sum of `ingredients` before this
    # model is constructed. Field default (150) is a defensive placeholder
    # only, for the theoretical case ingredients ends up empty.
    weight_g: float = Field(gt=0, le=10000, default=150)
    calories: float
    protein: float
    carbs: float
    fats: float
    fiber: float = 0
    sugar: float = 0
    sodium: float = 0
    # Short "why this fits" line (e.g. "lean and quick — ready in 10 minutes").
    note: str = ""
    # Per-component breakdown (e.g. "Grilled chicken breast" / "Jasmine rice" /
    # "Steamed broccoli" for one composite suggestion) — same IngredientItem
    # shape and reconcile-then-sum guarantee as a scan result's own
    # `ingredients` (see gemini_service.py::_finalize_ingredients), just
    # capped lower (6, not 15/12) — partly because a suggested recipe has
    # fewer realistic distinct components than an arbitrary scanned plate,
    # and partly a hard constraint: Gemini's structured-output schema hits an
    # opaque 400 error past this cap for this particular nesting shape (see
    # _MEAL_SUGGESTION_ITEM_SCHEMA's comment). Always populated by the
    # backend before this model is constructed — never actually None/empty
    # in a real response, but Optional so a caller constructing this
    # manually isn't forced to.
    ingredients: Optional[list[IngredientItem]] = Field(default=None, max_length=6)


class MealSuggestionsResponse(BaseModel):
    suggestions: list[MealSuggestion]


# ---------------------------------------------------------------------------
# Discover (routers/discover.py) — recipes and workout plans are curated,
# static content shipped with the backend (backend/data/discover_data.py),
# not per-user rows; exercises and products are live proxies to free/keyless
# external APIs (wger.de, Open Food Facts) reshaped into these lean response
# models. Nothing here is user-owned, so none of these carry a user_id.
# ---------------------------------------------------------------------------
class RecipeResult(BaseModel):
    id: str
    icon: str  # category key — see frontend/src/discover/art.ts's ICONS map for the pictogram/color
    name: str
    # Short, punchy one-line hook shown under the name on the card/detail
    # sheet (e.g. "Restaurant-style char, zero guesswork") — editorial copy,
    # not a nutrition fact, so it's Optional rather than forced on every
    # entry. See data/discover_data.py's module docstring for the bilingual
    # source shape.
    tagline: Optional[str] = None
    tags: list[str]
    prep_minutes: int
    servings: int
    weight_g: float  # approximate weight of one serving — lets "log this" create a real SavedMeal
    calories: float
    protein: float
    carbs: float
    fats: float
    fiber: float
    ingredients: list[str]
    instructions: list[str]
    # Curated photo (Wikimedia Commons, hotlinked — same external-image trust
    # model already used for exercises/products below) — see
    # data/discover_data.py's module comment for sourcing notes.
    image_url: Optional[str] = None


class WorkoutPlanExercise(BaseModel):
    name: str
    sets: int
    reps: str  # a range/rep-scheme string (e.g. "8-12", "AMRAP") reads better than forcing a single int
    # Short "how to perform it" cue, looked up from discover_data.EXERCISE_HOW_TO
    # and localized — see routers/discover.py. None only if a plan ever
    # references an exercise name with no curated cue (shouldn't happen for the
    # built-in plans; kept Optional defensively rather than crashing on a typo).
    description: Optional[str] = None


class WorkoutPlanDay(BaseModel):
    label: str
    exercises: list[WorkoutPlanExercise]


class WorkoutPlanResult(BaseModel):
    id: str
    icon: str  # category key — see frontend/src/discover/art.ts's ICONS map for the pictogram/color
    name: str
    tags: list[str]
    level: str  # "beginner" | "intermediate" | "advanced"
    days: list[WorkoutPlanDay]
    image_url: Optional[str] = None


class ExerciseResult(BaseModel):
    id: int
    name: str
    category: str
    muscles: list[str]
    equipment: list[str]
    image_url: Optional[str] = None
    # CC-BY-SA attribution, as wger.de's API terms require when displaying
    # their exercise data — surfaced in the UI, not just kept server-side.
    license_author: Optional[str] = None
    # Short "how to perform it" cue — for a curated POPULAR_EXERCISES entry
    # this is the localized discover_data.EXERCISE_HOW_TO text; for a live
    # wger.de search result this is wger's own (English-only) description
    # when it has one, else the same curated fallback by exercise name.
    description: Optional[str] = None


# ---------------------------------------------------------------------------
# Discover activity (GET /discover/activity, "closing the loop") —
# a read-time rollup of daily_logs.discover_recipe_id over the retained
# window (services/discover_service.py). No new table: same "computed on
# read, no second source of truth" principle as trends_service.compute_trends.
# Because it reads only the 7-day retention window, `cooked_count` is
# necessarily "recipes cooked recently", not an all-time total — a known,
# accepted consequence of the one-column design (see the memory note /
# CLAUDE.md's data-retention section), consistent with how streaks and
# trends are already window-capped everywhere else in this app.
# ---------------------------------------------------------------------------
class DiscoverRotationEntry(BaseModel):
    recipe_id: str
    times_cooked: int
    last_cooked_at: datetime


class DiscoverActivityResponse(BaseModel):
    # len(RECIPES) — carried to the client so the "X of N" copy never
    # hardcodes a second 39 (same discipline as pet_state.max_hearts).
    total_recipes: int
    # Distinct discover_recipe_id values seen in the retained window.
    cooked_count: int
    # Recipes cooked 2+ times in the window, most-cooked first — the
    # "Your rotation" rail's 1-tap re-log shelf.
    rotation: list[DiscoverRotationEntry]


# ---------------------------------------------------------------------------
# Discover weekly challenge (GET /discover/challenge, "The Payoff").
# `progress` is recomputed live from daily_logs on every read (same read-time
# rollup as DiscoverActivityResponse), so the bar reflects a just-logged cook
# immediately rather than waiting for pet_scheduler.py's 30-minute sweep. The
# sweep owns the side effects only: setting completed_at and healing one
# Ollie heart. `title`/`description` are already localized to the request's
# `language` (see routers/discover.py), same as RecipeResult.
# ---------------------------------------------------------------------------
class DiscoverChallengeResponse(BaseModel):
    iso_week: str  # e.g. "2026-W35" — the user's own local ISO week
    challenge_key: str
    title: str
    description: str
    progress: int  # distinct qualifying Discover recipes cooked this week
    target: int
    completed: bool
    # True only once the sweep has actually applied the +1 heart for this
    # week's completion (or determined hearts were already full). Lets the
    # frontend show "challenge done, heart on its way" vs. "heart restored".
    heart_awarded: bool
    # Distinct challenge keys this user has ever completed — the badge shelf.
    earned_badge_keys: list[str]
    earned_badge_count: int


# ---------------------------------------------------------------------------
# GET /bootstrap (routers/bootstrap.py) — the seven boot reads in one response.
# Each slice is exactly what its own route returns, or null when that slice
# failed (and then named in `failed`).
# ---------------------------------------------------------------------------
BOOTSTRAP_SLICE_MODELS = {
    "targets": TargetsResponse,
    "logs": list[DailyLogListItem],
    "water": WaterSummaryResponse,
    "saved_meals": list[SavedMealResponse],
    "day": DayStateResponse,
    "pet": PetStateResponse,
    "weekly_plan": list[WeeklyPlanDayResponse],
}


class BootstrapResponse(BaseModel):
    targets: Optional[TargetsResponse] = None
    logs: Optional[list[DailyLogListItem]] = None
    water: Optional[WaterSummaryResponse] = None
    saved_meals: Optional[list[SavedMealResponse]] = None
    day: Optional[DayStateResponse] = None
    pet: Optional[PetStateResponse] = None
    weekly_plan: Optional[list[WeeklyPlanDayResponse]] = None
    failed: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# What broke in the app (routers/client_errors.py)
# ---------------------------------------------------------------------------
class ClientError(BaseModel):
    message: str = Field(min_length=1, max_length=300)
    stack: str = Field(default="", max_length=1500)
    screen: str = Field(default="", max_length=40)
    build: str = Field(default="", max_length=40)
    browser: str = Field(default="", max_length=200)


# ---------------------------------------------------------------------------
# What someone writes to us from Settings (routers/feedback.py)
# ---------------------------------------------------------------------------
class FeedbackCreate(BaseModel):
    kind: Literal["problem", "idea", "other"]
    # The same bounds as public.feedback's own check.
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    screen: str = Field(default="", max_length=40)
    build: str = Field(default="", max_length=40)
    browser: str = Field(default="", max_length=200)
    language: Literal["en", "ro"] = "en"
