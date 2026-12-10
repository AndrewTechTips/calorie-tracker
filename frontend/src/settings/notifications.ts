// Web Push (was js/notifications.js). What to send and when is the server's
// business (backend/services/notification_scheduler.py); this keeps the
// browser's subscription registered there and saves the preferences. No
// React: it runs at every sign-in. The panel is NotificationSettings.tsx.
import { VAPID_PUBLIC_KEY } from "../../js/config.js";
import { getLanguage, onLanguageChange } from "../../js/i18n.js";
import { showToast } from "../../js/ui.js";
import { api } from "../api/api";
import type { components } from "../api/schema";
import { isSignedIn } from "../auth/session";
import { toast } from "../components/toast";
import { t } from "../i18n";

export type NotificationPreferences = components["schemas"]["NotificationPreferences"];
/** Whether this browser can be reached: "needs-action" is one tap away from
 *  it, "blocked" only its own settings can undo. */
export type DeviceState = "ok" | "needs-action" | "blocked" | "unsupported";

export interface NotificationsSnapshot {
  preferences: NotificationPreferences;
  loaded: boolean;
  supported: boolean;
  /** Push is being turned on or off (there may be a prompt up). */
  pushBusy: boolean;
  deviceState: DeviceState;
  /** How many devices reach this account; null when not known. */
  deviceCount: number | null;
  /** Goes up with each save that got through. */
  savedCount: number;
}

