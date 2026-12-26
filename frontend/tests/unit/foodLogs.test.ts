// @vitest-environment jsdom
// Food logs on their way to the server: what shows while the answer, a
// reload, a delete or a change of account get in each other's way.
import { beforeEach, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  queue: [] as { id: number; type: string; tempId: string; payload: object; createdAt: number }[],
  owner: "alice" as string | null,
  api: {} as Record<string, (...a: unknown[]) => Promise<unknown>>,
  kept: [] as object[],
  undo: null as null | { removeNow(): void; restore(): void; callDelete(): Promise<void> },
  toasts: [] as string[],
}));
vi.mock("../../src/api/api", () => ({ api: h.api, isConnectivityError: (e: { status?: number }) => e.status === undefined }));
vi.mock("../../src/data/db", () => ({
  currentQueueOwner: () => h.owner,
  deleteRecentScanByLogId: async () => {},
  enqueueWrite: async (w: object) => h.kept.push(w),
  listQueuedWrites: async () => h.queue,
  removeQueuedWrite: async (id: number) => {
    h.queue = h.queue.filter((w) => w.id !== id);
  },
  updateQueuedWrite: async () => {},
}));
vi.mock("../../src/log/photoStore", () => ({ removeHeroPhoto: () => {} }));
vi.mock("../../src/pantry/savedMealStats", () => ({ recordSavedMealUse: () => {}, unrecordSavedMealUse: () => {} }));
vi.mock("../../src/components/deleteWithUndo", () => ({
  deleteWithUndo: (d: NonNullable<typeof h.undo>) => {
    h.undo = d;
    d.removeNow();
  },
}));
vi.mock("../../src/components/toast", () => ({ showToast: (m: string) => h.toasts.push(m) }));
vi.mock("../../src/lib/haptics", () => ({ vibrate: () => {} }));
vi.mock("../../src/coach/petModel", () => ({ PetHud: { pulseFeed: () => {}, pulseUndo: () => {} } }));
vi.mock("../../src/i18n", () => ({ t: (k: string) => k }));
vi.mock("../../src/log/scanThumbs", () => ({ refreshThumbnailCache: () => {} }));

import { setAccount } from "../../src/data/accountStorage";
import { deleteLog, type FoodLog, findLog, finishDeletes, initFoodLogs, logFood, sendQueuedLog, showChanged, withUnsent } from "../../src/log/foodLogs";
import { markDelete, pendingDeletes } from "../../src/log/pendingDeletes";

let logs: FoodLog[] = [];
initFoodLogs({ get: () => logs, set: (l) => { logs = l; }, paint: () => {}, today: () => "2026-12-10", queueChanged: () => {} });

const entry = { food_name: "Cake", weight_g: 100, calories: 90, protein: 1, carbs: 2, fats: 3 };
const row = (id: string, over = {}): FoodLog => ({ ...entry, id, log_date: "2026-12-10", logged_at: "2026-12-10T10:00:00Z", ...over });
const later = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
const ids = () => logs.map((l) => l.id);
let n = 0;

beforeEach(() => {
  localStorage.clear();
  setAccount(null);
  setAccount(`alice-${++n}`);
  logs = [];
  Object.assign(h, { queue: [], owner: "alice", kept: [], undo: null, toasts: [] });
  for (const k of Object.keys(h.api)) delete h.api[k];
});

test("a reload that already has the row does not show it twice", async () => {
  const create = later<FoodLog>();
  h.api.createLog = () => create.promise;
  const { log, sent } = logFood(entry);
  logs = await withUnsent([row("real")], Date.now());
  expect(ids()).toEqual([log.id, "real"]);
  create.resolve(row("real"));
  await sent;
  expect(ids()).toEqual(["real"]);
  // Whoever held the temporary id still finds it.
  expect(findLog(log.id)?.id).toBe("real");
});

test("a reload asked for before the answer came keeps it; one after does not insist", async () => {
  h.api.createLog = async () => row("real");
  const asked = Date.now();
  await logFood(entry).sent;
  logs = await withUnsent([], asked);
  expect(ids()).toEqual(["real"]);
  logs = await withUnsent([], Date.now() + 1);
  expect(ids()).toEqual([]);
});

test("a log changed since the server was asked is not changed back by its answer", async () => {
  logs = [row("a"), row("b")];
  const before = logs;
  showChanged("a", { calories: 500 });
  logs = await withUnsent([row("a"), row("b", { calories: 70 })], 0, before);
  expect(logs.map((l) => l.calories)).toEqual([500, 70]);
});

