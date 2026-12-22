// Every delete in the app (food logs, saved meals, water, weight,
// measurements, workouts): gone from the screen at once, sent only when the
// undo window has passed. There is no undelete endpoint, so once the request
// is out it cannot be taken back. (Was js/ui.js; UPGRADE_PLAN.md Phase 3.9c.)
import { type PlainKey, t } from "../i18n/runtime";
import { clearToasts, showToast, UNDO_WINDOW_MS } from "./toast";

type Commit = (send?: boolean) => Promise<void>;

const open = new Set<Commit>();
// Goes up at each sign-out: a delete still in flight then has no list left
// to put its row back into.
let session = 0;

export interface DeleteWithUndo {
  /** Takes the item off the screen (the caller's own state and render). */
  removeNow: () => void;
  /** Puts it back (Undo, or a refused DELETE). */
  restore: () => void;
  /** The real request, sent once the window has passed. */
  callDelete: () => Promise<unknown>;
  removedToastKey: PlainKey;
  revertToastKey: PlainKey;
}

/** Signing out: what was deleted is deleted now, while there is still a
 *  session to do it with; otherwise the DELETE went out signed out (or as the
 *  next account). Waits two seconds at most. */
export async function commitPendingDeletes(): Promise<void> {
  if (!open.size) return;
  const done = Promise.allSettled([...open].map((commit) => commit()));
  clearToasts();
  await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 2000))]);
}

/** A sign-out nobody asked for (an expired session): nothing can be sent or
 *  undone any more. */
export function dropPendingDeletes(): void {
  session++;
  clearToasts();
  for (const commit of [...open]) void commit(false);
}

export function deleteWithUndo({ removeNow, restore, callDelete, removedToastKey, revertToastKey }: DeleteWithUndo): void {
  removeNow();
  let undone = false;
  // Set the moment the window closes, before the request is awaited: the
  // toast and this timer expire in the same tick, and an Undo landing in
  // that last moment must do nothing rather than restore a row the server
  // is already deleting.
  let committed = false;
  const mine = session;
  const commit: Commit = async (send = true) => {
    if (undone || committed) return;
    committed = true;
    clearTimeout(timer);
    open.delete(commit);
    if (!send) return;
    try {
      await callDelete();
    } catch (err) {
      if (mine !== session) return;
      restore();
      showToast((err as Error)?.message || t(revertToastKey), "error");
    }
  };
  const timer = setTimeout(commit, UNDO_WINDOW_MS);
  open.add(commit);

  showToast(t(removedToastKey), "success", {
    label: t("common.undo"),
    onClick: () => {
      if (committed) return;
      undone = true;
      clearTimeout(timer);
      open.delete(commit);
      restore();
    },
  });
}
