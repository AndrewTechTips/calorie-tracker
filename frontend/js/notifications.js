import { api } from "./api.js";
import { VAPID_PUBLIC_KEY } from "./config.js";
import { showToast } from "./ui.js";
import { getLanguage, onLanguageChange, t } from "./i18n.js";
import { isSignedIn } from "../src/auth/session";

// Real Web Push (VAPID) — replaces the old local-only, tab-must-be-open
// reminder system (frontend/js/reminders.js, removed). The firing decision
// now lives entirely server-side (backend/services/notification_scheduler.py)
// so this module's only job is: (1) keep the browser's push subscription and
// this device's copy of it on the backend in sync, and (2) sync the settings
// UI toggles against GET/PUT /notifications/preferences. Nothing here polls
// or fires a notification itself anymore — doing that from an open tab
// alongside the server would risk a duplicate for the same event.
//
// Defaults deliberately mirror sql/schema.sql's own column defaults exactly
// (push_enabled false — a subscription still requires a real user gesture —
// everything else true/on) so that the very first time a user flips the
// master toggle, they land on a fully-configured, motivating setup with zero
// extra taps: a 7 PM daily reminder, smart nudges, and the weekly recap —
// see reminders.defaultsHint in index.html for the copy that tells them so.
const DEFAULT_PREFERENCES = {
  push_enabled: false,
  daily_reminder_enabled: true,
  reminder_mode: "fixed",
  daily_reminder_time: "19:00",
  reminder_interval_hours: 4,
  smart_nudges_enabled: true,
  weekly_recap_enabled: true,
  quiet_hours_start: "22:00",
  quiet_hours_end: "08:00",
  language: "en",
};

let preferences = { ...DEFAULT_PREFERENCES };
// A push on/off change in flight (permission prompt, subscribe), so the
// Settings toggle can hold its new position and refuse a second tap.
let pushBusy = false;
// Bumped on every confirmed save; the Settings panel shows "Saved" briefly
// whenever it changes.
let savedCount = 0;
// Guards the language-change listener below: don't PUT a language-only patch
// before the real GET /notifications/preferences has ever resolved, or it
// would overwrite every other field with DEFAULT_PREFERENCES' placeholders.
let preferencesLoaded = false;

// --- Device health (2026-10-01) ---------------------------------------------
// `preferences.push_enabled` is the account's WISH for notifications; whether
// anything can actually deliver them is a separate fact. A browser can drop
// its push subscription on its own — cleared site data, a home-screen app
// removed, a permission auto-revoked for disuse — and the backend then prunes
// the dead endpoint. Push stays "on" in Settings while nothing arrives
// anywhere, and nothing ever said so (found 2026-10-01: 2 of 3 push-enabled
// accounts, both active users). On every sign-in this module now checks this
// device and either repairs it silently (permission still granted: a fresh
// subscription needs no prompt) or says what is wrong and offers the fix.
//
// deviceCount: how many devices the account can be reached on, from
//   GET /notifications/preferences (null = unknown — never treated as 0).
// deviceState: "ok" | "needs-action" (one tap re-enables it here) |
//   "blocked" (the browser denies permission — only its own settings can
//   undo that) | "unsupported" (this browser has no Web Push at all).
let deviceCount = null;
let deviceState = "ok";
const DEAD_PUSH_ANNOUNCED_KEY = "ironlog:dead-push-announced";

function pushSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from(rawData, (char) => char.charCodeAt(0));
}

// A stable per-install id, generated once and kept forever. This — not the
// push `endpoint`, which the browser silently rotates on its own (key
// refresh, storage pressure) — is what the backend upserts on to guarantee
// exactly ONE subscription row per device: every rotation lands back on the
// same row instead of leaving the pre-rotation endpoint behind as a
// still-briefly-deliverable orphan (the duplicate-notification bug). See
// sql/schema.sql's push_subscriptions.device_id comment.
const DEVICE_ID_KEY = "ironlog:device-id";
let sessionDeviceId = null;
function randomId() {
  try {
    if (crypto?.randomUUID) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    // localStorage blocked (private mode / partitioned iframe): a
    // per-session id still collapses THIS session's rotations, just not
    // across restarts.
    if (!sessionDeviceId) sessionDeviceId = randomId();
    return sessionDeviceId;
  }
}

