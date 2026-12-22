// The analytics store (UPGRADE_PLAN.md 3.4f): the newest request wins, a
// sign-out drops everything in flight, and the two writes settle the pills
// and the button the way the screen expects.
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { components } from "../../src/api/schema";

const api = { getAnalyticsInsights: vi.fn(), updateTargets: vi.fn(), applyAdaptiveGoal: vi.fn() };
const showToast = vi.fn();
vi.mock("../../src/api/api", () => ({ api }));
vi.mock("../../src/components/toast", () => ({ showToast: (...a: unknown[]) => showToast(...a) }));
vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => k, translate: (k: string) => k }));

type Store = typeof import("../../src/progress/analytics");
let store: Store;

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const insights = (calories: number, locked: "protein" | null = null) =>
  ({
    forecast: { data_sufficient: false, method: "insufficient", anomaly_window_days: 14 },
    adaptive_goal: { reason: "on_track", suggested_daily_calories: calories, suggested_protein: 1, suggested_carbs: 1, suggested_fats: 1, locked_macro: locked },
    avg_daily_calories_burned: 0,
  }) as const;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  vi.resetModules();
  for (const fn of Object.values(api)) fn.mockReset();
  showToast.mockReset();
  store = await import("../../src/progress/analytics");
});

describe("fetching", () => {
  test("the newest request wins, whichever answers last", async () => {
    const older = deferred();
    const newer = deferred();
    api.getAnalyticsInsights.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const a = store.renderAnalyticsInsights();
    const b = store.renderAnalyticsInsights();
    newer.resolve(insights(2000));
    await b;
    older.resolve(insights(9999));
    await a;
    expect(store.getAnalytics().insights?.adaptive_goal?.suggested_daily_calories).toBe(2000);
  });

  test("a failure falls back to nothing, quietly", async () => {
    api.getAnalyticsInsights.mockResolvedValueOnce(insights(2000)).mockRejectedValueOnce(new Error("down"));
    await store.renderAnalyticsInsights();
    await store.renderAnalyticsInsights();
    expect(store.getAnalytics().insights).toBeNull();
    expect(showToast).not.toHaveBeenCalled();
  });

  test("a sign-out drops a request still in flight", async () => {
    const pending = deferred();
    api.getAnalyticsInsights.mockReturnValueOnce(pending.promise);
    const done = store.renderAnalyticsInsights();
    store.resetAnalytics();
    pending.resolve(insights(2000));
    await done;
    expect(store.getAnalytics().insights).toBeNull();
  });
});

