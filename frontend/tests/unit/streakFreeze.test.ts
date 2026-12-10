// The streak freeze covers ONE missed day per 7-day cooldown, and the choice
// is remembered in localStorage so a re-render cannot spend it twice.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

const good = (date: string) => ({ date, calories: 2000, adherent: true });
const bad = (date: string) => ({ date, calories: 2900, adherent: false });

let computeStreakWithFreeze: typeof import("../../src/progress/streakFreeze").computeStreakWithFreeze;

beforeEach(async () => {
  vi.stubGlobal("localStorage", memoryStorage());
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  vi.resetModules();
  (await import("../../src/data/accountStorage")).setAccount("alice");
  ({ computeStreakWithFreeze } = await import("../../src/progress/streakFreeze"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("computeStreakWithFreeze", () => {
  test("counts back from yesterday when today has nothing logged yet", () => {
    const days = [good("11-12"), good("11-13"), good("11-14"), { date: "11-15", calories: 0, adherent: false }];
    expect(computeStreakWithFreeze(days)).toMatchObject({ streak: 3, freezeAppliedDate: null, freezeReady: true });
  });

  test("one gap inside a streak is bridged and the token is spent", () => {
    const days = [good("11-11"), good("11-12"), bad("11-13"), good("11-14"), good("11-15")];
    expect(computeStreakWithFreeze(days)).toEqual({ streak: 4, freezeAppliedDate: "11-13", freezeReady: false });
  });

  test("the same freeze is honoured again on a re-render without costing anything", () => {
    const days = [good("11-11"), good("11-12"), bad("11-13"), good("11-14"), good("11-15")];
    computeStreakWithFreeze(days);
    expect(computeStreakWithFreeze(days)).toMatchObject({ streak: 4, freezeAppliedDate: "11-13" });
  });

  test("a second gap in the window breaks the streak", () => {
    const days = [good("11-09"), bad("11-10"), good("11-11"), bad("11-12"), good("11-13"), good("11-14")];
    expect(computeStreakWithFreeze(days).streak).toBe(3); // 11-14, 11-13, bridge 11-12, 11-11
  });

  test("the token comes back after the 7-day cooldown, not before", () => {
    const first = [good("11-11"), bad("11-12"), good("11-13"), good("11-14")];
    computeStreakWithFreeze(first);
    vi.setSystemTime(new Date("2026-11-21T12:00:00Z")); // six days later
    const later = [good("11-17"), bad("11-18"), good("11-19"), good("11-20")];
    expect(computeStreakWithFreeze(later).streak).toBe(2);
    vi.setSystemTime(new Date("2026-11-22T12:00:01Z")); // just past seven days
    expect(computeStreakWithFreeze(later).streak).toBe(3);
  });

  test("a gap before any streak has started is not bridged", () => {
    expect(computeStreakWithFreeze([good("11-13"), bad("11-14"), { date: "11-15", calories: 0, adherent: false }]).streak).toBe(0);
  });

  test("blocked storage degrades to a fresh token instead of throwing", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    });
    expect(() => computeStreakWithFreeze([good("11-14"), bad("11-15")])).not.toThrow();
  });
});