// True iff `subscription` was minted with exactly `vapidKey` as its
// applicationServerKey. A subscription left over from a different (old) VAPID
// key produces an endpoint whose pushes the backend's current VAPID
// signature can't authenticate — the push service 403s it and it becomes a
// silently-dead row — so reusing it must be avoided. `options` is unset in a
// few older engines: treat "can't tell" as a match rather than churn a
// perfectly good subscription.
function subscriptionMatchesVapidKey(subscription, vapidKey) {
  try {
    const current = subscription.options?.applicationServerKey;
    if (!current) return true;
    const a = new Uint8Array(current);
    const b = urlBase64ToUint8Array(vapidKey);
    return a.length === b.length && a.every((byte, i) => byte === b[i]);
  } catch {
    return true;
  }
}

// --- The store the Settings panel renders (UPGRADE_PLAN.md Phase 3.1b) -----
// This module owns the state and every side effect; the panel itself is React
// (src/settings/NotificationSettings.tsx) and only reads this snapshot and
// calls the actions below. Kept framework-free because the boot path (the
// per-sign-in load, the device check, the dashboard toast, the onboarding's
// reminder step) needs it long before, or without, any React.
const listeners = new Set();
let snapshot = null;

function emit() {
  snapshot = null;
  for (const listener of listeners) listener();
}

