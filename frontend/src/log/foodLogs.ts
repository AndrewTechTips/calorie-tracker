// Food logs on their way to the server: shown at once, sent after, kept for
// later when offline, and deleted or edited even before they are there. No
// React.
//
// src/data/appState.ts holds the logs with the rest; they are read
// and written through the host it registers.
//
// A log starts under a temporary id ("temp-..."). When the server's row
// arrives it takes the place of the temporary one and keeps that id as
// `_domKey`, so it stays the same card on screen. Whoever held on to the
// temporary id (an open edit form, an Undo) can keep using it here.
import { api, isConnectivityError } from "../api/api";
import { clearAiResponses, currentQueueOwner, deleteRecentScanByLogId, enqueueWrite, listQueuedWrites, removeQueuedWrite, updateQueuedWrite } from "../data/db";
import { removeHeroPhoto } from "./photoStore";
import { recordSavedMealUse, unrecordSavedMealUse } from "../pantry/savedMealStats";
import { deleteWithUndo } from "../components/deleteWithUndo";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import type { components } from "../api/schema";
import { PetHud } from "../coach/petModel";
import { onAccountChange } from "../data/accountStorage";
import { putBack } from "../data/undo";
import { t } from "../i18n";
import { markDelete, pendingDeletes, unmarkDelete } from "./pendingDeletes";
import { refreshThumbnailCache } from "./scanThumbs";

type ServerLog = components["schemas"]["DailyLogResponse"];
/** What a new log says; the rest is the server's. */
export type NewLog = Pick<ServerLog, "food_name" | "weight_g" | "calories" | "protein" | "carbs" | "fats"> &
  Partial<ServerLog> & {
    /** The ingredients (by position) with figures typed by the person. For the
     *  server only: a log on screen does not carry it. */
    corrected?: number[];
  };
export type FoodLog = NewLog & {
  id: string;
  log_date: string;
  logged_at: string;
  /** Waiting for the network. */
  _pending?: boolean;
  /** The id it was first shown under. */
  _domKey?: string;
};
/** One entry of data/db.ts's offline queue. */
export interface QueuedWrite {
  id: number;
  type: string;
  payload: NewLog & { log_date: string };
  tempId: string;
  createdAt: number;
}

interface Host {
  get(): FoodLog[];
  set(logs: FoodLog[]): void;
  /** Draws the change; `highlight` is the log to point out. */
  paint(highlight?: string): void;
  today(): string;
  queueChanged(): void;
}
let host: Host;
export function initFoodLogs(h: Host): void {
  host = h;
}

const isTemp = (id: string) => id.startsWith("temp-");
const is = (id: string) => (log: FoodLog) => log.id === id || log._domKey === id;
/** The log shown under `id`, its own or the one it started with. */
export const findLog = (id: string): FoodLog | undefined => host.get().find(is(id));

// Temporary ids with a request out, and what became of those answered.
const inFlight = new Map<string, Promise<unknown>>();
const sentAs = new Map<string, FoodLog>();
/** When each answer came. */
const arrivals = new Map<string, number>();
/** Deleted on screen: an Undo is open, or the server knows. */
const deleted = new Set<string>();
/** Refused while its delete's Undo was open: not to come back with it. */
const refusals = new Set<string>();
// Goes up with each change of account: what one account sent must not be
// shown to, or done for, the next.
let session = 0;
onAccountChange(() => {
  session++;
  inFlight.clear();
  sentAs.clear();
  arrivals.clear();
  deleted.clear();
  refusals.clear();
});

// --------------------------------------------------------------- a new log
/** The server's row for a log shown as `tempId` (see the top). Added if a
 *  reload meanwhile dropped it. */
function arrived(tempId: string, saved: ServerLog): void {
  const log: FoodLog = { ...saved, _domKey: tempId };
  sentAs.set(tempId, log);
  arrivals.set(saved.id, Date.now());
  if (deleted.has(tempId)) {
    // Under its own id now, for a reload before it is done.
    deleted.add(saved.id);
    unmarkDelete(tempId);
    markDelete(saved.id);
    return;
  }
  const logs = host.get();
  const others = logs.filter((l) => l.id !== saved.id);
  host.set(logs.some((l) => l.id === tempId) ? others.map((l) => (l.id === tempId ? log : l)) : [log, ...others]);
  host.paint(saved.id);
}

/** One the server will not take. */
export function refused(tempId: string, message: string): void {
  const log = host.get().find((l) => l.id === tempId);
  refusals.add(tempId);
  if (log) tally(log, unrecordSavedMealUse);
  host.set(host.get().filter((l) => l.id !== tempId));
  host.paint();
  // Quiet: Ollie must not go on remembering a meal that never landed, but
  // the user is reading an error.
  PetHud.pulseUndo({ kind: "feed", food: log?.food_name }, { quiet: true });
  showToast(message, "error");
}

