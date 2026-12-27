// Sends what was logged without a connection: food, water and workouts wait in
// db.ts's queue, per account, and go out in order when it is back.
import { api } from "../api/api";
import { countQueuedWrites, listQueuedWrites, type QueuedWrite, removeQueuedWrite, updateQueuedWrite } from "./db";
import { showToast } from "../components/toast";
import { waterRefused, waterSynced } from "../dashboard/water";
import { t } from "../i18n";
import { refused, sendQueuedLog } from "../log/foodLogs";
import { pendingDeletes } from "../log/pendingDeletes";
import { applySyncedWorkoutSession, dropUnsyncableSet, dropUnsyncableWorkoutSession } from "../train";
import { onAccountChange } from "./accountStorage";

let session = 0;
onAccountChange(() => {
  session++;
});

/** Sends one, and takes it out of the queue. `still()`: nobody else has
 *  signed in since. */
async function send(item: QueuedWrite, still: () => boolean): Promise<void> {
  switch (item.type) {
    case "createLog":
      return sendQueuedLog(item);
    case "addWater": {
      const saved = await api.addWater(item.payload.amount);
      await removeQueuedWrite(item.id);
      if (still()) waterSynced(item.tempId, saved);
      return;
    }
    case "createWorkoutSession": {
      const saved = await api.createWorkoutSession(item.payload);
      await removeQueuedWrite(item.id);
      // Its sets wait behind it under its temporary id. In the queue itself:
      // the connection may go again before they are all sent.
      for (const set of await listQueuedWrites())
        if (set.sessionTempId === item.tempId) await updateQueuedWrite(set.id, { sessionId: saved.id, sessionTempId: null });
      if (still()) applySyncedWorkoutSession(saved, item.tempId);
      return;
    }
    case "addWorkoutSet": {
      const saved = await api.addWorkoutSet(item.sessionId as string, item.payload);
      await removeQueuedWrite(item.id);
      if (still()) applySyncedWorkoutSession(saved, null, item.tempId);
      return;
    }
    default: // from a version that knew more
      return removeQueuedWrite(item.id);
  }
}

/** One the server will never take. */
function drop(item: QueuedWrite): void {
  if (item.type === "createLog") {
    refused(item.tempId, t("toast.couldNotSyncQueuedRemoved"));
    return;
  }
  if (item.type === "addWater") waterRefused(item.tempId);
  else if (item.type === "createWorkoutSession") dropUnsyncableWorkoutSession(item.tempId);
  else if (item.type === "addWorkoutSet") dropUnsyncableSet(item.tempId);
  showToast(t("toast.couldNotSyncQueuedRemoved"), "error");
}

/** What an error says about the write: try again later ("wait" for the whole
 *  queue, "skip" for this one), or never. */
export function verdict(status: number | undefined): "wait" | "skip" | "never" {
  // No answer, too many, or a server being restarted: the next would fare no
  // better.
  if (status === undefined || [401, 408, 425, 429, 502, 503, 504].includes(status)) return "wait";
  // It stumbled over this one, maybe for good; it must not hold up the rest.
  return status >= 500 ? "skip" : "never";
}

let sending = false;
let again = false;

export async function sendQueue(): Promise<void> {
  // Asked while at it: the one under way may be for nobody (begun at start,
  // before the account was known) and about to end empty-handed.
  if (sending) {
    again = true;
    return;
  }
  sending = true;
  const mine = session;
  const still = () => mine === session;
  const tried = new Set<number>();
  let sent = 0;
  try {
    while (still()) {
      // Read again each time: one may have been deleted, or changed.
      const queue = await listQueuedWrites();
      const going = pendingDeletes();
      const item = queue.find(
        (w) =>
          !tried.has(w.id) &&
          // A meal being deleted: an Undo may still want it, the server never does.
          !(w.type === "createLog" && going.includes(w.tempId)) &&
          // A set of a workout the server has not got.
          !(w.sessionTempId && queue.some((s) => s.tempId === w.sessionTempId)),
      );
      if (!item || !still()) break;
      tried.add(item.id);
      try {
        await send(item, still);
        sent++;
      } catch (err) {
        if (!still()) break;
        const what = verdict((err as { status?: number }).status);
        if (what === "wait") break;
        if (what === "skip") continue;
        await removeQueuedWrite(item.id);
        drop(item);
      }
    }
    // News, not an answer to anything: an Undo on screen comes first.
    if (sent && still()) showToast(t("toast.syncedOfflineChanges", { count: sent }), "success", null, { waitTurn: true });
  } finally {
    sending = false;
    showQueue();
    if (again) {
      again = false;
      void sendQueue();
    }
  }
}

/** The banner: offline, or something is still waiting. */
export async function showQueue(): Promise<void> {
  const count = await countQueuedWrites();
  const banner = document.getElementById("offline-banner");
  const waiting = document.getElementById("offline-queue-count");
  if (!banner || !waiting) return;
  waiting.textContent = t("offline.queuedCount", { count });
  waiting.hidden = count === 0;
  // "Online" is only the browser's opinion: while anything waits, it stays.
  banner.hidden = count === 0 && navigator.onLine;
}

export function initWriteQueue(): void {
  const online = () => {
    showQueue();
    if (navigator.onLine) sendQueue();
  };
  window.addEventListener("online", online);
  window.addEventListener("offline", online);
  online();
  // Some phones never say they are back online.
  setInterval(() => {
    if (navigator.onLine) sendQueue();
  }, 30_000);
}
