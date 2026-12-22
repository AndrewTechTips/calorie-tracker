// A past day's entries (Progress → Daily history → a day), and adding a
// saved meal to it (UPGRADE_PLAN.md Phase 3.8f; was in js/app.js and
// js/ui.js). No React; the view is DaySheet.tsx.
//
// src/data/appState.ts holds the logs and the saved meals; they are read through the
// host it registers, and it says when the logs changed (logsPainted).
import { getLocale } from "../../js/i18n.js";
import { animateItemRemoval } from "../components/motion";
import { closeSheet } from "../components/sheets";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import { t } from "../i18n";
import type { SavedMeal } from "../pantry/pantryModel";
import { deleteLog, type FoodLog, type NewLog } from "./foodLogs";
import { fromDateStr } from "./logDay";
import { oneServing } from "./servings";
import { loadSmallSheets } from "./smallSheetsMount";

interface Host {
  logs(): readonly FoodLog[];
  savedMeals(): readonly SavedMeal[];
  /** Whether `date` takes no more food; says so if it does not. */
  locked(date: string): boolean;
  add(date: string): void;
  edit(log: FoodLog): void;
  log(entry: NewLog): void;
}
let host: Host;
export function initDayDetail(h: Host): void {
  host = h;
}

export interface DayDetail {
  date: string | null;
  open: boolean;
  /** Goes up with each opening: its numbers start at what they are. */
  opening: number;
  logs: readonly FoodLog[];
  /** The log to point out. */
  highlight: string | null;
  /** The saved meals to choose from, while choosing. */
  choosing: readonly SavedMeal[] | null;
}
const CLOSED: DayDetail = { date: null, open: false, opening: 0, logs: [], highlight: null, choosing: null };
let state = CLOSED;
const listeners = new Set<() => void>();
export const getDayDetail = () => state;
export function subscribeDayDetail(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function set(change: Partial<DayDetail>): void {
  state = { ...state, ...change };
  for (const fn of listeners) fn();
}

/** "Dec 9", in the app's language. */
export const shortDate = (date: string): string => fromDateStr(date).toLocaleDateString(getLocale(), { month: "short", day: "numeric" });
export const rowKey = (log: FoodLog): string => log._domKey ?? log.id;
const logsOf = (date: string) => host.logs().filter((log) => log.log_date === date);

export function openDay({ date }: { date: string }): void {
  loadSmallSheets();
  set({ date, open: true, opening: state.opening + 1, logs: logsOf(date), highlight: null, choosing: null });
}
export function closeDay(): void {
  set({ open: false, choosing: null });
}
export const isDayOpen = (date: string): boolean => state.open && state.date === date;

/** The logs changed, whatever day is open. */
export function logsPainted(highlight?: string): void {
  if (state.open && state.date) set({ logs: logsOf(state.date), highlight: highlight ?? null });
}
/** Sign-out: none of it is the next account's. */
export function resetDayDetail(): void {
  set({ ...CLOSED, opening: state.opening });
}

// ------------------------------------------------------------------ its rows
export const addToDay = (): void => {
  if (state.date && !host.locked(state.date)) host.add(state.date);
};
export const editRow = (log: FoodLog): void => host.edit(log);
export function removeRow(log: FoodLog): void {
  deleteLog(log, () => animateItemRemoval("day-detail-list", rowKey(log)));
}

// -------------------------------------------------------------- from saved
/** The ones logged most in the days kept come first. */
export function byUse(meals: readonly SavedMeal[], logs: readonly FoodLog[]): SavedMeal[] {
  const uses = new Map<string, number>();
  for (const log of logs) if (log.source === "saved_meal") uses.set(log.food_name, (uses.get(log.food_name) ?? 0) + 1);
  return [...meals].sort((a, b) => (uses.get(b.name) ?? 0) - (uses.get(a.name) ?? 0));
}
export function chooseSaved(): void {
  if (state.date && !host.locked(state.date)) set({ choosing: byUse(host.savedMeals(), host.logs()) });
}
export const stopChoosing = (): void => set({ choosing: null });

export function logSaved(meal: SavedMeal): void {
  const { date, choosing } = state;
  if (!date || !choosing) return; // a second tap
  // Now, not on React's next turn: the new row's paint comes first.
  closeSheet("day-detail-saved-sheet");
  set({ choosing: null });
  vibrate(12);
  showToast(t("dayDetail.loggedToDate", { date: shortDate(date) }), "success");
  host.log({ ...oneServing(meal), log_date: date });
}
