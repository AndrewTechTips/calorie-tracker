import { describe, expect, it } from "vitest";
import { computeMuscleHeatmap, computeMuscleStats, daysSince } from "../../src/train/muscleStats";

const NOW = new Date(2026, 11, 2, 15, 0).getTime();
const DAY = 86400000;
const set = (exercise_name: string, category: string | null, daysAgo: number) => ({
  exercise_name,
  category,
  logged_at: new Date(NOW - daysAgo * DAY).toISOString(),
});

describe("muscle stats", () => {
  it("counts sets per group inside the 7-day window, case-insensitively, and ignores cardio", () => {
    const sets = [set("Bench", "chest", 1), set("Bench", "Chest", 2), set("Run", "Cardio", 1), set("Squat", "Legs", 8), set("?", null, 0)];
    const { counts, max } = computeMuscleHeatmap(sets, NOW);
    expect(counts).toEqual({ Chest: 2, Back: 0, Legs: 0, Shoulders: 0, Arms: 0, Core: 0 });
    expect(max).toBe(2);
  });

  it("remembers when a group was last trained even outside the window", () => {
    const { stats, max } = computeMuscleStats([set("Squat", "Legs", 11), set("Row", "Back", 1)], NOW);
    expect(stats.Legs).toMatchObject({ count: 0, exercises: [] });
    expect(stats.Legs.lastTrainedAt).toBe(NOW - 11 * DAY);
    expect(stats.Back.count).toBe(1);
    expect(stats.Chest.lastTrainedAt).toBeNull();
    expect(max).toBe(1);
  });

  it("lists a group's exercises most-trained first", () => {
    const { stats } = computeMuscleStats([set("Curl", "Arms", 1), set("Dip", "Arms", 1), set("Dip", "Arms", 2)], NOW);
    expect(stats.Arms.exercises).toEqual([
      { name: "Dip", count: 2 },
      { name: "Curl", count: 1 },
    ]);
  });

  it("skips a set with an unreadable date", () => {
    const { stats } = computeMuscleStats([{ exercise_name: "X", category: "Core", logged_at: "nope" }], NOW);
    expect(stats.Core).toMatchObject({ count: 0, lastTrainedAt: null });
  });

  it("counts calendar days, not 24-hour blocks", () => {
    expect(daysSince(null, NOW)).toBeNull();
    expect(daysSince(NOW - 4 * 3600000, NOW)).toBe(0);
    expect(daysSince(new Date(2026, 11, 1, 23, 0).getTime(), NOW)).toBe(1);
    expect(daysSince(NOW - 11 * DAY, NOW)).toBe(11);
  });
});
