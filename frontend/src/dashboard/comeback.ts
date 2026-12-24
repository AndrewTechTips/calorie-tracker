// Back after a few days (UPGRADE_PLAN.md 6.14): Ollie says he is glad, and
// offers one thing to do. How long it was, and what was missed, is not said.
// No React; the view is OllieSays.tsx.
import { readAccountItem, writeAccountItem } from "../data/accountStorage";
import { daysBetween } from "../lib/dates";

export const AWAY_DAYS = 3;

export interface Last {
  /** The last day with food in it; null when none is known. */
  food: string | null;
  /** The last day before today the app was opened on this device. */
  opened: string | null;
  /** When the account was made. */
  joined: string | null;
}

/** Someone who only looks in, or only counts water, has not been away: they
 *  would be welcomed back every day. Anything logged ends it. */
export function wasAway({ food, opened, joined }: Last, today: string): boolean {
  const last = [food ?? joined, opened].reduce<string>((latest, date) => (date && date > latest ? date : latest), "");
  return last !== "" && daysBetween(last, today) >= AWAY_DAYS;
}

const OPENED_KEY = "ironlog_opened"; // "<the latest day> <the one before it>"

/** Notes that the app is open today. The last day it was open before. */
export function openedBefore(today: string): string | null {
  const [latest, before] = (readAccountItem(OPENED_KEY, { adopt: false }) ?? "").split(" ");
  if (latest === today) return before || null;
  writeAccountItem(OPENED_KEY, `${today} ${latest ?? ""}`);
  return latest || null;
}
