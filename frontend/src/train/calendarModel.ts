// The month grid's arithmetic (UPGRADE_PLAN.md Phase 3.2b), pure so it can be
// tested without a DOM. Monday-first, like the legacy calendar.js.
import { isoDate } from "../../js/workouts/workoutState.js";

export interface CalendarCell {
  date: Date;
  iso: string;
  otherMonth: boolean;
}

/** The cells of `cursor`'s month: five full weeks, plus a sixth row only as
 *  far as the month itself runs into it (no trailing days of the next month
 *  there). */
export function monthCells(cursor: Date): CalendarCell[] {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  // getDay() is 0 = Sunday; shift so Monday = 0.
  const leadingBlanks = (new Date(year, month, 1).getDay() + 6) % 7;
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const date = new Date(year, month, 1 - leadingBlanks + i);
    if (i >= 35 && date.getMonth() !== month) break;
    cells.push({ date, iso: isoDate(date), otherMonth: date.getMonth() !== month });
  }
  return cells;
}

/** Seven short weekday names, Monday first, in `locale`. Built off a known
 *  Monday (2024-01-01) so they do not depend on today's date. */
export function weekdayLabels(locale: string): string[] {
  return Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: "short" }));
}
