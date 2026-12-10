// Client-side weekly history — "The Rack" (UPGRADE_PLAN.md Phase 3.4e; was
// js/weekHistory.js). The data layer for the Sunday check-in and the past-weeks
// shelf (Weeks.tsx).
//
// The backend's GET /trends only ever returns a trailing 7-day retention
// window — older daily_logs rows are deleted (Settings.retention_days) — so a
// past week's record cannot be re-fetched from the server. It is snapshotted
// in the browser instead: the first time the Progress tab paints in a new
// calendar week, the trailing-7 window is captured as it stands and kept in
// localStorage. Never sent anywhere. Each snapshot keeps only
// { date, adherent, logged } per day — no food names, no calorie values.
//
// Per account. It used to be one device-wide key, so a second account on the
// device was shown the first one's weeks (and, worse, recorded its own on top
// of them). Each account now has its own key; the old device-wide record is
// adopted by the first account that finds no record of its own, then deleted.
// On the usual one-person device that keeps the history; on a shared one,
// nobody sees more than they already did.
import { useSyncExternalStore } from "react";
import { getLanguage } from "../../js/i18n.js";
import { computeMomentum, type Momentum, type MomentumTierKey } from "./momentumMath";

export const LEGACY_STORAGE_KEY = "ironlog_week_history";
export const storageKeyFor = (owner: string) => `${LEGACY_STORAGE_KEY}:${owner}`;
const SCHEMA_VERSION = 1;
export const MAX_WEEKS = 26; // ~6 months; FIFO-evict older. Tiny records, but not unbounded over years.

export interface SnapshotDay {
  date: string;
  adherent: boolean;
  logged: boolean;
}

export interface Headline {
  key: string;
  vars: Record<string, number>;
}

export interface WeekSnapshot {
  /** The Monday of the week it was recorded in. */
  key: string;
  startDate: string;
  endDate: string;
  savedAt: number;
  days: SnapshotDay[];
  score: number;
  tierKey: MomentumTierKey;
  onTrack: number;
  judged: number;
  headline: Headline;
  nudgeKey: string;
  dismissed: boolean;
  lang: string;
}

interface State {
  v: number;
  seededKey: string | null;
  weeks: WeekSnapshot[];
}

let owner: string | null = null;
let version = 0;
const listeners = new Set<() => void>();
function changed() {
  version++;
  for (const fn of listeners) fn();
}

/** Whose weeks these are. Null (signed out) reads as no history and records
 *  nothing. */
export function setWeekHistoryOwner(next: string | null): void {
  if (next === owner) return;
  owner = next;
  changed();
}

/** A number that changes whenever the weeks might have; for React. */
export function useWeekHistoryVersion(): number {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version,
  );
}

/** The local calendar Monday ("YYYY-MM-DD") of the week containing `dateStr`.
 *  Each snapshot's key: unique per week, sorts lexically, and cannot drift
 *  the way an ISO week number can around year boundaries. */
export function weekStartMonday(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  const back = (d.getDay() + 6) % 7; // days since Monday (getDay: 0 = Sunday)
  d.setDate(d.getDate() - back);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parse(raw: string | null): State | null {
  try {
    const data = JSON.parse(raw || "null");
    if (data && data.v === SCHEMA_VERSION && Array.isArray(data.weeks)) {
      return { v: SCHEMA_VERSION, seededKey: typeof data.seededKey === "string" ? data.seededKey : null, weeks: data.weeks };
    }
  } catch {
    // corrupt: treat as no history
  }
  return null;
}

const empty = (): State => ({ v: SCHEMA_VERSION, seededKey: null, weeks: [] });

function load(): State {
  if (!owner) return empty();
  try {
    const own = localStorage.getItem(storageKeyFor(owner));
    if (own !== null) return parse(own) ?? empty();
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy === null) return empty();
    // Adopt the device-wide record once, then delete it so no other account
    // can.
    const adopted = parse(legacy) ?? empty();
    localStorage.setItem(storageKeyFor(owner), JSON.stringify(adopted));
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    return adopted;
  } catch {
    // Blocked storage: no history, same as streakFreeze.ts.
    return empty();
  }
}

function save(state: State): void {
  if (!owner) return;
  try {
    localStorage.setItem(storageKeyFor(owner), JSON.stringify(state));
  } catch {
    // Losing this is cosmetic (a week not recorded), never a correctness
    // issue for real logged data.
  }
  changed();
}

/** `onTrack`: the week's adherent days; `m` its momentum; `priorWeeks`
 *  everything already on the rack, oldest first. */
