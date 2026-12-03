import { describe, expect, it } from "vitest";
import { editorRow, routinePayload, trainedWeekdays, weekdayName, weekdayOf, withTarget } from "../../src/train/planModel";

describe("weekly plan model", () => {
  it("weekdays are Monday-first", () => {
    expect(weekdayOf(new Date(2026, 11, 7))).toBe(0); // a Monday
    expect(weekdayOf(new Date(2026, 11, 13))).toBe(6); // a Sunday
    expect(weekdayName(0, "en-GB", "long")).toBe("Monday");
    expect(weekdayName(6, "ro-RO", "short")).toBe("dum.");
  });

  it("trained days are this week's sessions only, Monday to Sunday", () => {
    const thursday = new Date(2026, 11, 10, 9);
    const sessions = [
      { session_date: "2026-12-07" }, // Monday
      { session_date: "2026-12-10" }, // Thursday
      { session_date: "2026-12-10" },
      { session_date: "2026-12-06" }, // last Sunday
      { session_date: "2026-12-14" }, // next Monday
    ];
    expect([...trainedWeekdays(sessions, thursday)].sort()).toEqual([0, 3]);
    // On a Sunday the week still started on the Monday before it.
    expect([...trainedWeekdays(sessions, new Date(2026, 11, 13, 23))].sort()).toEqual([0, 3]);
    // On the Monday the previous week is gone.
    expect([...trainedWeekdays(sessions, new Date(2026, 11, 14, 0, 5))]).toEqual([0]);
  });

  it("an editor row shows what is saved, defaulting a missing target", () => {
    expect(editorRow({ exercise_name: "Squat", category: "Legs", target_sets: 5, target_reps: 5 }, 0)).toMatchObject({ sets: 5, reps: 5, setsText: "5" });
    expect(editorRow({ exercise_name: "Curl", target_sets: null, target_reps: 0 }, 1)).toMatchObject({ category: null, sets: 3, reps: 10, repsText: "10" });
  });

  it("a cleared or invalid number keeps the last good value, the text stays as typed", () => {
    let row = editorRow({ exercise_name: "Squat", target_sets: 4, target_reps: 8 }, 0);
    row = withTarget(row, "sets", "");
    expect(row).toMatchObject({ sets: 4, setsText: "" });
    row = withTarget(row, "sets", "0");
    expect(row.sets).toBe(4);
    row = withTarget(row, "reps", "12");
    expect(row).toMatchObject({ reps: 12, repsText: "12", sets: 4 });
  });

  it("the payload trims the name and sends the saved numbers in order", () => {
    const rows = [editorRow({ exercise_name: "A", category: "Chest", target_sets: 3, target_reps: 10 }, 0), editorRow({ exercise_name: "B" }, 1)];
    expect(routinePayload("  Push  ", rows)).toEqual({
      name: "Push",
      exercises: [
        { exercise_name: "A", category: "Chest", target_sets: 3, target_reps: 10 },
        { exercise_name: "B", category: null, target_sets: 3, target_reps: 10 },
      ],
    });
  });
});
