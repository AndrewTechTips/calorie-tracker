import { describe, expect, it } from "vitest";
import { monthCells, weekdayLabels } from "../../src/train/calendarModel";

describe("calendar month grid", () => {
  it("starts on the Monday on or before the 1st", () => {
    const cells = monthCells(new Date(2026, 11, 1)); // 1 Dec 2026 is a Tuesday
    expect(cells[0]).toMatchObject({ iso: "2026-11-30", otherMonth: true });
    expect(cells[1]).toMatchObject({ iso: "2026-12-01", otherMonth: false });
  });

  it("uses five weeks, and a sixth row only as far as the month runs", () => {
    expect(monthCells(new Date(2026, 11, 1))).toHaveLength(35);
    // August 2026 starts on a Saturday and has 31 days: 5 + 31 = 36 cells,
    // and the sixth row stops at the 31st (as the legacy grid did).
    const august = monthCells(new Date(2026, 7, 1));
    expect(august).toHaveLength(36);
    expect(august.at(-1)).toMatchObject({ iso: "2026-08-31", otherMonth: false });
    // February 2021 starts on a Monday: exactly four weeks of its own.
    const feb = monthCells(new Date(2021, 1, 1));
    expect(feb).toHaveLength(35);
    expect(feb.filter((c) => !c.otherMonth)).toHaveLength(28);
  });

  it("names the weekdays Monday first, in the locale", () => {
    expect(weekdayLabels("en-US")).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(weekdayLabels("ro-RO")[0]).toBe(new Date(2024, 0, 1).toLocaleDateString("ro-RO", { weekday: "short" }));
  });
});
