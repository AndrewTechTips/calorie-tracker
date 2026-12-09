// "Which day is this going into?" (was js/logDayPicker.js): the one control
// both food-entry sheets (manual entry and the scan sheet) use to show, and
// change, the day a NEW entry is logged to.
//
// Why it exists. Backdating used to be reachable only from Progress → Daily
// history → a day → "+ Add", and the day it targeted lived in a module
// variable nothing on screen reflected once the user moved on to Photo /
// Describe / Barcode. When a regression dropped that variable on the scan
// sheet, a meal meant for yesterday silently landed on today with no way to
// see it coming. Showing the target day on every add surface makes a wrong
// day something the user can see and fix before confirming, and letting them
// change it makes "I forgot yesterday's dinner" a two-tap job.
//
// Value contract, shared with app.js's manualTargetDate and scan.js's
// scanTargetDate: `null` means TODAY (the backend defaults log_date to today
// when it is omitted), a "YYYY-MM-DD" string means a past day. Picking
// today's chip hands back null rather than today's date, so every existing
// "is this backdated?" check (`if (targetDate)`) keeps meaning what it means.
//
// This module has no React import: js/app.js and js/scan.js create their
// pickers at boot. The view (LogDayPicker.tsx) mounts lazily, at idle or on
// the first setDate() (the moment a sheet opens).

// Mirrors backend Settings.retention_days (default 7): the backend rejects a
// log_date older than `retention_days - 1` days ago (routers/logs.py's
// create_log), so an older chip would only ever produce a 422. Kept in sync
// by hand, same discipline as photoStore.js's PHOTO_RETENTION_DAYS.
export const LOG_WINDOW_DAYS = 7;

const pad2 = (n: number) => String(n).padStart(2, "0");
export const toDateStr = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const fromDateStr = (s: string) => new Date(`${s}T00:00:00`);

/** The days a new entry can go into, oldest first and today last, so the
 *  row reads left to right like the Progress week strip and chart. */
export function windowDays(today: string): string[] {
  const base = fromDateStr(today);
  const days: string[] = [];
  for (let i = LOG_WINDOW_DAYS - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    days.push(toDateStr(d));
  }
  return days;
}

/** True for a PAST day the backend would still accept. Today itself is not
 *  "within" in this sense: today is represented by null, never by a date. */
export function isWithinLogWindow(date: unknown, todayDate?: string | null): boolean {
  // Anything that is not exactly one of the window's date strings (a
  // malformed one, "yesterday", null) is simply not in it.
  if (typeof date !== "string") return false;
  const days = windowDays(todayDate || toDateStr(new Date()));
  return days.includes(date) && date !== days[days.length - 1];
}

/** "today" / "yesterday" for those two days, null for any other. */
export function relativeDay(date: string, today: string): "today" | "yesterday" | null {
  if (date === today) return "today";
  const yesterday = fromDateStr(today);
  yesterday.setDate(yesterday.getDate() - 1);
  return date === toDateStr(yesterday) ? "yesterday" : null;
}

/** A weekday as it starts a phrase: Romanian weekdays come back lowercase
 *  ("marți"). */
export function capitalised(word: string, locale: string): string {
  return word.charAt(0).toLocaleUpperCase(locale) + word.slice(1);
}

export interface LogDayState {
  /** The backend's tz-aware today when the caller has it, else the device's. */
  today: string;
  /** null = today, see the header. */
  value: string | null;
  /** Today's date while End Day holds it, else null. */
  lockedDate: string | null;
  open: boolean;
  visible: boolean;
}

export type LogDayModel = ReturnType<typeof createLogDayModel>;

export function createLogDayModel() {
  let state: LogDayState = { today: toDateStr(new Date()), value: null, lockedDate: null, open: false, visible: true };
  const listeners = new Set<() => void>();
  const set = (next: Partial<LogDayState>) => {
    state = { ...state, ...next };
    for (const fn of listeners) fn();
  };
  return {
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getState: (): LogDayState => state,
    /** Seeds the picker for a sheet being opened, folded. `todayDate` is
     *  GET /day's date when known: the device's clock is only the fallback,
     *  since the two can disagree around midnight for a user whose profile
     *  timezone differs from the device's. */
    setDate(date: string | null, { todayDate, locked = false }: { todayDate?: string | null; locked?: boolean } = {}): void {
      const today = todayDate || toDateStr(new Date());
      set({ today, value: date && date !== today ? date : null, lockedDate: locked ? today : null, open: false });
    },
    /** A user's pick. Returns the new value, or undefined when the chip is
     *  the locked today (shown so the row never looks short a day, but a
     *  submit there would only be refused, routers/logs.py's 409). */
    pick(date: string): string | null | undefined {
      if (date === state.lockedDate) return undefined;
      const value = date === state.today ? null : date;
      set({ value, open: false });
      return value;
    },
    toggleOpen(): void {
      set({ open: !state.open });
    },
    setVisible(visible: boolean): void {
      set(visible ? { visible } : { visible, open: false });
    },
  };
}