describe("locking a macro", () => {
  const payload = { daily_calories: 2200, goal_type: "maintain" } as components["schemas"]["TargetsUpdate"];

  test("without targets nothing is sent and the pills do not move", async () => {
    await store.saveLockedMacro("carbs");
    expect(api.updateTargets).not.toHaveBeenCalled();
    expect(store.getAnalytics().lockChoice).toBeUndefined();
  });

  test("the choice shows at once, is saved with the rest of the targets, then follows the server", async () => {
    const onTargetsUpdated = vi.fn();
    store.setContext({ getTargetsPayload: () => payload, onTargetsUpdated });
    const save = deferred();
    api.updateTargets.mockReturnValueOnce(save.promise);
    api.getAnalyticsInsights.mockResolvedValueOnce(insights(2000, "protein"));
    const done = store.saveLockedMacro("protein");
    expect(store.getAnalytics()).toMatchObject({ lockChoice: "protein", lockPending: true });
    expect(api.updateTargets).toHaveBeenCalledWith({ ...payload, locked_macro: "protein" });
    save.resolve({ id: "t" });
    await done;
    expect(onTargetsUpdated).toHaveBeenCalledWith({ id: "t" });
    expect(store.getAnalytics()).toMatchObject({ lockChoice: undefined, lockPending: false });
    expect(store.getAnalytics().insights?.adaptive_goal?.locked_macro).toBe("protein");
  });

  test("None is sent as null", async () => {
    store.setContext({ getTargetsPayload: () => payload });
    api.updateTargets.mockResolvedValueOnce({});
    api.getAnalyticsInsights.mockResolvedValueOnce(insights(2000));
    await store.saveLockedMacro("");
    expect(api.updateTargets).toHaveBeenCalledWith({ ...payload, locked_macro: null });
  });

  test("a failure says why and goes back to the server's lock", async () => {
    store.setContext({ getTargetsPayload: () => payload });
    api.updateTargets.mockRejectedValueOnce(new Error("boom"));
    await store.saveLockedMacro("fats");
    expect(showToast).toHaveBeenCalledWith("boom", "error");
    expect(store.getAnalytics()).toMatchObject({ lockChoice: undefined, lockPending: false });
    api.updateTargets.mockRejectedValueOnce(new Error(""));
    await store.saveLockedMacro("fats");
    expect(showToast).toHaveBeenLastCalledWith("toast.couldNotUpdateTargets", "error");
  });

  test("an older save landing last settles nothing", async () => {
    const onTargetsUpdated = vi.fn();
    store.setContext({ getTargetsPayload: () => payload, onTargetsUpdated });
    const first = deferred();
    api.updateTargets.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ id: "second" });
    api.getAnalyticsInsights.mockResolvedValue(insights(2000));
    const a = store.saveLockedMacro("carbs");
    const b = store.saveLockedMacro("fats");
    await b;
    first.reject(new Error("late"));
    await a;
    expect(onTargetsUpdated).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
    expect(store.getAnalytics().lockPending).toBe(false);
  });

  test("a save that lands after a sign-out reaches no one", async () => {
    const onTargetsUpdated = vi.fn();
    store.setContext({ getTargetsPayload: () => payload, onTargetsUpdated });
    const save = deferred();
    api.updateTargets.mockReturnValueOnce(save.promise);
    const done = store.saveLockedMacro("carbs");
    store.resetAnalytics();
    save.resolve({ id: "old account" });
    await done;
    expect(onTargetsUpdated).not.toHaveBeenCalled();
    expect(store.getAnalytics()).toMatchObject({ lockChoice: undefined, lockPending: false, insights: null });
  });
});

describe("applying the suggestion", () => {
  test("saves, says so, reloads; a second tap while it runs does nothing", async () => {
    const onTargetsUpdated = vi.fn();
    store.setContext({ onTargetsUpdated });
    const apply = deferred();
    api.applyAdaptiveGoal.mockReturnValueOnce(apply.promise);
    api.getAnalyticsInsights.mockResolvedValueOnce(insights(2100));
    const done = store.applyAdaptiveGoal();
    expect(store.getAnalytics().applying).toBe(true);
    await store.applyAdaptiveGoal();
    expect(api.applyAdaptiveGoal).toHaveBeenCalledTimes(1);
    apply.resolve({ id: "t" });
    await done;
    expect(onTargetsUpdated).toHaveBeenCalledWith({ id: "t" });
    expect(showToast).toHaveBeenCalledWith("analytics.applySuccess", "success");
    expect(store.getAnalytics().applying).toBe(false);
    expect(store.getAnalytics().insights?.adaptive_goal?.suggested_daily_calories).toBe(2100);
  });

  test("a failure says why", async () => {
    api.applyAdaptiveGoal.mockRejectedValueOnce(new Error(""));
    await store.applyAdaptiveGoal();
    expect(showToast).toHaveBeenCalledWith("analytics.applyError", "error");
    expect(store.getAnalytics().applying).toBe(false);
  });

  test("one that lands after a sign-out reaches no one", async () => {
    const onTargetsUpdated = vi.fn();
    store.setContext({ onTargetsUpdated });
    const apply = deferred();
    api.applyAdaptiveGoal.mockReturnValueOnce(apply.promise);
    const done = store.applyAdaptiveGoal();
    store.resetAnalytics();
    apply.resolve({ id: "old" });
    await done;
    await flush();
    expect(onTargetsUpdated).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(store.getAnalytics().applying).toBe(false);
  });
});
