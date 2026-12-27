// Fasting's maths and Damage Control's trigger and flow.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { fastingView, formatDuration, isTicking, MS_PER_HOUR, parseFastingState } from "../../src/coach/fastingModel";
import { moveItMinutes, triggerReason } from "../../src/coach/damageModel";

vi.mock("../../src/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("../../src/lib/haptics", () => ({ vibrate: vi.fn() }));
vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => k, translate: (k: string) => k, getLocale: () => "en-US" }));
const { api } = vi.hoisted(() => ({ api: { getDamageControlPlan: vi.fn(), trimTomorrow: vi.fn() } }));
vi.mock("../../src/api/api", () => ({ api }));
vi.mock("../../src/coach/mountTools", () => ({ mountTools: () => ({ openFasting: () => {} }) }));

describe("fasting", () => {
  test("durations", () => {
    expect(formatDuration(0)).toBe("00:00:00");
    expect(formatDuration(-5)).toBe("00:00:00");
    expect(formatDuration(65_999)).toBe("00:01:05");
    expect(formatDuration(25 * MS_PER_HOUR)).toBe("25:00:00");
  });

  test("stored state is trusted only when it makes sense", () => {
    const now = 1_000_000;
    expect(parseFastingState(null, now)).toEqual({ phase: "eating", startedAt: null, goalHours: 16 });
    expect(parseFastingState("{bad", now)).toEqual({ phase: "eating", startedAt: null, goalHours: 16 });
    expect(parseFastingState(JSON.stringify({ phase: "fasting", startedAt: now + 1, goalHours: 17 }), now)).toEqual({ phase: "fasting", startedAt: null, goalHours: 16 });
    expect(parseFastingState(JSON.stringify({ phase: "x", startedAt: now - 5, goalHours: 20 }), now)).toEqual({ phase: "eating", startedAt: now - 5, goalHours: 20 });
    expect(parseFastingState(JSON.stringify({ phase: "fasting", startedAt: "12", goalHours: 18 }), now)).toEqual({ phase: "fasting", startedAt: null, goalHours: 18 });
  });

  test("only the live phase has a time; the goal and the window", () => {
    const t0 = 1000;
    const v = fastingView({ phase: "fasting", startedAt: t0, goalHours: 16 }, t0 + 8 * MS_PER_HOUR);
    expect(v).toMatchObject({ fastingMs: 8 * MS_PER_HOUR, eatingMs: 0, fastingPct: 0.5, goalReached: false, idle: false, windowHours: 8 });
    expect(fastingView({ phase: "fasting", startedAt: t0, goalHours: 16 }, t0 + 16 * MS_PER_HOUR)).toMatchObject({ goalReached: true, fastingPct: 1 });
    expect(fastingView({ phase: "eating", startedAt: null, goalHours: 20 }, 1)).toMatchObject({ idle: true, fastingMs: 0, eatingMs: 0, windowHours: 4, windowClosed: false });
    expect(fastingView({ phase: "eating", startedAt: t0, goalHours: 20 }, t0 + 4 * MS_PER_HOUR)).toMatchObject({ windowClosed: true, eatingPct: 1 });
    expect(fastingView({ phase: "fasting", startedAt: 10, goalHours: 16 }, 5).fastingMs).toBe(0);
  });

  test("it ticks only while a fast runs", () => {
    expect(isTicking({ phase: "fasting", startedAt: 1, goalHours: 16 })).toBe(true);
    expect(isTicking({ phase: "fasting", startedAt: null, goalHours: 16 })).toBe(false);
    expect(isTicking({ phase: "eating", startedAt: 1, goalHours: 16 })).toBe(false);
  });

  test("start, goal and stop are stored; stop is idle, not a new session", async () => {
    vi.resetModules();
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: () => {} });
    const { setAccount } = await import("../../src/data/accountStorage");
    setAccount("alice");
    const m = await import("../../src/coach/fastingModel");
    m.startFast(123);
    m.setGoal(18);
    expect(JSON.parse(store.get(`${m.STORAGE_KEY}:alice`) as string)).toEqual({ phase: "fasting", startedAt: 123, goalHours: 18 });
    m.stopFast();
    expect(m.getFasting()).toEqual({ phase: "eating", startedAt: null, goalHours: 18 });
    // Another account starts clean; coming back finds its own.
    m.startFast(456);
    setAccount("bob");
    expect(m.getFasting()).toEqual({ phase: "eating", startedAt: null, goalHours: 16 });
    setAccount(null);
    m.startFast(1);
    expect([...store.keys()]).toEqual([`${m.STORAGE_KEY}:alice`]);
    setAccount("alice");
    expect(m.getFasting()).toEqual({ phase: "fasting", startedAt: 456, goalHours: 18 });
    vi.unstubAllGlobals();
  });
});

