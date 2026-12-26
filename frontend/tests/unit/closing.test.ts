import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
vi.stubGlobal("localStorage", localStorage); // some modules read it as they load

const { tomorrowsTarget, wentWell } = await import("../../src/dashboard/closing");
const { openedBefore, wasAway } = await import("../../src/dashboard/comeback");
const { setAccount } = await import("../../src/data/accountStorage");
const { addDays, daysBetween } = await import("../../src/lib/dates");

const targets = { daily_calories: 2000, daily_protein: 100, daily_fiber: 30 };
const day = (calories: number, more: Partial<Parameters<typeof wentWell>[0]> = {}, protein = 0, fiber = 0) =>
  wentWell({ totals: { calories, protein, carbs: 0, fats: 0, fiber }, calories: 2000, targets, water: { total_ml: 0, target_ml: 2000 }, streak: 0, trained: false, ...more });

describe("what went well today", () => {
  it("the best three, the target first", () => {
    expect(day(1950, { streak: 6, trained: true, water: { total_ml: 2000, target_ml: 2000 } }, 120, 35)).toEqual(["target", "streak", "protein"]);
    expect(day(1950, { water: { total_ml: 2500, target_ml: 2000 } }, 20, 35)).toEqual(["target", "water", "fiber"]);
  });
  it("having written it down is one, and says nothing of how much it was", () => {
    expect(day(500)).toEqual(["logged"]);
    expect(day(4000)).toEqual(["logged"]);
  });
  it("eating far under the target is not", () => {
    for (const calories of [1, 600, 1200, 1700]) expect(day(calories)).not.toContain("target");
  });
  it("a streak, only on a day that belongs to it, and from three days on", () => {
    expect(day(900, { streak: 12 })).toEqual(["logged"]);
    expect(day(2000, { streak: 2 })).toEqual(["target", "logged"]);
    // Today's target was trimmed: either will do.
    expect(day(1500, { streak: 12, calories: 1500 })).toEqual(["target", "streak", "logged"]);
    expect(day(2000, { streak: 12, calories: 1500 })).toEqual(["streak", "logged"]);
  });
  it("nothing logged is a quiet day; what else was done still counts", () => {
    expect(day(0)).toEqual([]);
    expect(day(0, { trained: true, water: { total_ml: 2100, target_ml: 2000 } })).toEqual(["trained", "water"]);
  });
  it("a goal that is not set was not reached", () => {
    expect(day(0, { water: { total_ml: 0, target_ml: 0 }, targets: { daily_calories: 2000, daily_protein: 0, daily_fiber: 0 } })).toEqual([]);
  });
});

describe("tomorrow's target", () => {
  const usual = { daily_calories: 2200, daily_protein: 149.6, temp_calorie_override: null, temp_override_date: null };
  it("is the daily one", () => expect(tomorrowsTarget(usual, "2026-12-24")).toEqual({ calories: 2200, protein: 150 }));
  it("or the trimmed one, on the day it is for", () => {
    const trimmed = { ...usual, temp_calorie_override: 1949.7, temp_override_date: "2027-01-01" };
    expect(tomorrowsTarget(trimmed, "2026-12-31").calories).toBe(1950);
    expect(tomorrowsTarget(trimmed, "2027-01-01").calories).toBe(2200);
  });
});

describe("back after a few days", () => {
  const today = "2026-12-24";
  const last = { food: null, opened: null, joined: null };
  it("three days since the last food", () => {
    expect(wasAway({ ...last, food: "2026-12-21" }, today)).toBe(true);
    expect(wasAway({ ...last, food: "2026-12-22" }, today)).toBe(false);
    expect(wasAway({ ...last, food: today }, today)).toBe(false);
  });
  it("not someone who has been looking in", () => expect(wasAway({ ...last, food: "2026-12-01", opened: "2026-12-23" }, today)).toBe(false));
  it("longer than anything is kept for: by when the account was made", () => {
    expect(wasAway({ ...last, joined: "2026-03-01" }, today)).toBe(true);
    expect(wasAway({ ...last, joined: "2026-12-23" }, today)).toBe(false);
    // Food is what counts, once there is some.
    expect(wasAway({ ...last, food: "2026-12-23", joined: "2026-03-01" }, today)).toBe(false);
  });
  it("nothing known, nothing said", () => expect(wasAway(last, today)).toBe(false));
});

describe("the last day it was open", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", localStorage);
    store.clear();
    setAccount(null);
    setAccount("a");
  });
  it("is the same all day long, and moves on with the next", () => {
    expect(openedBefore("2026-12-20")).toBeNull();
    expect(openedBefore("2026-12-20")).toBeNull();
    expect(openedBefore("2026-12-24")).toBe("2026-12-20");
    expect(openedBefore("2026-12-24")).toBe("2026-12-20");
    expect(openedBefore("2026-12-25")).toBe("2026-12-24");
  });
  it("is each account's own", () => {
    openedBefore("2026-12-23");
    setAccount("b");
    expect(openedBefore("2026-12-24")).toBeNull();
    setAccount("a");
    expect(openedBefore("2026-12-24")).toBe("2026-12-23");
  });
});

it("days are counted by the calendar, also when the clocks change", () => {
  expect(addDays("2026-10-24", 2)).toBe("2026-10-26");
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
});
