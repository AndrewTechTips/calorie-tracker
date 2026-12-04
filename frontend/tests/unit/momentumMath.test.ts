// Momentum is deliberately forgiving: one quiet day barely moves it, and once
// earned it never returns to zero. These pins hold that promise in place.
import { describe, expect, test } from "vitest";
import { computeMomentum, momentumTier } from "../../src/progress/momentumMath";

const onTrack = { calories: 2000, adherent: true };
const offTrack = { calories: 2600, adherent: false };
const missed = { calories: 0, adherent: false };

describe("computeMomentum", () => {
  test("no days or no target is a clean zero", () => {
    expect(computeMomentum([], 2000).score).toBe(0);
    expect(computeMomentum([onTrack], 0).score).toBe(0);
  });

  test("on-track days add 16, logged-but-off days add 5", () => {
    expect(computeMomentum([onTrack, onTrack, offTrack], 2000, { finalDayComplete: true }).score).toBe(37);
  });

  test("a leading gap before the first log is not a setback", () => {
    const r = computeMomentum([missed, missed, onTrack], 2000, { finalDayComplete: true });
    expect(r.score).toBe(16);
    expect(r.judgedDays).toBe(1);
  });

  test("today with nothing logged yet is not judged", () => {
    const r = computeMomentum([onTrack, missed], 2000);
    expect(r.score).toBe(16);
    expect(r.judgedDays).toBe(1);
  });

  test("first miss costs 4, each further consecutive miss 10, never below the floor of 4", () => {
    const days = [onTrack, onTrack, missed, missed, missed, missed];
    // 32 -> 28 -> 18 -> 8 -> floor 4
    expect(computeMomentum(days, 2000, { finalDayComplete: true }).score).toBe(4);
  });

  test("never above 100", () => {
    const week = Array.from({ length: 10 }, () => onTrack);
    expect(computeMomentum(week, 2000, { finalDayComplete: true }).score).toBe(100);
  });

  test("a window of only missed days stays at zero, not at the floor", () => {
    expect(computeMomentum([missed, missed, missed], 2000, { finalDayComplete: true }).score).toBe(0);
  });
});

test("momentumTier boundaries", () => {
  expect([0, 11, 12, 34, 35, 59, 60, 84, 85, 100].map((s) => momentumTier(s)?.key)).toEqual([
    "JustStarting", "JustStarting", "FindingFeet", "FindingFeet", "Rolling",
    "Rolling", "InGroove", "InGroove", "Flying", "Flying",
  ]);
});