export function subscribeNotifications(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** One immutable object per change, as useSyncExternalStore requires. */
export function getNotificationsSnapshot() {
  if (!snapshot) {
    snapshot = {
      preferences,
      loaded: preferencesLoaded,
      supported: pushSupported() && Boolean(VAPID_PUBLIC_KEY),
      pushBusy,
      deviceState,
      deviceCount,
      savedCount,
    };
  }
  return snapshot;
}

// Debounced so N preference changes made in quick succession (flipping a
// couple of toggles, adjusting both quiet-hours fields back to back) collapse
// into ONE PUT instead of N round trips — each one was previously firing
// immediately on its own "change" event. Optimistic apply is still instant
// (the Settings panel shows every change the moment it is made, same as
// before); only the actual network write is delayed and batched.
const SAVE_DEBOUNCE_MS = 500;
let saveTimer = null;
// Snapshot of `preferences` from just BEFORE the current pending batch's
// first change — captured once per batch (null between batches), not
// per-patch, so a failed flush rolls back the WHOLE batch atomically rather
// than leaving it partially applied.
let pendingBatchSnapshot = null;

async function flushSave() {
  saveTimer = null;
  const toSend = preferences;
  const rollbackTo = pendingBatchSnapshot;
  pendingBatchSnapshot = null;
  try {
    await api.updateNotificationPreferences(toSend);
    savedCount += 1;
    emit();
  } catch {
    // Roll back to what the backend actually has — without this, a failed
    // save (flaky connection, backend hiccup) left the UI showing e.g.
    // "hourly reminders" selected while the server silently kept whatever
    // config it had before, so the schedule the user sees on screen and the
    // one actually running server-side would quietly disagree. The backend
    // is the sole source of truth for what fires (services/
    // notification_scheduler.py), so the UI must reflect its real state,
    // not the un-persisted optimistic guess. Still a toast, deliberately —
    // this is a real failure the user should notice, unlike the quiet
    // success case above.
    preferences = rollbackTo;
    emit();
    showToast(t("reminders.saveFailedToast"), "error");
  }
}

// `immediate` skips the debounce and flushes right away — used only for
// push_enabled (see the master toggle handler below): that change is always
// paired with a real, already-awaited subscribe/unsubscribe side effect, so
// leaving the matching preference row un-persisted for a debounce window is
// a real risk (navigate away/close the tab inside that window and the
// backend never learns push is on, even though a live subscription now
// exists) — not just a missed batching opportunity, unlike every other
// field here.
function savePreferences(patch, { immediate = false } = {}) {
  // Stamps the CURRENT UI language onto every save, not just an explicit
  // language-change event — see backend/services/notification_scheduler.py's
  // localized copy, which reads this stored value for every push it sends
  // (a background sweep has no live request to read a language header
  // from). This keeps it correct with zero extra plumbing even for a user
  // who switches language once and never touches Settings → Notifications
  // again afterward.
  if (pendingBatchSnapshot === null) pendingBatchSnapshot = preferences;
  preferences = { ...preferences, ...patch, language: getLanguage() }; // optimistic, applied immediately regardless of debounce
  emit();
  clearTimeout(saveTimer);
  if (immediate) {
    flushSave();
  } else {
    saveTimer = setTimeout(flushSave, SAVE_DEBOUNCE_MS);
  }
}

async function subscribeAndRegister() {
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  // Strictly reuse-or-replace: an existing subscription is kept ONLY if it
  // was created with the VAPID key we still use. A mismatch (key rotated, or
  // a leftover from another deploy) is torn down first so the subscribe
  // below mints one fresh endpoint the backend can actually authenticate —
  // never two.
  if (subscription && !subscriptionMatchesVapidKey(subscription, VAPID_PUBLIC_KEY)) {
    await subscription.unsubscribe().catch(() => {});
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  await api.subscribePush(subscription.toJSON(), getDeviceId());
}

// Full teardown, not just flipping the preference flag — see
// sql/schema.sql's push_enabled column comment for why: a subscription this
// user has switched off would otherwise sit forever un-pinged (and
// therefore never hit the backend's own 410-Gone self-cleaning path), which
// is exactly the kind of dead-row bloat this whole feature is supposed to
// avoid. Re-enabling later is still cheap (no fresh permission prompt).
async function unsubscribeAndDeregister() {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  await api.unsubscribePush(endpoint).catch(() => {
    /* best-effort — a now-invalid endpoint will also self-clean on its next attempted send */
  });
}

async function enablePush() {
  if (!VAPID_PUBLIC_KEY || !pushSupported()) return false;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    showToast(t("reminders.permissionDenied"), "error");
    return false;
  }
  try {
    await subscribeAndRegister();
    return true;
  } catch {
    showToast(t("reminders.subscribeFailedToast"), "error");
    return false;
  }
}

// Works out deviceState for THIS browser and, when it can, repairs it. Runs
// once per sign-in (loadNotificationState). Replaces the old resync-only
// step, which re-registered a subscription the browser still held but did
// nothing at all when the browser had lost it — the silent gap above.
async function checkDeviceHealth() {
  if (!preferences.push_enabled) {
    deviceState = "ok";
  } else if (!pushSupported() || !VAPID_PUBLIC_KEY) {
    // Already explained by #push-unavailable-hint; nothing to repair here.
    deviceState = "unsupported";
  } else if (Notification.permission === "denied") {
    deviceState = "blocked";
  } else if (Notification.permission !== "granted") {
    deviceState = "needs-action";
  } else {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription && subscriptionMatchesVapidKey(subscription, VAPID_PUBLIC_KEY)) {
      // Healthy browser side: keep the backend's copy current (device_id-keyed
      // server-side, so this also replaces an endpoint the browser rotated
      // while no tab was open). A network failure here is not a device
      // problem, so it never flips the state.
      deviceState = "ok";
      api.subscribePush(subscription.toJSON(), getDeviceId()).catch(() => {});
    } else {
      // Permission is granted but there is no usable subscription: mint a
      // new one. No prompt — the permission already exists. Some browsers
      // (Safari) still refuse a subscribe outside a user gesture; that
      // lands in the catch and falls back to the one-tap button.
      try {
        await subscribeAndRegister();
        deviceState = "ok";
        deviceCount = Math.max(deviceCount ?? 0, 1);
      } catch {
        deviceState = "needs-action";
      }
    }
  }
  emit();
  maybeAnnounceDeadPush();
}

