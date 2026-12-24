// What the week rows draw (UPGRADE_PLAN.md Phase 3.4e): the hero's live week
// (Momentum.tsx) and a finished week's strip (Weeks.tsx). Pure: no DOM, no
// i18n, no storage.
import type { TrendDay } from "./trendsMath";
import type { SnapshotDay } from "./weekHistory";

/** The hero's fallback calorie target, as it always used. */
export const MOMENTUM_DEFAULT_TARGET = 2000;

export type DayState = "today" | "grace" | "on" | "off" | "none";

/** A live cell: today is always "today"; a missed day the streak was carried over
 *  is "grace"; otherwise on target, logged off target, or not logged. */
export function dayState(day: Pick<TrendDay, "date" | "adherent" | "calories">, isToday: boolean, frozenDate: string | null): DayState {
  if (isToday) return "today";
  if (day.date === frozenDate) return "grace";
  if (day.adherent) return "on";
  if (day.calories > 0) return "off";
  return "none";
}

/** Today's share of the calorie target, 0..1. */
export const todayFraction = (days: readonly Pick<TrendDay, "calories">[], target: number) =>
  Math.max(0, Math.min(1, (days[days.length - 1]?.calories || 0) / target));

/** The live week's counts for its spoken summary. Today and a grace day
 *  count as neither. */
export function liveWeekCounts(days: readonly Pick<TrendDay, "date" | "adherent" | "calories">[], frozenDate: string | null, target: number) {
  const counts = { on: 0, off: 0, none: 0 };
  days.forEach((d, i) => {
    const s = dayState(d, i === days.length - 1, frozenDate);
    if (s === "on" || s === "off" || s === "none") counts[s] += 1;
  });
  return { ...counts, todayPct: Math.round(todayFraction(days, target) * 100) };
}

/** A finished week's cell: no today, no grace. */
export const snapshotDayState = (day: SnapshotDay): "on" | "off" | "none" => (day.adherent ? "on" : day.logged ? "off" : "none");

export function snapshotWeekCounts(days: readonly SnapshotDay[]) {
  const on = days.filter((d) => d.adherent).length;
  const off = days.filter((d) => d.logged && !d.adherent).length;
  return { on, off, none: days.length - on - off };
}

/** The day's one-letter weekday: the window is a trailing 7 days, not a
 *  fixed Monday to Sunday, so each cell is labelled by its own day. */
export const weekdayNarrow = (date: string, locale: string) => new Date(`${date}T00:00:00`).toLocaleDateString(locale, { weekday: "narrow" });

/** "Sep 1 – 7" within one month, "Aug 31 – Sep 6" across a boundary. */
export function formatWeekRange(startDate: string, endDate: string, locale: string): string {
  const s = new Date(`${startDate}T00:00:00`);
  const e = new Date(`${endDate}T00:00:00`);
  const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
  const sStr = s.toLocaleDateString(locale, { month: "short", day: "numeric" });
  const eStr = e.toLocaleDateString(locale, sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" });
  return `${sStr} – ${eStr}`;
}
