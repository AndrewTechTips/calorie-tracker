// The notification preferences, and this browser's subscription. The browser
// and the backend are stand-ins.
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  api: {
    getNotificationPreferences: vi.fn(),
    updateNotificationPreferences: vi.fn(),
    subscribePush: vi.fn(async () => {}),
    unsubscribePush: vi.fn(async () => {}),
    sendTestNotification: vi.fn(async () => {}),
  },
  toasts: [] as string[],
  signedIn: true,
  lang: "en",
  onLang: () => {},
}));
vi.mock("../../src/api/api", () => ({ api: h.api }));
vi.mock("../../src/auth/session", () => ({ isSignedIn: () => h.signedIn }));
vi.mock("../../src/i18n", () => ({ t: (key: string) => key }));
vi.mock("../../js/i18n.js", () => ({ getLanguage: () => h.lang, onLanguageChange: (fn: () => void) => (h.onLang = fn) }));
vi.mock("../../src/components/toast", () => ({ showToast: (message: string) => h.toasts.push(message), toast: (message: string) => h.toasts.push(message) }));
vi.mock("../../js/config.js", () => ({ VAPID_PUBLIC_KEY: "AQID" })); // 1, 2, 3

import * as n from "../../src/settings/notifications";

// The browser ----------------------------------------------------------------
const KEY = new Uint8Array([1, 2, 3]).buffer;
interface Sub {
  endpoint: string;
  options: { applicationServerKey: ArrayBuffer };
  unsubscribe: () => Promise<boolean>;
  toJSON(): object;
}
let current: Sub | null;
let permission: string;
let store: Map<string, string>;
const made = (endpoint: string, key = KEY): Sub => ({
  endpoint,
  options: { applicationServerKey: key },
  unsubscribe: vi.fn(async () => {
    current = null;
    return true;
  }),
  toJSON: () => ({ endpoint }),
});
const pushManager = { getSubscription: vi.fn(async () => current), subscribe: vi.fn(async () => (current = made("fresh"))) };
let message: (event: { data: unknown }) => void;

