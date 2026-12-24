// Today's Journal: what the dashboard's food list shows (UPGRADE_PLAN.md
// Phase 3.8d). No React; the view is JournalList.tsx, the gesture
// journalSwipe.ts.
//
// src/app/render.ts hands today's over on each
// change (showJournal).
import { animateItemRemoval } from "../components/motion";
import type { FoodLog } from "../log/foodLogs";
import { onThumbnailsChanged } from "../log/scanThumbs";

export type JournalLog = FoodLog;
export const cardKey = (log: JournalLog): string => log._domKey ?? log.id;

interface Host {
  edit(log: JournalLog): void;
  remove(log: JournalLog): void;
  saveAsMeal(log: JournalLog): void;
  openPhoto(log: JournalLog, img: HTMLImageElement): void;
  scan(mode: "photo" | "describe"): void;
}
export let journalHost: Host;
export function initJournal(h: Host): void {
  journalHost = h;
}

export interface Journal {
  /** Newest first, always. */
  logs: readonly JournalLog[];
  /** The entry just added or changed: it pulses, and scrolls into view. */
  highlight: string | null;
  /** The card whose tray is open. */
  revealed: string | null;
  /** Cards on their way out. */
  leaving: ReadonlySet<string>;
  /** One per showJournal(), so the view scrolls to a highlight once. */
  paint: number;
}

let journal: Journal = { logs: [], highlight: null, revealed: null, leaving: new Set(), paint: 0 };
const listeners = new Set<() => void>();
function set(next: Partial<Journal>): void {
  journal = { ...journal, ...next };
  for (const fn of listeners) fn();
}
export const getJournal = () => journal;
export function subscribeJournal(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function showJournal(today: readonly JournalLog[], highlight: string | null = null): void {
  const logs = [...today].sort((a, b) => new Date(b.logged_at).getTime() - new Date(a.logged_at).getTime());
  const revealed = logs.some((log) => cardKey(log) === journal.revealed) ? journal.revealed : null;
  const leaving = new Set(logs.map(cardKey).filter((key) => journal.leaving.has(key)));
  set({ logs, highlight, revealed, leaving, paint: journal.paint + 1 });
}

/** Entries logged with one tap on this screen. The page does not scroll to
 *  show them: the next card to tap would move from under the finger. */
const quiet = new Set<string>();
export function landQuietly(log: JournalLog): void {
  quiet.add(cardKey(log));
}
export const landsQuietly = (id: string): boolean => journal.logs.some((log) => log.id === id && quiet.has(cardKey(log)));

export function reveal(key: string | null): void {
  if (key !== journal.revealed) set({ revealed: key });
}

/** Plays a card's exit; resolved, its entry can go. */
export async function leaveCard(key: string): Promise<void> {
  set({ leaving: new Set([...journal.leaving, key]) });
  await animateItemRemoval("log-list", key, { className: "exiting", timeoutMs: 300, transitionProperty: "max-height" as never, snapHeight: true });
}

// A refresh revokes every photo's old address.
onThumbnailsChanged(() => set({}));

// ------------------------------------------------------- the part of the day
export type DayPart = "morning" | "afternoon" | "evening";
/** The header's greeting turns at the same hours. */
export function dayPart(hour: number): DayPart {
  if (hour < 12) return "morning";
  return hour < 18 ? "afternoon" : "evening";
}

export type Row = { kind: "divider"; part: DayPart; key: string } | { kind: "log"; log: JournalLog; key: string };
/** The cards, with the part of the day above each run of them. */
export function journalRows(logs: readonly JournalLog[]): Row[] {
  const rows: Row[] = [];
  let current: DayPart | null = null;
  const seen = new Set<DayPart>();
  for (const log of logs) {
    const part = dayPart(new Date(log.logged_at).getHours());
    if (part !== current) {
      current = part;
      // A day can run into the next night, and name one part twice.
      rows.push({ kind: "divider", part, key: seen.has(part) ? `divider-${part}-${log.id}` : `divider-${part}` });
      seen.add(part);
    }
    rows.push({ kind: "log", log, key: cardKey(log) });
  }
  return rows;
}