test("what waits in the queue is shown, newest first, over what the server has", async () => {
  h.queue = [1, 2].map((i) => ({ id: i, type: "createLog", tempId: `temp-${i}`, payload: { ...entry, log_date: "2026-12-10" }, createdAt: i }));
  h.queue.push({ id: 3, type: "addWater", tempId: "temp-w", payload: {}, createdAt: 3 });
  expect((await withUnsent([row("real"), row("temp-ghost")], 0)).map((l) => [l.id, !!l._pending])).toEqual([["temp-2", true], ["temp-1", true], ["real", false]]);
});

test("a delete with its Undo open survives a reload, and is not finished by it", async () => {
  logs = [row("a"), row("b")];
  h.api.deleteLog = vi.fn(async () => null);
  await deleteLog(logs[0] as FoodLog, async () => {});
  await finishDeletes();
  expect(h.api.deleteLog).not.toHaveBeenCalled();
  logs = await withUnsent([row("a"), row("b")], 0);
  expect(ids()).toEqual(["b"]);
  h.undo?.restore();
  expect(ids()).toEqual(["a", "b"]);
  expect(pendingDeletes()).toEqual([]);
});

test("boot finishes old deletes, and keeps the ones it could not", async () => {
  h.api.deleteLog = async (id) => {
    if (id === "b") throw new Error("offline");
  };
  for (const id of ["a", "b", "temp-gone"]) markDelete(id);
  await finishDeletes();
  expect(pendingDeletes()).toEqual(["b"]);
});

test("refused while its delete's Undo is open, it does not come back with it", async () => {
  const create = later<FoodLog>();
  h.api.createLog = () => create.promise;
  const { log, sent } = logFood(entry);
  await deleteLog(log, async () => {});
  create.reject(Object.assign(new Error("no"), { status: 422 }));
  await sent;
  h.undo?.restore();
  expect(ids()).toEqual([]);
});

test("the next account sees nothing of it, and it is kept for the first", async () => {
  const [one, two] = [later<FoodLog>(), later<FoodLog>()];
  const answers = [one, two];
  h.api.createLog = () => (answers.shift() as typeof one).promise;
  const first = logFood(entry);
  const second = logFood(entry);
  setAccount("bob");
  h.owner = "bob";
  logs = [];
  one.resolve(row("real"));
  two.reject(new Error("offline"));
  await Promise.all([first.sent, second.sent]);
  expect(logs).toEqual([]);
  expect(h.toasts).toEqual([]);
  expect(h.kept).toMatchObject([{ type: "createLog", ownerId: "alice", tempId: second.log.id }]);
});

test("one the device cannot keep is refused, not left waiting for ever", async () => {
  h.api.createLog = async () => {
    throw new Error("offline");
  };
  const push = h.kept.push;
  h.kept.push = () => null as never;
  await logFood(entry).sent;
  h.kept.push = push;
  expect(logs).toEqual([]);
  expect(h.toasts).toEqual(["offline"]);
});

test("a queued one being sent as it is deleted is deleted there", async () => {
  const create = later<FoodLog>();
  h.api.createLog = () => create.promise;
  h.api.deleteLog = vi.fn(async () => null);
  h.queue = [{ id: 1, type: "createLog", tempId: "temp-1", payload: { ...entry, log_date: "2026-12-10" }, createdAt: 1 }];
  logs = await withUnsent([], 0);
  const sending = sendQueuedLog({ id: 1, tempId: "temp-1", payload: { ...entry, log_date: "2026-12-10" } });
  await deleteLog(logs[0] as FoodLog, async () => {});
  const deleting = h.undo?.callDelete();
  create.resolve(row("real"));
  await Promise.all([sending, deleting]);
  expect(h.api.deleteLog).toHaveBeenCalledWith("real");
  expect(logs).toEqual([]);
  expect(h.queue).toEqual([]);
  expect(pendingDeletes()).toEqual([]);
});

test("a row a reload dropped is put back when its answer comes", async () => {
  const create = later<FoodLog>();
  h.api.createLog = () => create.promise;
  const { sent } = logFood(entry);
  logs = [row("other")];
  create.resolve(row("real"));
  await sent;
  expect(ids()).toEqual(["real", "other"]);
});

test("undone after its answer came, it is the server's row", async () => {
  const create = later<FoodLog>();
  h.api.createLog = () => create.promise;
  const { log, sent } = logFood(entry);
  await deleteLog(log, async () => {});
  create.resolve(row("real"));
  await sent;
  expect(pendingDeletes()).toEqual(["real"]);
  h.undo?.restore();
  expect(ids()).toEqual(["real"]);
  expect(pendingDeletes()).toEqual([]);
});

test("signing out while the card is leaving leaves the delete for next time", async () => {
  logs = [row("a")];
  await deleteLog(logs[0] as FoodLog, async () => setAccount("bob"));
  expect(h.undo).toBeNull();
  setAccount(`alice-${n}`);
  expect(pendingDeletes()).toEqual(["a"]);
});
