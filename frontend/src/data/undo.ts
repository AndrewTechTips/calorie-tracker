// Undoing one change without touching the others (UPGRADE_PLAN.md Phase 3.8a).
//
// Every delete and optimistic write used to keep the whole list as it was and
// put all of it back when undone or refused. Anything that happened in
// between went with it: log a meal while an Undo is on screen, tap Undo, and
// the new meal vanished until the next reload. These put back, or take out,
// the one thing.

const idOf = (item: unknown) => (item as { id?: unknown }).id;

/** `current` with the one item that `before` had and it lacks, where it was:
 *  after its nearest earlier neighbour that is still there. Unchanged if it
 *  is already back (a reload got there first). */
export function putBack<T>(current: readonly T[], before: readonly T[], key: unknown, keyOf: (item: T) => unknown = idOf): T[] {
  const at = before.findIndex((item) => keyOf(item) === key);
  const item = before[at];
  if (item === undefined || current.some((c) => keyOf(c) === key)) return current as T[];
  let index = 0;
  for (let i = at - 1; i >= 0; i--) {
    const neighbour = keyOf(before[i] as T);
    const found = current.findIndex((c) => keyOf(c) === neighbour);
    if (found >= 0) {
      index = found + 1;
      break;
    }
  }
  return [...current.slice(0, index), item, ...current.slice(index)];
}

interface WaterEntry {
  id: string;
  amount_ml: number;
}
interface Water {
  total_ml: number;
  entries: WaterEntry[];
}

/** Today's water with `entry` put back in (see putBack). */
export function waterWith<W extends Water>(water: W, entry: WaterEntry, before: readonly WaterEntry[] = [entry]): W {
  const entries = putBack(water.entries, before, entry.id);
  return entries === water.entries ? water : { ...water, entries, total_ml: water.total_ml + entry.amount_ml };
}

/** Today's water without the entry `id`; unchanged if it is not there. */
export function waterWithout<W extends Water>(water: W, id: string): W {
  const entry = water.entries.find((e) => e.id === id);
  if (!entry) return water;
  return { ...water, entries: water.entries.filter((e) => e !== entry), total_ml: Math.max(water.total_ml - entry.amount_ml, 0) };
}