// The columns' own defaults in sql/schema.sql.
const DEFAULTS: NotificationPreferences = {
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

/** What the server has, as far as is known. */
let server: NotificationPreferences = { ...DEFAULTS };
/** Changes on their way to it, and those that have yet to leave. */
let sending: Partial<NotificationPreferences> = {};
let unsaved: Partial<NotificationPreferences> = {};
/** What is on screen: all of the above. */
let preferences: NotificationPreferences = { ...DEFAULTS };
let loaded = false;
let pushBusy = false;
let deviceState: DeviceState = "ok";
let deviceCount: number | null = null;
let savedCount = 0;
// Goes up at each sign-in and sign-out: an answer to a question asked before
// that is about another account.
let session = 0;

const pushSupported = (): boolean => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const canPush = (): boolean => pushSupported() && Boolean(VAPID_PUBLIC_KEY);
const language = (): NotificationPreferences["language"] => (getLanguage() === "ro" ? "ro" : "en");

// ---------------------------------------------------------------------------
// The store the panel reads
// ---------------------------------------------------------------------------
const listeners = new Set<() => void>();
let snapshot: NotificationsSnapshot | null = null;

function emit(): void {
  preferences = { ...server, ...sending, ...unsaved };
  snapshot = null;
  for (const listener of listeners) listener();
}

export function subscribeNotifications(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getNotificationsSnapshot(): NotificationsSnapshot {
  snapshot ??= { preferences, loaded, supported: canPush(), pushBusy, deviceState, deviceCount, savedCount };
  return snapshot;
}

// ---------------------------------------------------------------------------
// The preferences
// ---------------------------------------------------------------------------
/** Reads the account's own. False: someone else is signed in by now. */
async function load(): Promise<boolean> {
  const at = session;
  const { device_count: count, ...saved } = await api.getNotificationPreferences();
  if (at !== session) return false;
  server = { ...DEFAULTS, ...saved };
  deviceCount = typeof count === "number" ? count : null;
  loaded = true;
  emit();
  return true;
}

const SAVE_DELAY_MS = 500; // several changes in a row are one request
let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** One request at a time, or an earlier one could land last. */
let saves: Promise<void> = Promise.resolve();

function save(): Promise<void> {
  clearTimeout(saveTimer);
  const at = session;
  saves = saves.then(() => send(at));
  return saves;
}

async function send(at: number): Promise<void> {
  if (at !== session || !Object.keys(unsaved).length) return;
  try {
    // Never over settings that have not been read: those on screen are only
    // the defaults.
    if (!loaded && !(await load())) return;
    sending = unsaved;
    unsaved = {};
    const next = { ...server, ...sending };
    await api.updateNotificationPreferences(next);
    if (at !== session) return;
    server = next;
    savedCount += 1;
  } catch {
    if (at !== session) return;
    // What is on screen must be what will happen: back to what the server
    // has, but for anything changed again meanwhile.
    if (!loaded) unsaved = {};
    showToast(t("reminders.saveFailedToast"), "error");
  } finally {
    if (at === session) {
      sending = {};
      emit();
    }
  }
}

/** Shown at once, saved a moment later. The language goes along: what is sent
 *  in the background is written in the one last used here. */
function change(patch: Partial<NotificationPreferences>): void {
  unsaved = { ...unsaved, ...patch, language: language() };
  emit();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, SAVE_DELAY_MS);
}

/** Any preference but push itself. */
export const setNotificationPreference = (patch: Partial<NotificationPreferences>): void => change(patch);

// ---------------------------------------------------------------------------
// This browser's subscription
// ---------------------------------------------------------------------------
function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/** Made with the key in use. With another, nothing sent to it arrives. Where
 *  the browser does not say, it is taken for good. */
function isCurrent(subscription: PushSubscription): boolean {
  try {
    const made = subscription.options?.applicationServerKey;
    if (!made) return true;
    const a = new Uint8Array(made);
    const b = keyBytes(VAPID_PUBLIC_KEY);
    return a.length === b.length && a.every((byte, i) => byte === b[i]);
  } catch {
    return true;
  }
}

// This install's own id, made once. The browser changes a subscription's
// address as it likes; by this id the server replaces the old one, instead
// of sending everything twice.
const DEVICE_ID_KEY = "ironlog:device-id";
let fallbackId: string | null = null;

function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

function deviceId(): string {
  try {
    const known = localStorage.getItem(DEVICE_ID_KEY);
    if (known) return known;
    const id = randomId();
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    fallbackId ??= randomId();
    return fallbackId;
  }
}

const register = (subscription: PushSubscription): Promise<unknown> => api.subscribePush(subscription.toJSON(), deviceId());

async function subscribe(): Promise<void> {
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription = await pushManager.getSubscription();
  if (subscription && !isCurrent(subscription)) {
    await subscription.unsubscribe().catch(() => {});
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
  await register(subscription);
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function unsubscribe(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  // If this fails, the server drops it the next time it sends there.
  await api.unsubscribePush(endpoint).catch(() => {});
}

const RELEASE_MS = 2000;

/** Signing out: this account's reminders stop coming to this device, which
 *  may be someone else's next. They are back at its next sign-in here. */
export async function releaseDevice(): Promise<void> {
  const release = async () => {
    const subscription = await currentSubscription();
    if (subscription) await api.unsubscribePush(subscription.endpoint);
  };
  // Never what keeps someone from signing out.
  await Promise.race([release().catch(() => {}), new Promise((resolve) => setTimeout(resolve, RELEASE_MS))]);
}

/** From a tap: it may show the browser's permission prompt. */
async function enable(): Promise<boolean> {
  if (!canPush()) return false;
  try {
    if ((await Notification.requestPermission()) !== "granted") {
      showToast(t("reminders.permissionDenied"), "error");
      return false;
    }
    await subscribe();
    return true;
  } catch {
    showToast(t("reminders.subscribeFailedToast"), "error");
    return false;
  }
}

function reachable(): void {
  deviceState = "ok";
  deviceCount = Math.max(deviceCount ?? 0, 1);
}

// ---------------------------------------------------------------------------
// Is anything arriving? Push can be on for the account while this browser has
// lost its subscription (site data cleared, permission taken back). Checked
// at each sign-in: mended without a word if it can be, else said.
// ---------------------------------------------------------------------------
async function checkDevice(): Promise<void> {
  const at = session;
  const found = await deviceCondition();
  if (at !== session) return;
  deviceState = found;
  emit();
  announce();
}

async function deviceCondition(): Promise<DeviceState> {
  if (!preferences.push_enabled) return "ok";
  if (!canPush()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted") return "needs-action";
  const at = session;
  const { pushManager } = await navigator.serviceWorker.ready;
  const subscription = await pushManager.getSubscription();
  if (at !== session) return "ok";
  if (subscription && isCurrent(subscription)) {
    // The server's copy may be out of date. No network is no fault of this
    // device's.
    register(subscription).catch(() => {});
    return "ok";
  }
  try {
    await subscribe();
    if (at === session) deviceCount = Math.max(deviceCount ?? 0, 1);
    return "ok";
  } catch {
    return "needs-action"; // Safari wants a tap for it
  }
}

const ANNOUNCED_KEY = "ironlog:dead-push-announced";
const ANNOUNCE_DELAY_MS = 2500; // after what the dashboard has to say

/** Nothing reaches this account at all: said once a day, with the way out. */
function announce(): void {
  if (!preferences.push_enabled || deviceCount !== 0) return;
  if (deviceState !== "needs-action" && deviceState !== "blocked") return;
  const today = new Date().toDateString();
  try {
    if (localStorage.getItem(ANNOUNCED_KEY) === today) return;
    localStorage.setItem(ANNOUNCED_KEY, today);
  } catch {
    // then again next time
  }
  const at = session;
  setTimeout(() => {
    if (at !== session || !isSignedIn()) return;
    if (deviceState === "needs-action")
      toast(t("reminders.deadPushToast"), { action: { label: t("reminders.reactivateBtn"), onClick: () => void reactivateThisDevice() } });
    else showToast(t("reminders.deadPushBlockedToast"));
  }, ANNOUNCE_DELAY_MS);
}

/** The way out, from a tap. */
export async function reactivateThisDevice(): Promise<void> {
  if (await enable()) {
    reachable();
    showToast(t("reminders.reactivatedToast"), "success");
  } else if (pushSupported() && Notification.permission === "denied") deviceState = "blocked";
  emit();
}

// ---------------------------------------------------------------------------
// Called from outside
// ---------------------------------------------------------------------------
function reset(): void {
  session++;
  clearTimeout(saveTimer);
  server = { ...DEFAULTS };
  sending = {};
  unsaved = {};
  loaded = false;
  pushBusy = false;
  deviceCount = null;
  deviceState = "ok";
  emit();
}

/** At each sign-in. */
export function loadNotificationState(): void {
  reset();
  load()
    .then((mine) => (mine ? checkDevice() : undefined))
    .catch(() => {
      // The panel shows the defaults; saving reads the real ones first.
    });
}

/** At each sign-out. Nothing reloads the page, and the next account must not
 *  see, or save, this one's settings. */
export const resetNotificationState = (): void => reset();

/** The master switch, from a tap. Whether push ended up on. */
export async function setPushEnabled(on: boolean): Promise<boolean> {
  if (pushBusy) return preferences.push_enabled;
  const at = session;
  pushBusy = true;
  emit();
  try {
    if (on) {
      if (!(await enable()) || at !== session) return false;
      reachable();
    } else {
      await unsubscribe().catch(() => {});
      if (at !== session) return false;
      deviceState = "ok";
      deviceCount = 0;
    }
    change({ push_enabled: on });
    void save(); // now: the subscription is already there, or gone
    return on;
  } finally {
    if (at === session) {
      pushBusy = false;
      emit();
    }
  }
}

export async function sendTestNotification(): Promise<void> {
  try {
    await api.sendTestNotification();
    showToast(t("reminders.testSentToast"), "success");
  } catch {
    showToast(t("reminders.testFailedToast"), "error");
  }
}

/** Once, at boot. */
export function initNotifications(): void {
  // The service worker's news that the browser changed this subscription's
  // address. It has no session of its own to tell the server with.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", ({ data }) => {
      if (data?.type !== "ironlog:push-subscription-changed" || !isSignedIn()) return;
      api.subscribePush(data.subscription, deviceId()).catch(() => {});
      if (data.oldEndpoint) api.unsubscribePush(data.oldEndpoint).catch(() => {});
    });
  }
  // Also on the sign-in screen, where there is nothing to save.
  onLanguageChange(() => {
    if (loaded && isSignedIn()) change({});
  });
}

// ---------------------------------------------------------------------------
// The onboarding's reminder step
// ---------------------------------------------------------------------------
export const canOfferReminders = (): boolean => canPush() && Notification.permission !== "denied";

const READY_MS = 8000;

/** The daily reminder at `time` ("HH:MM"), from a tap. After anything but
 *  "on", nothing is left half on. */
export async function turnOnDailyReminder(time: string): Promise<"on" | "denied" | "failed"> {
  if (!canOfferReminders()) return pushSupported() && Notification.permission === "denied" ? "denied" : "failed";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return "failed";
  const at = session;
  let hadOne = true;
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return permission === "denied" ? "denied" : "failed";
    // `ready` waits for ever where there is no service worker.
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("no service worker")), READY_MS)),
    ]);
    hadOne = Boolean(await registration.pushManager.getSubscription());
    if (!loaded && !(await load())) return "failed";
    await subscribe();
    if (at !== session) return "failed";
    const next: NotificationPreferences = {
      ...preferences,
      push_enabled: true,
      daily_reminder_enabled: true,
      reminder_mode: "fixed",
      daily_reminder_time: time,
      language: language(),
    };
    await api.updateNotificationPreferences(next);
    if (at !== session) return "failed";
    clearTimeout(saveTimer);
    unsaved = {};
    server = next;
    reachable();
    emit();
    return "on";
  } catch {
    // One made here, and not known to be on, would be in the way. One from
    // before is left alone.
    if (!hadOne) await unsubscribe().catch(() => {});
    return "failed";
  }
}