function track<T>(tempId: string, sending: Promise<T>): Promise<T> {
  const settled = sending.catch(() => {}).then(() => {
    if (inFlight.get(tempId) === settled) inFlight.delete(tempId);
  });
  inFlight.set(tempId, settled);
  return sending;
}

/** Shows a log and sends it (`send`, or POST /logs). `sent` never rejects:
 *  it is the saved row, or undefined when it was refused or is waiting for
 *  the network. */
export function logFood(entry: NewLog, send?: () => Promise<ServerLog>): { log: FoodLog; sent: Promise<ServerLog | undefined> } {
  const mine = session;
  const owner = currentQueueOwner();
  const payload = { ...entry, log_date: entry.log_date || host.today() };
  const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const { corrected: _, ...shown } = payload;
  const log: FoodLog = { ...shown, id: tempId, logged_at: new Date().toISOString(), _domKey: tempId };
  host.set([log, ...host.get()]);
  host.paint(tempId);
  // His hunger is today's: a past day's meal does not feed him.
  if (log.log_date === host.today()) PetHud.pulseFeed(log);
  vibrate(12);

  const sending = async (): Promise<ServerLog | undefined> => {
    try {
      const saved = (await (send ? send() : api.createLog(payload))) as ServerLog;
      const kept = learned(saved);
      if (mine === session) {
        arrived(tempId, saved);
        if (kept) showToast(t("toast.customFoodSaved"), "learned", null, { waitTurn: true });
      }
      return saved;
    } catch (err) {
      // The account that logged it, whoever is signed in by now.
      const kept = isConnectivityError(err) && (await enqueueWrite({ type: "createLog", payload, tempId, ownerId: owner })) !== null;
      if (mine !== session) return undefined;
      const { status, message } = err as { status?: number; message?: string };
      if (!kept) {
        refused(tempId, status === 409 ? t("day.loggingLockedToast") : message || t("toast.couldNotSaveEntryRemoved"));
        return undefined;
      }
      host.set(host.get().map((l) => (l.id === tempId ? { ...l, _pending: true } : l)));
      host.paint();
      showToast(t("toast.queuedOffline"), "default", null, { waitTurn: deleted.has(tempId) });
      host.queueChanged();
      return undefined;
    }
  };
  return { log, sent: track(tempId, sending()) };
}

/** Sends one that was waiting, and takes it out of the queue. */
export function sendQueuedLog({ id, payload, tempId }: Pick<QueuedWrite, "id" | "payload" | "tempId">): Promise<void> {
  const mine = session;
  const sending = async () => {
    const saved = (await api.createLog(payload)) as ServerLog;
    learned(saved);
    await removeQueuedWrite(id);
    if (mine === session) arrived(tempId, saved);
  };
  return track(tempId, sending());
}

/** The server kept a corrected food. The answers kept on the device were given
 *  before it, and would go on showing the old figures. */
const learned = (saved: ServerLog): boolean => {
  if (saved.custom_food_saved) void clearAiResponses();
  return !!saved.custom_food_saved;
};

// ------------------------------------------------------------ what is loaded
/** The server's logs, asked for at `asked`, and with them the ones it did not
 *  have yet; without the ones deleted here. `before`: what was shown then. One
 *  changed since is newer than the answer. */
export async function withUnsent(loaded: readonly FoodLog[], asked: number, before: readonly FoodLog[] = host.get()): Promise<FoodLog[]> {
  const waiting = ((await listQueuedWrites()) as QueuedWrite[]).filter((w) => w.type === "createLog");
  const here = new Map(host.get().map((l) => [l.id, l]));
  const going = new Set([...deleted, ...pendingDeletes()]);
  const queued = waiting.map(
    ({ tempId, payload, createdAt }): FoodLog =>
      here.get(tempId) ?? { ...payload, id: tempId, logged_at: new Date(createdAt).toISOString(), _domKey: tempId, _pending: true },
  );
  const has = new Set([...queued, ...loaded].map((l) => l.id));
  const onTheWay = [...here.values()].filter((l) => !has.has(l.id) && (inFlight.has(l.id) || (arrivals.get(l.id) ?? 0) >= asked));
  const unchanged = new Set(before);
  const newest = (l: FoodLog) => {
    const shown = here.get(l.id);
    return shown && !unchanged.has(shown) ? shown : l;
  };
  return [...onTheWay, ...queued.reverse(), ...loaded.filter((l) => !isTemp(l.id)).map(newest)].filter((l) => !going.has(l.id));
}

/** Boot: finishes the deletes an earlier visit did not get to. */
export async function finishDeletes(): Promise<void> {
  const ids = pendingDeletes().filter((id) => !deleted.has(id)); // not one whose Undo is open
  await Promise.allSettled(
    ids.map(async (id) => {
      await deleteForReal(id); // idempotent: a row already gone answers 204
      unmarkDelete(id);
    }),
  );
}