// The dashboard can't rely on anyone opening Settings, so when NOTHING can
// reach this account (no device anywhere, and this one needs the user) it
// says so once a day per device, with the fix one tap away.
function maybeAnnounceDeadPush() {
  if (!preferences.push_enabled || deviceCount !== 0) return;
  if (deviceState !== "needs-action" && deviceState !== "blocked") return;
  const today = new Date().toDateString();
  try {
    if (localStorage.getItem(DEAD_PUSH_ANNOUNCED_KEY) === today) return;
    localStorage.setItem(DEAD_PUSH_ANNOUNCED_KEY, today);
  } catch {
    /* storage unavailable: announcing again next open is the safe side */
  }
  // Delayed past the boot render so it isn't immediately replaced by a
  // toast another module raises while the dashboard loads.
  setTimeout(() => {
    if (!isSignedIn()) return;
    if (deviceState === "needs-action") {
      showToast(t("reminders.deadPushToast"), "default", {
        label: t("reminders.reactivateBtn"),
        onClick: () => reactivateThisDevice(),
      });
    } else {
      showToast(t("reminders.deadPushBlockedToast"));
    }
  }, 2500);
}

// The one-tap fix. Always runs from a click (Settings button or the
// dashboard toast's action), which is what lets enablePush() show the
// permission prompt where a browser requires a user gesture for it.
export async function reactivateThisDevice() {
  const ok = await enablePush(); // shows its own error toasts on failure
  if (!ok) {
    if (pushSupported() && Notification.permission === "denied") deviceState = "blocked";
    emit();
    return;
  }
  deviceState = "ok";
  deviceCount = Math.max(deviceCount ?? 0, 1);
  emit();
  showToast(t("reminders.reactivatedToast"), "success");
}

// Called by app.js on every sign-in (a restored session on boot included).
// The preferences used to be fetched once, at module init — so a user who
// signed in without a page reload (after a sign-out, say) got Settings
// showing the DEFAULTS, and any notification setting they then changed was
// saved on top of those placeholders, overwriting their real ones.
export function loadNotificationState() {
  api
    .getNotificationPreferences()
    .then(({ device_count: count, ...prefs }) => {
      preferences = { ...DEFAULT_PREFERENCES, ...prefs };
      deviceCount = typeof count === "number" ? count : null;
      preferencesLoaded = true;
      emit();
      checkDeviceHealth().catch(() => {
        /* best-effort: worst case the notice simply isn't shown this time */
      });
    })
    .catch(() => {
      /* Settings just show defaults on a fetch failure — not fatal, no toast on first load */
    });
}

// Called by app.js on sign-out: nothing reloads the page, so without this
// the next account to sign in on this tab would briefly see — and could
// save over — the previous account's notification settings.
export function resetNotificationState() {
  clearTimeout(saveTimer);
  saveTimer = null;
  pendingBatchSnapshot = null;
  preferences = { ...DEFAULT_PREFERENCES };
  preferencesLoaded = false;
  deviceCount = null;
  deviceState = "ok";
  pushBusy = false;
  emit();
}

// --- Actions the Settings panel calls -------------------------------------

/** A change to any preference other than push itself: applied at once,
 *  saved (debounced) a moment later. */
export function setNotificationPreference(patch) {
  savePreferences(patch);
}

/** The master switch. Turning on may show the permission prompt, so it must
 *  run from the tap; turning off removes this device's subscription and the
 *  backend drops every device row. Returns whether push ended up on. */
export async function setPushEnabled(on) {
  if (pushBusy) return preferences.push_enabled;
  pushBusy = true;
  emit();
  try {
    if (on) {
      const ok = await enablePush(); // shows its own error toasts
      if (!ok) return false;
      savePreferences({ push_enabled: true }, { immediate: true });
      deviceState = "ok";
      deviceCount = Math.max(deviceCount ?? 0, 1);
      return true;
    }
    await unsubscribeAndDeregister().catch(() => {});
    savePreferences({ push_enabled: false }, { immediate: true });
    deviceState = "ok";
    deviceCount = 0;
    return false;
  } finally {
    pushBusy = false;
    emit();
  }
}

export async function sendTestNotification() {
  try {
    await api.sendTestNotification();
    showToast(t("reminders.testSentToast"), "success");
  } catch {
    showToast(t("reminders.testFailedToast"), "error");
  }
}

