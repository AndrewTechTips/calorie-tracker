// The session logger's arithmetic (src/train/sessionModel.ts).
import { describe, expect, it } from "vitest";
import {
  elapsedSeconds,
  formatElapsed,
  formatRestClock,
  isoDate,
  newestFirst,
  nextSetNumber,
  parseIsoDate,
  streakDays,
  todayIso,
  trainingSummary,
} from "../../src/train/sessionModel";

const set = (id: string, exercise_name: string, weight_kg: number, reps: number, logged_at = "2026-12-01T10:00:00Z", category: string | null = "Chest") => ({
  id,
  exercise_name,
  category,
  set_number: 1,
  weight_kg,
  reps,
  logged_at,
});

const session = (sets: ReturnType<typeof set>[], extra: object = {}) => ({
  id: "s",
  session_date: "2026-12-01",
  started_at: "2026-12-01T10:00:00Z",
  sets,
  ...extra,
});

describe("session logger model", () => {
  it("clocks read m:ss, and h:mm:ss from an hour", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(65)).toBe("1:05");
    expect(formatElapsed(3725)).toBe("1:02:05");
    expect(formatRestClock(90)).toBe("1:30");
    expect(formatRestClock(9)).toBe("0:09");
  });

  it("a running session counts to now, a finished one stops at its end", () => {
    const now = new Date("2026-12-01T10:05:30Z");
    expect(elapsedSeconds({ started_at: "2026-12-01T10:00:00Z" }, now)).toBe(330);
    expect(elapsedSeconds({ started_at: "2026-12-01T10:00:00Z", ended_at: "2026-12-01T10:45:00Z" }, now)).toBe(2700);
    // A clock skewed behind the start never shows a negative time.
    expect(elapsedSeconds({ started_at: "2026-12-01T10:00:00Z" }, new Date("2026-12-01T09:59:00Z"))).toBe(0);
  });
});

describe("the Train tab's arithmetic", () => {
  const dated = (session_date: string, extra: object = {}) => ({ session_date, ...extra });
  const now = new Date(2026, 11, 3, 15, 0); // Thursday 3 December 2026, local

  it("dates are local-clock YYYY-MM-DD, both ways", () => {
    expect(isoDate(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(todayIso(now)).toBe("2026-12-03");
    expect(parseIsoDate("2026-02-28").getDate()).toBe(28);
    expect(parseIsoDate("2026-02-28").getMonth()).toBe(1);
  });

  it("the next set number counts this exercise only, case-insensitively", () => {
    const s = session([set("a", "Bench Press", 60, 8), set("b", "squat", 100, 5), set("c", " bench press", 60, 8)]);
    expect(nextSetNumber(s, "BENCH PRESS")).toBe(3);
    expect(nextSetNumber(s, "Deadlift")).toBe(1);
    expect(nextSetNumber(null, "Squat")).toBe(1);
  });

  it("the streak ends today, or yesterday while today is not trained yet", () => {
    expect(streakDays([dated("2026-12-03"), dated("2026-12-02"), dated("2026-11-30")], now)).toBe(2);
    expect(streakDays([dated("2026-12-02"), dated("2026-12-01")], now)).toBe(2);
    expect(streakDays([dated("2026-12-01")], now)).toBe(0);
    expect(streakDays([], now)).toBe(0);
  });

  it("the Progress card's line: this week (7 days), streak, today's burn, the last exercise", () => {
    expect(trainingSummary([], now)).toBeNull();
    const sessions = [
      dated("2026-11-20", { calories_burned: 300, sets: [{ exercise_name: "Old" }] }),
      dated("2026-12-03", { calories_burned: 150.4, sets: [{ exercise_name: "Squat" }, { exercise_name: "Lunge" }] }),
      dated("2026-12-03", { calories_burned: 50 }),
      dated("2026-11-27", { calories_burned: null }),
      // Seven days back is outside "this week" (today and the six before it).
      dated("2026-11-26"),
    ];
    expect(trainingSummary(sessions, now)).toEqual({ sessionsThisWeek: 3, streak: 1, burnedToday: 200.4, lastExercise: "Lunge" });
  });

  it("newest first, and a tie keeps arrival order", () => {
    const list = [
      { id: "a", session_date: "2026-12-01" },
      { id: "b", session_date: "2026-12-03" },
      { id: "c", session_date: "2026-12-01" },
    ];
    expect(newestFirst(list).map((s) => s.id)).toEqual(["b", "a", "c"]);
  });
});
