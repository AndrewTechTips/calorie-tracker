// The week history is per account (UPGRADE_PLAN.md 3.4e), and the hero and
// rack draw their rows from pure helpers (weekView.ts).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { dayState, formatWeekRange, liveWeekCounts, snapshotDayState, snapshotWeekCounts, todayFraction } from "../../src/progress/weekView";

vi.mock("../../src/i18n/runtime", () => ({ getLanguage: () => "en" }));

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

type WH = typeof import("../../src/progress/weekHistory");
let wh: WH;
let store: ReturnType<typeof memoryStorage>;

const week = (endDate: string, adherent: boolean[]) => {
  const end = new Date(`${endDate}T00:00:00`);
  return adherent.map((a, i) => {
    const d = new Date(end);
    d.setDate(end.getDate() - (adherent.length - 1 - i));
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return { date, adherent: a, calories: a ? 2000 : 0 };
  });
};
const T = { daily_calories: 2000 };

beforeEach(async () => {
  store = memoryStorage();
  vi.stubGlobal("localStorage", store);
  vi.resetModules();
  wh = await import("../../src/progress/weekHistory");
});
afterEach(() => vi.unstubAllGlobals());

describe("weekHistory", () => {
  test("no owner: no history and nothing recorded", () => {
    expect(wh.getWeeks()).toEqual([]);
    expect(wh.maybeSnapshotWeek(week("2026-11-30", [true]), T)).toBe(false);
    expect(wh.maybeSnapshotWeek(week("2026-12-07", [true]), T)).toBe(false);
    expect(wh.getWeeks()).toEqual([]);
    expect(store.map.size).toBe(0);
  });

  test("the first week is seeded silently, the next one is recorded once", () => {
    wh.setWeekHistoryOwner("a");
    expect(wh.maybeSnapshotWeek(week("2026-11-26", [true, true]), T)).toBe(false);
    expect(JSON.parse(store.map.get("ironlog_week_history:a") as string).seededKey).toBe("2026-11-23");
    expect(wh.maybeSnapshotWeek(week("2026-11-27", [true]), T)).toBe(false);
    expect(wh.maybeSnapshotWeek(week("2026-11-30", [true, true, true, false, true, false, true]), T)).toBe(true);
    expect(wh.maybeSnapshotWeek(week("2026-12-01", [true]), T)).toBe(false);
    const [w] = wh.getWeeks();
    expect(w).toMatchObject({ key: "2026-11-30", startDate: "2026-11-24", endDate: "2026-11-30", onTrack: 5, dismissed: false, lang: "en" });
    expect(w?.headline.key).toBe("progress.weekHeadlineStrongest");
    expect(wh.getPendingCheckin()?.key).toBe("2026-11-30");
    for (const day of w?.days ?? []) expect(Object.keys(day).sort()).toEqual(["adherent", "date", "logged"]);
  });

  test("no target: nothing recorded", () => {
    wh.setWeekHistoryOwner("a");
    expect(wh.maybeSnapshotWeek(week("2026-11-26", [true]), { daily_calories: 0 })).toBe(false);
    expect(store.map.size).toBe(0);
  });

  test("each account has its own weeks", () => {
    wh.setWeekHistoryOwner("a");
    wh.maybeSnapshotWeek(week("2026-11-26", [true]), T);
    wh.maybeSnapshotWeek(week("2026-11-30", [true]), T);
    expect(wh.getWeeks()).toHaveLength(1);
    wh.setWeekHistoryOwner("b");
    expect(wh.getWeeks()).toEqual([]);
    expect(wh.getPendingCheckin()).toBeNull();
    wh.setWeekHistoryOwner("a");
    expect(wh.getWeeks()).toHaveLength(1);
  });

  test("the device-wide record is adopted once, then deleted", () => {
    const legacy = { v: 1, seededKey: "2026-11-16", weeks: [{ key: "2026-11-23", onTrack: 2, dismissed: true, days: [] }] };
    store.map.set("ironlog_week_history", JSON.stringify(legacy));
    wh.setWeekHistoryOwner("a");
    expect(wh.getWeeks().map((w) => w.key)).toEqual(["2026-11-23"]);
    expect(store.map.has("ironlog_week_history")).toBe(false);
    expect(store.map.has("ironlog_week_history:a")).toBe(true);
    wh.setWeekHistoryOwner("b");
    expect(wh.getWeeks()).toEqual([]);
  });

  test("an account's own record wins over the legacy one", () => {
    store.map.set("ironlog_week_history:a", JSON.stringify({ v: 1, seededKey: "2026-11-16", weeks: [] }));
    store.map.set("ironlog_week_history", JSON.stringify({ v: 1, seededKey: "2026-11-16", weeks: [{ key: "x", days: [] }] }));
    wh.setWeekHistoryOwner("a");
    expect(wh.getWeeks()).toEqual([]);
    expect(store.map.has("ironlog_week_history")).toBe(true);
  });

  test("corrupt or wrong-version storage reads as no history", () => {
    store.map.set("ironlog_week_history:a", "{not json");
    store.map.set("ironlog_week_history:b", JSON.stringify({ v: 2, weeks: [{ key: "x" }] }));
    wh.setWeekHistoryOwner("a");
    expect(wh.getWeeks()).toEqual([]);
    wh.setWeekHistoryOwner("b");
    expect(wh.getWeeks()).toEqual([]);
  });

  test("a new week moves an undismissed one to the rack; at most MAX_WEEKS kept", () => {
    wh.setWeekHistoryOwner("a");
    wh.maybeSnapshotWeek(week("2026-01-01", [true]), T);
    const start = new Date("2026-01-05T00:00:00");
    for (let i = 0; i < wh.MAX_WEEKS + 3; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + 7 * i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      expect(wh.maybeSnapshotWeek(week(iso, [true]), T)).toBe(true);
    }
    const weeks = wh.getWeeks();
    expect(weeks).toHaveLength(wh.MAX_WEEKS);
    expect(weeks.filter((w) => !w.dismissed)).toHaveLength(1);
    expect(weeks[0]?.dismissed).toBe(false);
    expect(weeks[weeks.length - 1]?.key).toBe("2026-01-26"); // the 3 oldest evicted
  });

  test("dismissing keeps the week on the rack", () => {
    wh.setWeekHistoryOwner("a");
    wh.maybeSnapshotWeek(week("2026-11-26", [true]), T);
    wh.maybeSnapshotWeek(week("2026-11-30", [true]), T);
    const before = JSON.stringify(wh.getWeeks());
    wh.dismissPendingCheckin();
    expect(wh.getPendingCheckin()).toBeNull();
    expect(wh.getWeeks()).toHaveLength(1);
    expect(JSON.stringify(wh.getWeeks())).not.toBe(before);
  });

  test("storage that throws reads as empty and never breaks a paint", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {},
    });
    wh.setWeekHistoryOwner("a");
    expect(() => wh.maybeSnapshotWeek(week("2026-11-30", [true]), T)).not.toThrow();
    expect(wh.getWeeks()).toEqual([]);
  });

  test("weekStartMonday", () => {
    expect(wh.weekStartMonday("2026-11-30")).toBe("2026-11-30");
    expect(wh.weekStartMonday("2026-12-06")).toBe("2026-11-30");
    expect(wh.weekStartMonday("2027-01-01")).toBe("2026-12-28");
  });

  test("headlines", () => {
    const act = { anyActivity: true };
    const none = { anyActivity: false };
    expect(wh.headlineFor(3, act, [])).toEqual({ key: "progress.weekHeadlineStrongest", vars: {} });
    expect(wh.headlineFor(3, act, [{ onTrack: 3 }])).toEqual({ key: "progress.weekHeadlineSameAsLast", vars: { count: 3 } });
    expect(wh.headlineFor(2, act, [{ onTrack: 5 }, { onTrack: 1 }])).toEqual({ key: "progress.weekHeadlineOnTrack", vars: { count: 2 } });
    expect(wh.headlineFor(2, act, [])).toEqual({ key: "progress.weekHeadlineOnTrack", vars: { count: 2 } });
    expect(wh.headlineFor(1, act, [])).toEqual({ key: "progress.weekHeadlineOnTrackOne", vars: { count: 1 } });
    expect(wh.headlineFor(1, act, [{ onTrack: 1 }])).toEqual({ key: "progress.weekHeadlineSameAsLast", vars: { count: 1 } });
    expect(wh.headlineFor(0, act, [{ onTrack: 0 }])).toEqual({ key: "progress.weekHeadlineQuiet", vars: {} });
    expect(wh.headlineFor(0, none, [])).toEqual({ key: "progress.weekHeadlineFresh", vars: {} });
  });

  test("nudges", () => {
    expect(wh.nudgeFor("Flying")).toBe("progress.weekNudgeStrong");
    expect(wh.nudgeFor("InGroove")).toBe("progress.weekNudgeStrong");
    expect(wh.nudgeFor("Rolling")).toBe("progress.weekNudgeBuilding");
    expect(wh.nudgeFor("FindingFeet")).toBe("progress.weekNudgeBuilding");
    expect(wh.nudgeFor("JustStarting")).toBe("progress.weekNudgeFresh");
  });
});