describe("Damage Control's trigger", () => {
  test("one meal of 60% of the day, or a day of 140%, at most once a day", () => {
    expect(triggerReason(1320, 1320, 2200, false)).toBe("single_meal");
    expect(triggerReason(1319, 1319, 2200, false)).toBeNull();
    expect(triggerReason(600, 3080, 2200, false)).toBe("daily_overage");
    expect(triggerReason(600, 3080, 2200, true)).toBeNull();
    expect(triggerReason(1400, 3080, 2200, true)).toBe("single_meal");
    expect(triggerReason(5000, 5000, 0, false)).toBeNull();
  });

  test("Move it: the plan's walk, else the overage at a brisk walk, 5 to 60 minutes", () => {
    expect(moveItMinutes({ walk_minutes: 25 } as never, 9999)).toBe(25);
    expect(moveItMinutes(null, 265)).toBe(50);
    expect(moveItMinutes(null, 10)).toBe(5);
    expect(moveItMinutes(null, -300)).toBe(5);
    expect(moveItMinutes(null, 5000)).toBe(60);
  });
});

describe("Damage Control's flow", () => {
  type M = typeof import("../../src/coach/damageModel");
  let m: M;
  beforeEach(async () => {
    vi.resetModules();
    api.getDamageControlPlan.mockReset();
    api.trimTomorrow.mockReset();
    m = await import("../../src/coach/damageModel");
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  test("shows at once with the estimate; the plan lands after the log is saved", async () => {
    let saved: (v?: unknown) => void = () => {};
    api.getDamageControlPlan.mockResolvedValue({ calories_over: 300 });
    m.maybeTriggerDamageControl({ mealCalories: 1400, todayTotalCalories: 2500, targetCalories: 2200, whenPersisted: new Promise((r) => (saved = r)) });
    expect(m.getDamage()).toMatchObject({ visible: true, status: "loading", estimatedOverage: 300 });
    await flush();
    expect(api.getDamageControlPlan).not.toHaveBeenCalled();
    saved();
    await flush();
    await flush();
    expect(m.getDamage()).toMatchObject({ status: "plan", plan: { calories_over: 300 } });
  });

  test("the estimate falls back to the meal when the day is exactly on target", () => {
    api.getDamageControlPlan.mockReturnValue(new Promise(() => {}));
    m.maybeTriggerDamageControl({ mealCalories: 1400, todayTotalCalories: 2200, targetCalories: 2200 });
    expect(m.getDamage().estimatedOverage).toBe(1400);
  });

  test("a failed plan is the fallback; an older showing's plan lands nowhere", async () => {
    let first: (v: unknown) => void = () => {};
    api.getDamageControlPlan.mockReturnValueOnce(new Promise((r) => (first = r))).mockRejectedValueOnce(new Error("down"));
    m.maybeTriggerDamageControl({ mealCalories: 1400, todayTotalCalories: 1400, targetCalories: 2200 });
    await flush();
    m.maybeTriggerDamageControl({ mealCalories: 1500, todayTotalCalories: 2900, targetCalories: 2200 });
    await flush();
    await flush();
    expect(m.getDamage().status).toBe("fallback");
    first({ calories_over: 1 });
    await flush();
    expect(m.getDamage()).toMatchObject({ status: "fallback", plan: null });
  });

  test("the daily trigger fires once a day; sign-out forgets it and the card", async () => {
    api.getDamageControlPlan.mockResolvedValue({});
    m.maybeTriggerDamageControl({ mealCalories: 600, todayTotalCalories: 3100, targetCalories: 2200 });
    const shown = m.getDamage().shown;
    m.hideDamageControl();
    m.maybeTriggerDamageControl({ mealCalories: 100, todayTotalCalories: 3200, targetCalories: 2200 });
    expect(m.getDamage()).toMatchObject({ visible: false, shown });
    m.resetDamageControl();
    m.maybeTriggerDamageControl({ mealCalories: 100, todayTotalCalories: 3200, targetCalories: 2200 });
    expect(m.getDamage().visible).toBe(true);
    m.resetDamageControl();
    expect(m.getDamage().visible).toBe(false);
  });

  test("Trim tomorrow: once at a time, folds the result in and hides; a failure keeps the card", async () => {
    const onTrim = vi.fn();
    m.setDamageControlHooks({ onTrim });
    api.getDamageControlPlan.mockResolvedValue({});
    m.maybeTriggerDamageControl({ mealCalories: 1400, todayTotalCalories: 1400, targetCalories: 2200 });
    api.trimTomorrow.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce({ temp_calorie_override: 2000, temp_override_date: "d" });
    await m.trimTomorrow();
    expect(m.getDamage()).toMatchObject({ visible: true, trimming: false });
    const second = m.trimTomorrow();
    await m.trimTomorrow();
    await second;
    expect(api.trimTomorrow).toHaveBeenCalledTimes(2);
    expect(onTrim).toHaveBeenCalledWith({ temp_calorie_override: 2000, temp_override_date: "d" });
    expect(m.getDamage().visible).toBe(false);
  });

  test("Move it hides the card and hands the walk to app.js", () => {
    const openWorkout = vi.fn();
    m.setDamageControlHooks({ openWorkout });
    api.getDamageControlPlan.mockReturnValue(new Promise(() => {}));
    m.maybeTriggerDamageControl({ mealCalories: 1400, todayTotalCalories: 2465, targetCalories: 2200 });
    m.moveIt();
    expect(openWorkout).toHaveBeenCalledWith({ activity: "damageControl.moveItActivity", durationMinutes: 50 });
    expect(m.getDamage().visible).toBe(false);
  });
});