const saved = { push_enabled: true, daily_reminder_time: "07:15", quiet_hours_start: "23:00", language: "ro", device_count: 1 };
const settle = () => vi.advanceTimersByTimeAsync(0);
const state = () => n.getNotificationsSnapshot();
const deferred = () => {
  let resolve!: (v?: unknown) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.toasts = [];
  h.signedIn = true;
  h.lang = "en";
  current = made("old");
  permission = "granted";
  store = new Map();
  const registration = { pushManager };
  vi.stubGlobal("navigator", {
    serviceWorker: {
      ready: Promise.resolve(registration),
      getRegistration: async () => registration,
      addEventListener: (_: string, fn: typeof message) => {
        message = fn;
      },
    },
  });
  class Notification {
    static get permission() {
      return permission;
    }
    static requestPermission = vi.fn(async () => permission);
  }
  vi.stubGlobal("Notification", Notification);
  vi.stubGlobal("window", { PushManager: class {}, Notification });
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  h.api.getNotificationPreferences.mockReset().mockResolvedValue(saved);
  h.api.updateNotificationPreferences.mockReset().mockResolvedValue({});
  h.api.subscribePush.mockReset().mockResolvedValue(undefined);
  h.api.unsubscribePush.mockReset().mockResolvedValue(undefined);
  pushManager.subscribe.mockImplementation(async () => (current = made("fresh")));
  n.resetNotificationState();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const signIn = async () => {
  n.loadNotificationState();
  await settle();
};
const sent = (i = 0) => h.api.updateNotificationPreferences.mock.calls[i]?.[0];

// Preferences ------------------------------------------------------------------

test("signing in reads this account's, and keeps its device registered", async () => {
  await signIn();
  expect(state()).toMatchObject({ loaded: true, supported: true, deviceState: "ok", deviceCount: 1 });
  expect(state().preferences).toMatchObject({ daily_reminder_time: "07:15", smart_nudges_enabled: true });
  expect(h.api.subscribePush).toHaveBeenCalledExactlyOnceWith({ endpoint: "old" }, expect.any(String));
});

test("changes show at once and are one request", async () => {
  await signIn();
  n.setNotificationPreference({ smart_nudges_enabled: false });
  n.setNotificationPreference({ weekly_recap_enabled: false });
  expect(state().preferences).toMatchObject({ smart_nudges_enabled: false, weekly_recap_enabled: false });
  await vi.advanceTimersByTimeAsync(499);
  expect(h.api.updateNotificationPreferences).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(h.api.updateNotificationPreferences).toHaveBeenCalledOnce();
  expect(sent()).toMatchObject({ smart_nudges_enabled: false, weekly_recap_enabled: false, daily_reminder_time: "07:15", language: "en" });
  expect(state().savedCount).toBe(1);
});

test("one that fails goes back, but not what was changed since", async () => {
  await signIn();
  const first = deferred();
  h.api.updateNotificationPreferences.mockReturnValueOnce(first.promise);
  n.setNotificationPreference({ smart_nudges_enabled: false, weekly_recap_enabled: false });
  await vi.advanceTimersByTimeAsync(500);
  n.setNotificationPreference({ quiet_hours_start: "20:00", weekly_recap_enabled: false });
  first.reject(new Error("500"));
  await settle();
  // It used to throw all of it away.
  expect(state().preferences).toMatchObject({ smart_nudges_enabled: true, weekly_recap_enabled: false, quiet_hours_start: "20:00" });
  expect(h.toasts).toEqual(["reminders.saveFailedToast"]);
  await vi.advanceTimersByTimeAsync(500);
  expect(sent(1)).toMatchObject({ smart_nudges_enabled: true, weekly_recap_enabled: false, quiet_hours_start: "20:00" });
});

test("two saves never overtake each other", async () => {
  await signIn();
  const first = deferred();
  h.api.updateNotificationPreferences.mockReturnValueOnce(first.promise);
  n.setNotificationPreference({ quiet_hours_start: "20:00" });
  await vi.advanceTimersByTimeAsync(500);
  n.setNotificationPreference({ quiet_hours_start: "21:00" });
  await vi.advanceTimersByTimeAsync(500);
  expect(h.api.updateNotificationPreferences).toHaveBeenCalledOnce();
  expect(state().preferences.quiet_hours_start).toBe("21:00");
  first.resolve({});
  await settle();
  expect(sent(1)).toMatchObject({ quiet_hours_start: "21:00" });
});

test("settings that never loaded are read before anything is saved over them", async () => {
  h.api.getNotificationPreferences.mockRejectedValueOnce(new Error("offline"));
  await signIn();
  expect(state().loaded).toBe(false);
  n.setNotificationPreference({ smart_nudges_enabled: false });
  await vi.advanceTimersByTimeAsync(500);
  // It used to send the defaults: push off, the reminder at seven.
  expect(sent()).toMatchObject({ push_enabled: true, daily_reminder_time: "07:15", smart_nudges_enabled: false });

  n.resetNotificationState();
  h.api.updateNotificationPreferences.mockClear();
  h.api.getNotificationPreferences.mockRejectedValue(new Error("offline"));
  n.setNotificationPreference({ smart_nudges_enabled: false });
  await vi.advanceTimersByTimeAsync(500);
  expect(h.api.updateNotificationPreferences).not.toHaveBeenCalled();
  expect(state().preferences.smart_nudges_enabled).toBe(true);
  expect(h.toasts).toContain("reminders.saveFailedToast");
});

test("what one account asked for never reaches the next", async () => {
  const slow = deferred();
  h.api.getNotificationPreferences.mockReturnValueOnce(slow.promise);
  n.loadNotificationState();
  n.resetNotificationState();
  slow.resolve(saved);
  await settle();
  expect(state()).toMatchObject({ loaded: false, deviceCount: null });
  expect(state().preferences.daily_reminder_time).toBe("19:00");

  await signIn();
  const save = deferred();
  h.api.updateNotificationPreferences.mockReturnValueOnce(save.promise);
  n.setNotificationPreference({ quiet_hours_start: "20:00" });
  await vi.advanceTimersByTimeAsync(500);
  n.resetNotificationState();
  save.reject(new Error("401"));
  await settle();
  expect(h.toasts).toEqual([]);
  expect(state().preferences.quiet_hours_start).toBe("22:00");

  await signIn();
  h.api.updateNotificationPreferences.mockClear();
  n.setNotificationPreference({ quiet_hours_start: "20:00" });
  n.resetNotificationState();
  await vi.advanceTimersByTimeAsync(1000);
  expect(h.api.updateNotificationPreferences).not.toHaveBeenCalled();
});

test("a new language is saved, where there is something to save", async () => {
  n.initNotifications();
  h.lang = "ro";
  h.onLang();
  await vi.advanceTimersByTimeAsync(500);
  expect(h.api.updateNotificationPreferences).not.toHaveBeenCalled();
  await signIn();
  h.signedIn = false;
  h.onLang();
  await vi.advanceTimersByTimeAsync(500);
  expect(h.api.updateNotificationPreferences).not.toHaveBeenCalled();
  h.signedIn = true;
  h.onLang();
  await vi.advanceTimersByTimeAsync(500);
  expect(sent()).toMatchObject({ language: "ro", daily_reminder_time: "07:15" });
});

// This browser -------------------------------------------------------------------

test("turning push on: asked, subscribed, saved at once", async () => {
  h.api.getNotificationPreferences.mockResolvedValue({ ...saved, push_enabled: false, device_count: 0 });
  current = null;
  await signIn();
  expect(h.api.subscribePush).not.toHaveBeenCalled();
  expect(await n.setPushEnabled(true)).toBe(true);
  await settle();
  expect(h.api.subscribePush).toHaveBeenCalledWith({ endpoint: "fresh" }, expect.any(String));
  expect(sent()).toMatchObject({ push_enabled: true });
  expect(state()).toMatchObject({ deviceCount: 1, pushBusy: false, preferences: { push_enabled: true } });
});

test("refused: nothing is saved, and it stays off", async () => {
  h.api.getNotificationPreferences.mockResolvedValue({ ...saved, push_enabled: false });
  await signIn();
  permission = "denied";
  expect(await n.setPushEnabled(true)).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(h.toasts).toEqual(["reminders.permissionDenied"]);
  expect(h.api.updateNotificationPreferences).not.toHaveBeenCalled();
  expect(state()).toMatchObject({ pushBusy: false, preferences: { push_enabled: false } });
});

test("turning push off takes the subscription down", async () => {
  await signIn();
  const old = current;
  expect(await n.setPushEnabled(false)).toBe(false);
  await settle();
  expect(old?.unsubscribe).toHaveBeenCalled();
  expect(h.api.unsubscribePush).toHaveBeenCalledWith("old");
  expect(sent()).toMatchObject({ push_enabled: false });
  expect(state().deviceCount).toBe(0);
});

test("a second tap while the prompt is up does nothing", async () => {
  await signIn();
  const prompt = deferred();
  vi.mocked(Notification.requestPermission).mockReturnValueOnce(prompt.promise as Promise<NotificationPermission>);
  const first = n.setPushEnabled(true);
  expect(state().pushBusy).toBe(true);
  expect(await n.setPushEnabled(false)).toBe(true);
  prompt.resolve("granted");
  expect(await first).toBe(true);
  expect(state().pushBusy).toBe(false);
});

test("a subscription the browser lost is made again, without a word", async () => {
  current = null;
  h.api.getNotificationPreferences.mockResolvedValue({ ...saved, device_count: 0 });
  await signIn();
  await vi.advanceTimersByTimeAsync(3000);
  expect(state()).toMatchObject({ deviceState: "ok", deviceCount: 1 });
  expect(h.toasts).toEqual([]);
});

test("one made with another key is replaced", async () => {
  const stale = made("stale", new Uint8Array([9, 9, 9]).buffer);
  current = stale;
  await signIn();
  expect(stale.unsubscribe).toHaveBeenCalled();
  expect(h.api.subscribePush).toHaveBeenCalledExactlyOnceWith({ endpoint: "fresh" }, expect.any(String));
});

test.each([
  ["default", "needs-action", "reminders.deadPushToast"],
  ["denied", "blocked", "reminders.deadPushBlockedToast"],
])("nothing reaches the account (%s): said once a day", async (answer, condition, toast) => {
  permission = answer;
  h.api.getNotificationPreferences.mockResolvedValue({ ...saved, device_count: 0 });
  await signIn();
  expect(state().deviceState).toBe(condition);
  await vi.advanceTimersByTimeAsync(2500);
  expect(h.toasts).toEqual([toast]);
  await signIn();
  await vi.advanceTimersByTimeAsync(2500);
  expect(h.toasts).toHaveLength(1);
});

test("not said while another device gets them, or when it is not known", async () => {
  permission = "default";
  await signIn();
  h.api.getNotificationPreferences.mockResolvedValue({ ...saved, device_count: null });
  await signIn();
  await vi.advanceTimersByTimeAsync(2500);
  expect(h.toasts).toEqual([]);
});

test("not said to someone who signed in since", async () => {
  permission = "default";
  h.api.getNotificationPreferences.mockResolvedValueOnce({ ...saved, device_count: 0 });
  await signIn();
  await signIn();
  await vi.advanceTimersByTimeAsync(2500);
  expect(h.toasts).toEqual([]);
});

test("signing out: its reminders stop coming here, and never hold it up", async () => {
  await signIn();
  await n.releaseDevice();
  expect(h.api.unsubscribePush).toHaveBeenCalledExactlyOnceWith("old");
  expect(current?.unsubscribe).not.toHaveBeenCalled();

  h.api.unsubscribePush.mockReturnValueOnce(new Promise(() => {}));
  let left = false;
  void n.releaseDevice().then(() => {
    left = true;
  });
  await vi.advanceTimersByTimeAsync(2000);
  expect(left).toBe(true);
  h.api.unsubscribePush.mockRejectedValueOnce(new Error("offline"));
  await n.releaseDevice();
});

test("the same device id every time", async () => {
  await signIn();
  await signIn();
  const [[, a], [, b]] = h.api.subscribePush.mock.calls as unknown as [[object, string], [object, string]];
  expect(a).toBe(b);
  expect(store.get("ironlog:device-id")).toBe(a);
});

test("an address the browser changed is registered, and the old one dropped", async () => {
  n.initNotifications();
  message({ data: { type: "ironlog:push-subscription-changed", subscription: { endpoint: "new" }, oldEndpoint: "old" } });
  expect(h.api.subscribePush).toHaveBeenCalledWith({ endpoint: "new" }, expect.any(String));
  expect(h.api.unsubscribePush).toHaveBeenCalledWith("old");
  h.signedIn = false;
  h.api.subscribePush.mockClear();
  message({ data: { type: "ironlog:push-subscription-changed", subscription: { endpoint: "new" } } });
  expect(h.api.subscribePush).not.toHaveBeenCalled();
});

// The onboarding's reminder ------------------------------------------------------

test("the onboarding's reminder is turned on over the account's own settings", async () => {
  h.api.getNotificationPreferences.mockRejectedValueOnce(new Error("offline"));
  await signIn();
  expect(await n.turnOnDailyReminder("08:30")).toBe("on");
  expect(sent()).toMatchObject({ push_enabled: true, reminder_mode: "fixed", daily_reminder_time: "08:30", quiet_hours_start: "23:00" });
  expect(state().preferences.daily_reminder_time).toBe("08:30");
});

test("what it says otherwise", async () => {
  await signIn();
  expect(await n.turnOnDailyReminder("8:30")).toBe("failed");
  permission = "default";
  expect(await n.turnOnDailyReminder("08:30")).toBe("failed");
  permission = "denied";
  expect(await n.turnOnDailyReminder("08:30")).toBe("denied");
  expect(n.canOfferReminders()).toBe(false);
});

test("one that could not be saved leaves no subscription behind, unless it was there before", async () => {
  await signIn();
  h.api.updateNotificationPreferences.mockRejectedValue(new Error("500"));
  expect(await n.turnOnDailyReminder("08:30")).toBe("failed");
  expect(current?.endpoint).toBe("old");
  current = null;
  expect(await n.turnOnDailyReminder("08:30")).toBe("failed");
  expect(current).toBeNull();
});