describe("weekView", () => {
  const d = (date: string, adherent: boolean, calories: number) => ({ date, adherent, calories });
  test("dayState", () => {
    expect(dayState(d("a", true, 2000), true, null)).toBe("today");
    expect(dayState(d("a", false, 0), true, "a")).toBe("today");
    expect(dayState(d("a", false, 0), false, "a")).toBe("grace");
    expect(dayState(d("a", true, 2000), false, "b")).toBe("on");
    expect(dayState(d("a", false, 2900), false, null)).toBe("off");
    expect(dayState(d("a", false, 0), false, null)).toBe("none");
  });
  test("todayFraction clamps to 0..1 and reads the last day", () => {
    expect(todayFraction([d("a", false, 5000), d("b", false, 1000)], 2000)).toBe(0.5);
    expect(todayFraction([d("b", false, 5000)], 2000)).toBe(1);
    expect(todayFraction([], 2000)).toBe(0);
  });
  test("liveWeekCounts skips today and the grace day", () => {
    const days = [d("1", true, 2000), d("2", false, 2900), d("3", false, 0), d("4", false, 0), d("5", false, 500)];
    expect(liveWeekCounts(days, "4", 2000)).toEqual({ on: 1, off: 1, none: 1, todayPct: 25 });
  });
  test("snapshot states and counts", () => {
    const s = [
      { date: "1", adherent: true, logged: true },
      { date: "2", adherent: false, logged: true },
      { date: "3", adherent: false, logged: false },
    ];
    expect(s.map(snapshotDayState)).toEqual(["on", "off", "none"]);
    expect(snapshotWeekCounts(s)).toEqual({ on: 1, off: 1, none: 1 });
  });
  test("formatWeekRange", () => {
    expect(formatWeekRange("2026-09-01", "2026-09-07", "en-US")).toBe("Sep 1 – 7");
    expect(formatWeekRange("2026-08-31", "2026-09-06", "en-US")).toBe("Aug 31 – Sep 6");
    expect(formatWeekRange("2026-12-28", "2027-01-03", "en-US")).toBe("Dec 28 – Jan 3");
  });
});
