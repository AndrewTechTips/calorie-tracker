// The rows a workout is filled in on: one per set, done or still to do.
//
// A done row stands for a logged set and follows it: under a temporary id at
// first, then the server's. `settleRows` puts the two back together after any
// change to the workout, whoever made it: this screen, the offline queue, or
// another phone.
import type { LoggedSet } from "./sessionModel";

export interface Row {
  key: number;
  /** As typed: "62,5" must survive the typing. */
  w: string;
  r: string;
  /** The logged set, or null while it is still to do. */
  setId: string | null;
  /** The weight it was filled in with: changed on one set, the ones after it
   *  that were not touched follow. */
  given?: string;
}

/** What was typed as a number, a comma or a point; null for nothing. */
export function typed(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  const n = Number(clean);
  return clean === "" || !Number.isFinite(n) ? null : n;
}

const tidy = (n: number) => String(Math.round(n * 100) / 100);
/** A number for a field, with the comma or the point of the language. */
export const forField = (n: number | null, comma: boolean): string => (n === null ? "" : comma ? tidy(n).replace(".", ",") : tidy(n));

/** One tap on − or +. An empty field starts from nothing. */
export function stepped(text: string, by: number, min: number, max: number, comma: boolean): string {
  return forField(Math.min(max, Math.max(min, (typed(text) ?? 0) + by)), comma);
}

let lastKey = 0;
export const newKey = (): number => ++lastKey;

const same = (row: Row, set: LoggedSet) => (typed(row.w) ?? 0) === (set.weight_kg || 0) && typed(row.r) === set.reps;

export function settleRows(rows: readonly Row[], sets: readonly LoggedSet[], comma: boolean, realId: (tempId: string) => string | null): Row[] {
  const left = new Map(sets.map((s) => [s.id, s]));
  const linked = (row: Row, set: LoggedSet): Row => {
    left.delete(set.id);
    const next = same(row, set) ? row : { ...row, w: forField(set.weight_kg || null, comma), r: String(set.reps) };
    return next.setId === set.id ? next : { ...next, setId: set.id };
  };

  // By id first, or a set would be taken by a row that only looks like it.
  const lost = new Set<Row>();
  let next = rows.map((row) => {
    if (!row.setId) return row;
    const set = left.get(row.setId) ?? left.get(realId(row.setId) ?? "");
    if (set) return linked(row, set);
    const gone = { ...row, setId: null };
    lost.add(gone);
    return gone;
  });
  const claim = (row: Row) => {
    const set = [...left.values()].find((s) => same(row, s));
    return set ? linked(row, set) : row;
  };
  next = next.map((row) => (lost.has(row) ? claim(row) : row));
  next = next.map((row) => (row.setId ? row : claim(row)));

  // Logged somewhere else: after what is done already.
  for (const set of left.values()) {
    const at = next.reduce((after, row, i) => (row.setId ? i + 1 : after), 0);
    next = [...next.slice(0, at), { key: newKey(), w: forField(set.weight_kg || null, comma), r: String(set.reps), setId: set.id }, ...next.slice(at)];
  }
  return next.length === rows.length && next.every((row, i) => row === rows[i]) ? (rows as Row[]) : next;
}