// ------------------------------------------------------------------- deleting
async function deleteForReal(id: string): Promise<void> {
  if (!isTemp(id)) {
    await api.deleteLog(id);
    return;
  }
  await inFlight.get(id);
  const sent = sentAs.get(id);
  if (sent) {
    await api.deleteLog(sent.id);
    return;
  }
  const queued = ((await listQueuedWrites()) as QueuedWrite[]).find((w) => w.tempId === id);
  if (!queued) return; // refused: there is nothing anywhere
  await removeQueuedWrite(queued.id);
  host.queueChanged();
}

/** Every id this log goes or went by. */
const idsOf = (id: string) => [id, sentAs.get(id)?.id].filter((x): x is string => !!x);

function takeOff(log: FoodLog): void {
  host.set(host.get().filter((l) => l.id !== log.id));
  PetHud.pulseUndo({ kind: "feed", food: log.food_name });
  tally(log, unrecordSavedMealUse);
  host.paint();
}
/** The saved meal's use count, by the time it was logged: it is kept by the
 *  time of day. Before painting: the Pantry shows it. */
function tally(log: FoodLog, change: (id: string, when: Date) => unknown): void {
  if (!log.saved_meal_id) return;
  change(log.saved_meal_id, new Date(log.logged_at));
}
function bringBack(log: FoodLog, before: readonly FoodLog[]): void {
  const sent = sentAs.get(log.id);
  for (const id of idsOf(log.id)) {
    deleted.delete(id);
    unmarkDelete(id);
  }
  if (refusals.has(log.id)) return;
  host.set(putBack(host.get(), before, log.id).map((l) => (sent && l.id === log.id ? sent : l)));
  host.paint();
}
function gone(id: string): void {
  for (const each of idsOf(id)) unmarkDelete(each);
  const real = sentAs.get(id)?.id ?? id;
  deleteRecentScanByLogId(real).then(refreshThumbnailCache);
  removeHeroPhoto(real);
}

/** Takes a log off the screen (after `leave`, its row's exit) with an Undo,
 *  and off the server once that has gone. */
export async function deleteLog(log: FoodLog, leave: () => Promise<unknown>): Promise<void> {
  const { id } = log;
  if (deleted.has(id)) return; // a second tap
  const mine = session;
  deleted.add(id);
  // Before the animation: a reload during it must know too.
  markDelete(id);
  await leave();
  if (mine !== session) return;
  vibrate(10);
  const before = host.get();
  deleteWithUndo({
    removeNow: () => takeOff(log),
    restore: () => {
      tally(log, recordSavedMealUse);
      bringBack(log, before);
    },
    callDelete: async () => {
      await deleteForReal(id);
      gone(id);
    },
    removedToastKey: "toast.removed",
    revertToastKey: "toast.couldNotDeleteEntryRestored",
  });
}

/** The Undo of a log just made: off at once, with no Undo of its own. */
export async function unlog({ id }: FoodLog): Promise<void> {
  const log = findLog(id);
  if (!log || deleted.has(log.id)) return;
  const mine = session;
  const before = host.get();
  deleted.add(log.id);
  markDelete(log.id);
  takeOff(log);
  vibrate(10);
  try {
    await deleteForReal(log.id);
    gone(log.id);
  } catch (err) {
    if (mine !== session) return;
    tally(log, recordSavedMealUse);
    bringBack(log, before);
    showToast((err as Error).message || t("toast.couldNotUndoLog"), "error");
  }
}

// -------------------------------------------------------------------- editing
/** Shows a log as changed. It keeps its own id and its card. */
export function showChanged(id: string, changed: Partial<FoodLog>): void {
  const log = findLog(id);
  if (!log) return;
  host.set(host.get().map((l) => (l === log ? { ...log, ...changed, id: log.id } : l)));
  host.paint(log.id);
}

/** Sends a change. One still waiting for the network takes it along. */
export async function correctLog(id: string, change: Partial<FoodLog>): Promise<ServerLog & { custom_food_saved?: boolean }> {
  if (isTemp(id)) await inFlight.get(id);
  const real = sentAs.get(id)?.id ?? findLog(id)?.id ?? id;
  if (!isTemp(real)) {
    const saved = (await api.correctLog(real, change)) as ServerLog;
    learned(saved);
    return saved;
  }
  const queued = ((await listQueuedWrites()) as QueuedWrite[]).find((w) => w.tempId === real);
  if (!queued) throw new Error(t("toast.couldNotUpdateEntry"));
  const set: Partial<FoodLog> = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined));
  await updateQueuedWrite(queued.id, { payload: { ...queued.payload, ...set } });
  const { corrected: _, ...shown } = set;
  return { ...(findLog(real) as ServerLog), ...shown };
}