export function headlineFor(onTrack: number, m: Pick<Momentum, "anyActivity">, priorWeeks: readonly Pick<WeekSnapshot, "onTrack">[]): Headline {
  const priorBest = priorWeeks.reduce((mx, w) => Math.max(mx, w.onTrack || 0), 0);
  const last = priorWeeks.length ? priorWeeks[priorWeeks.length - 1] : null;
  if (onTrack >= 3 && onTrack > priorBest) return { key: "progress.weekHeadlineStrongest", vars: {} };
  if (last && onTrack >= 1 && onTrack === (last.onTrack || 0)) {
    return { key: "progress.weekHeadlineSameAsLast", vars: { count: onTrack } };
  }
  if (onTrack >= 2) return { key: "progress.weekHeadlineOnTrack", vars: { count: onTrack } };
  if (onTrack === 1) return { key: "progress.weekHeadlineOnTrackOne", vars: { count: 1 } };
  if (m.anyActivity) return { key: "progress.weekHeadlineQuiet", vars: {} };
  return { key: "progress.weekHeadlineFresh", vars: {} };
}

export function nudgeFor(tierKey: MomentumTierKey): string {
  if (tierKey === "Flying" || tierKey === "InGroove") return "progress.weekNudgeStrong";
  if (tierKey === "Rolling" || tierKey === "FindingFeet") return "progress.weekNudgeBuilding";
  return "progress.weekNudgeFresh";
}

/** Called on every Progress paint. Cheap and idempotent: usually one read
 *  and one string compare. Records a week at most once per calendar week.
 *  `days`: the trends window, chronological, last entry today. Returns true
 *  only when a new week was just recorded. */
export function maybeSnapshotWeek(
  days: readonly { date: string; adherent?: boolean | null; calories?: number | null }[] | null | undefined,
  targets: { daily_calories?: number | null } | null | undefined,
): boolean {
  if (!owner || !days?.length) return false;
  const targetCalories = targets?.daily_calories || 0;
  if (!targetCalories) return false;

  const today = (days[days.length - 1] as { date: string }).date;
  const curWeek = weekStartMonday(today);
  const state = load();

  if (state.seededKey == null) {
    // First run: seed silently. The week the app was installed in is never
    // recorded, because its start was not witnessed; the first check-in
    // arrives next Monday.
    save({ ...state, seededKey: curWeek });
    return false;
  }

  const lastKey = state.weeks.length ? (state.weeks[state.weeks.length - 1] as WeekSnapshot).key : state.seededKey;
  if (!(curWeek > lastKey)) return false; // same week as the last record

  // A new calendar week has begun. Capture the trailing-7 window as it
  // stands, identical to what the hero's week row showed a moment ago. Weeks
  // the user was away for are simply lost (their logs are gone from the
  // server too).
  const snapDays: SnapshotDay[] = days.map((d) => ({ date: d.date, adherent: d.adherent === true, logged: (d.calories || 0) > 0 }));
  const m = computeMomentum(snapDays, targetCalories, { finalDayComplete: true });
  const onTrack = snapDays.filter((d) => d.adherent).length;

  const week: WeekSnapshot = {
    key: curWeek,
    startDate: (snapDays[0] as SnapshotDay).date,
    endDate: (snapDays[snapDays.length - 1] as SnapshotDay).date,
    savedAt: Date.now(),
    days: snapDays,
    score: m.score,
    tierKey: m.tier.key,
    onTrack,
    judged: m.judgedDays,
    headline: headlineFor(onTrack, m, state.weeks),
    nudgeKey: nudgeFor(m.tier.key),
    dismissed: false,
    lang: getLanguage() as string,
  };

  // Only one un-dismissed check-in at a time: an older one never dismissed
  // moves to the rack as this one appears.
  const weeks = state.weeks.map((w) => ({ ...w, dismissed: true }));
  weeks.push(week);
  while (weeks.length > MAX_WEEKS) weeks.shift();
  save({ ...state, weeks });
  return true;
}

/** Newest first, for the rack. */
export function getWeeks(): WeekSnapshot[] {
  return load().weeks.slice().reverse();
}

/** The one un-dismissed snapshot, or null: whether the check-in shows. */
export function getPendingCheckin(): WeekSnapshot | null {
  const pending = load().weeks.filter((w) => !w.dismissed);
  return pending.length ? (pending[pending.length - 1] as WeekSnapshot) : null;
}

/** Dismisses the pending check-in (and any older stragglers). The week stays
 *  on the rack; only the card goes. */
export function dismissPendingCheckin(): void {
  const state = load();
  let any = false;
  const weeks = state.weeks.map((w) => {
    if (w.dismissed) return w;
    any = true;
    return { ...w, dismissed: true };
  });
  if (any) save({ ...state, weeks });
}