// Wired once at boot: the service worker's rotation handoff and the
// language follow-up below.
export function initNotifications() {
  // sw.js's pushsubscriptionchange handler hands a freshly browser-rotated
  // subscription to every open client via postMessage (it has no
  // authenticated Supabase session available to call the backend directly
  // from inside a service worker) — this is the other half of that handoff.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data?.type !== "ironlog:push-subscription-changed") return;
      // Register the rotated endpoint (device_id-keyed, so it REPLACES this
      // device's row, not adds one) and — belt and braces for a push
      // service that keeps the old endpoint briefly deliverable — explicitly
      // delete the pre-rotation endpoint too.
      api.subscribePush(event.data.subscription, getDeviceId()).catch(() => {});
      if (event.data.oldEndpoint) api.unsubscribePush(event.data.oldEndpoint).catch(() => {});
    });
  }

  // A language switch (Settings' own language toggle) should retarget which
  // language future background pushes arrive in too, not just the visible
  // UI — savePreferences() already stamps getLanguage() onto every save, so
  // an empty patch here is enough to push just that one field. Guarded on
  // preferencesLoaded so this can never fire (and overwrite real settings
  // with placeholder defaults) before the initial GET above has resolved.
  //
  // preferencesLoaded is NOT sufficient on its own, which is the bug this
  // guard fixes: it is module-level state and nothing resets it on sign-out
  // (the page never reloads on logout), so after one signed-in session it
  // stays true for the rest of the page's life — including on the auth
  // screen. The language switcher there is deliberately reachable without an
  // account, so toggling it fired this authenticated PUT with no session,
  // which 401'd and surfaced as a "Couldn't save that — try again." toast on
  // a screen that has nothing to save. isSignedIn() is the missing half.
  onLanguageChange(() => {
    if (preferencesLoaded && isSignedIn()) savePreferences({});
  });
}

// --- The onboarding's reminder step (UPGRADE_PLAN.md Phase 2.6b) -----------
// True when this browser can take a push subscription at all. The step is
// skipped otherwise, rather than shown with a button that cannot work.
export function canOfferReminders() {
  return Boolean(VAPID_PUBLIC_KEY) && pushSupported() && Notification.permission !== "denied";
}

// Turns on the one daily reminder at `time` ("HH:MM"). Must run from a click:
// it may show the browser's permission prompt. Returns "on", "denied" (the
// browser said no) or "failed" (anything else; nothing is left half-on).
export async function turnOnDailyReminder(time) {
  if (!canOfferReminders()) {
    return typeof Notification !== "undefined" && Notification.permission === "denied" ? "denied" : "failed";
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return "failed";
  let permission;
  try {
    permission = await Notification.requestPermission();
  } catch {
    return "failed";
  }
  if (permission !== "granted") return permission === "denied" ? "denied" : "failed";
  let hadSubscription = true;
  try {
    // `ready` never settles without an active service worker; don't leave
    // the button spinning on that.
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error("no service worker")), 8000)),
    ]);
    hadSubscription = Boolean(await registration.pushManager.getSubscription());
    // Never save over real settings with the placeholders: read them first
    // when the per-sign-in load has not landed yet.
    if (!preferencesLoaded) {
      const { device_count: count, ...prefs } = await api.getNotificationPreferences();
      preferences = { ...DEFAULT_PREFERENCES, ...prefs };
      deviceCount = typeof count === "number" ? count : null;
      preferencesLoaded = true;
    }
    await subscribeAndRegister();
    const next = {
      ...preferences,
      push_enabled: true,
      daily_reminder_enabled: true,
      reminder_mode: "fixed",
      daily_reminder_time: time,
      language: getLanguage(),
    };
    await api.updateNotificationPreferences(next);
    clearTimeout(saveTimer);
    saveTimer = null;
    pendingBatchSnapshot = null;
    preferences = next;
    deviceState = "ok";
    deviceCount = Math.max(deviceCount ?? 0, 1);
    emit();
    return "on";
  } catch {
    // A subscription minted here before a failed save would be a device
    // the backend does not know is on: take it back down. One that was
    // already there before this call is left alone.
    if (!hadSubscription) await unsubscribeAndDeregister().catch(() => {});
    return "failed";
  }
}
