// Deletes the user has made that the server may not have heard of yet
// (UPGRADE_PLAN.md Phase 3.8e; was in js/app.js). A delete waits out its
// Undo window before it is sent, and a page closed inside that window would
// forget it: the meal was back on the next visit. Each one is written down,
// per account, until it is done or undone, and the next boot finishes it.
import { readAccountItem, writeAccountItem } from "../data/accountStorage";

const KEY = "ironlog_pending_log_deletes";

export function pendingDeletes(): string[] {
  try {
    const ids: unknown = JSON.parse(readAccountItem(KEY) || "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}
const write = (ids: string[]) => writeAccountItem(KEY, JSON.stringify(ids));

export function markDelete(id: string): void {
  write([...new Set([...pendingDeletes(), id])]);
}
export function unmarkDelete(id: string): void {
  const ids = pendingDeletes();
  if (ids.includes(id)) write(ids.filter((other) => other !== id));
}
