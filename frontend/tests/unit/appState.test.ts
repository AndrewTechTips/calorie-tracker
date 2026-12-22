// @vitest-environment jsdom
// The app's state and the day it belongs to (src/data/appState.ts,
// src/dashboard/adherence.ts), and what loads on demand (src/app/lazy.ts).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../src/api/api", () => ({ api: {} }));

import { once, relay } from "../../src/app/lazy";
import { biggest, simpleStreak, weekAdherence } from "../../src/dashboard/adherence";
import { setAccount, thisVisit } from "../../src/data/accountStorage";
import { calorieTarget, isDayLocked, resetState, setDayState, state, type Targets, todayDate, todaysLogs, turnPage } from "../../src/data/appState";
import type { FoodLog } from "../../src/log/foodLogs";
import { mergeNames } from "../../src/log/foodNames";

const at = (iso: string) => vi.setSystemTime(new Date(iso));
const targets = (over: object = {}) => ({ daily_calories: 2200, effective_daily_calories: 2200, ...over }) as Targets;

beforeEach(() => {
  vi.useFakeTimers();
  at("2026-12-22T10:00:00");
  resetState();
});
afterEach(() => vi.useRealTimers());

describe("the day", () => {
  test("is the server's, and the device's until it has said", () => {
    expect(todayDate()).toBe("2026-12-22");
    setDayState({ date: "2026-12-21", ended: false } as never); // a time zone behind
    expect(todayDate()).toBe("2026-12-21");
    state.logs = [{ id: "a", log_date: "2026-12-21" }, { id: "b", log_date: "2026-12-22" }] as FoodLog[];
    expect(todaysLogs().map((l) => l.id)).toEqual(["a"]);
  });

  test("ended, only that day itself is locked", () => {
    setDayState({ date: "2026-12-22", ended: true } as never);
    expect(isDayLocked()).toBe(true);
    expect(isDayLocked("2026-12-22")).toBe(true);
    expect(isDayLocked("2026-12-21")).toBe(false);
  });

  test("the page turns only once the device's own date has changed", () => {
    expect(turnPage()).toBe(false); // nothing known yet
    setDayState({ date: "2026-12-21", ended: true } as never); // behind, and that is right
    state.water = { total_ml: 750, target_ml: 2500, entries: [{ id: "w" }] as never };
    expect(turnPage()).toBe(false);
    expect(state.water.total_ml).toBe(750);

    at("2026-12-23T00:00:30");
    expect(turnPage()).toBe(true);
    expect(state.dayState).toMatchObject({ date: "2026-12-23", ended: false });
    expect(state.water).toEqual({ total_ml: 0, target_ml: 2500, entries: [] });
    expect(turnPage()).toBe(false);
  });

  test("a copy kept since yesterday turns too", () => {
    setDayState({ date: "2026-12-21", ended: true } as never, new Date("2026-12-21T21:00:00"));
    expect(turnPage()).toBe(true);
    expect(todayDate()).toBe("2026-12-22");
  });

  test.each([
    ["yesterday's trim is over", { effective_daily_calories: 2000, temp_calorie_override: 2000, temp_override_date: "2026-12-22" }, 2200],
    ["a trim for today begins", { temp_calorie_override: 2000, temp_override_date: "2026-12-23" }, 2000],
    ["no trim", {}, 2200],
  ])("turning the page, %s", (_, over, expected) => {
    setDayState({ date: "2026-12-22", ended: false } as never);
    state.targets = targets(over);
    at("2026-12-23T00:00:30");
    turnPage();
    expect(calorieTarget()).toBe(expected);
  });
});

test("signed out, nothing stays; and it is the same object", () => {
  const before = state;
  setDayState({ date: "2026-12-22", ended: true } as never);
  Object.assign(state, { targets: targets(), logs: [{}], savedMeals: [{}], customFoods: [{}], customFoodsLoaded: true });
  resetState();
  expect(state).toBe(before);
  expect(state).toEqual({
    targets: null,
    logs: [],
    water: { total_ml: 0, target_ml: 3000, entries: [] },
    savedMeals: [],
    customFoods: [],
    customFoodsLoaded: false,
    dayState: null,
    pet: { hearts: 4, mood: "happy", max_hearts: 4 },
  });
  expect(turnPage()).toBe(false);
});

test("a visit ends when its account leaves, even if it comes back", () => {
  setAccount("alice");
  const here = thisVisit();
  setAccount("alice");
  expect(here()).toBe(true);
  setAccount(null);
  expect(here()).toBe(false);
  setAccount("alice");
  expect(here()).toBe(false);
  expect(thisVisit()()).toBe(true);
});

describe("against the target", () => {
  const day = (log_date: string, ...calories: number[]) => calories.map((c) => ({ log_date, calories: c }));

  test("within a tenth of it either way counts, by the whole day", () => {
    const logs = [...day("2026-12-20", 1000, 800), ...day("2026-12-21", 2201), ...day("2026-12-22", 2200)];
    expect(weekAdherence(logs, 2000)).toEqual({ adherentDays: 2, loggedDays: 3 });
    expect(weekAdherence(logs, 0)).toEqual({ adherentDays: 0, loggedDays: 0 });
  });

  test("the streak: back from today, over a today not begun, to the first miss", () => {
    const logs = [...day("2026-12-18", 2000), ...day("2026-12-20", 2000), ...day("2026-12-21", 2000)];
    expect(simpleStreak(logs, 2000, "2026-12-22")).toBe(2);
    expect(simpleStreak([...logs, ...day("2026-12-22", 1900)], 2000, "2026-12-22")).toBe(3);
    expect(simpleStreak([...logs, ...day("2026-12-22", 500)], 2000, "2026-12-22")).toBe(0);
    expect(simpleStreak(logs, 0, "2026-12-22")).toBe(0);
    expect(simpleStreak([], 2000, "2026-12-22")).toBe(0);
  });

  test("the biggest entry is one with calories", () => {
    expect(biggest([])).toBeNull();
    expect(biggest([{ calories: 0 }])).toBeNull();
    expect(biggest([{ calories: 5 }, { calories: 9 }, { calories: 9, id: "later" }])).toEqual({ calories: 9 });
  });
});

test("names: each once whatever its case, the first spelling, up to the limit", () => {
  expect(mergeNames([[" Oats ", "", null], ["OATS", "Eggs", undefined], ["Rice"]], 2)).toEqual(["Oats", "Eggs"]);
});

describe("on demand", () => {
  test("loaded once, whoever asks; a failure is tried again", async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("module");
    const get = once(load);
    expect(get.started()).toBeNull();
    const [a, b] = [get(), get()];
    await expect(a).rejects.toThrow("offline");
    await expect(b).rejects.toThrow("offline");
    expect(load).toHaveBeenCalledTimes(1);
    expect(get.started()).toBeNull();
    await expect(Promise.all([get(), get()])).resolves.toEqual(["module", "module"]);
    expect(load).toHaveBeenCalledTimes(2);
    await expect(get.started()).resolves.toBe("module");
  });

  test("a module gets the latest as it arrives, false included, then each", () => {
    const got: boolean[] = [];
    const r = relay<boolean>();
    r.push(true);
    r.push(false);
    r.bind((v) => got.push(v));
    r.push(true);
    expect(got).toEqual([false, true]);
  });

  test("nothing of an account that left reaches one that loads later", () => {
    const got: string[] = [];
    const r = relay<string>();
    r.push("alice's");
    r.forget();
    r.bind((v) => got.push(v));
    r.push("bob's");
    expect(got).toEqual(["bob's"]);
  });
});
