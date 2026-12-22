// @vitest-environment jsdom
// Sending what waited for a connection: in order, once, and only as the
// account that made it.
import { beforeEach, expect, test, vi } from "vitest";

const h = vi.hoisted(() => ({
  queue: [] as { id: number; type: string; tempId: string; payload: object; sessionId?: string | null; sessionTempId?: string | null }[],
  calls: [] as unknown[],
  fail: new Map<string, number | undefined>(),
  dropped: [] as string[],
  toasts: [] as unknown[][],
  during: () => {},
}));
vi.mock("../../src/api/api", () => {
  const post = (name: string) => async (...args: unknown[]) => {
    h.calls.push([name, ...args]);
    h.during();
    if (h.fail.has(name)) throw Object.assign(new Error("x"), { status: h.fail.get(name) });
    return { id: `${name}-real` };
  };
  return { api: { addWater: post("water"), createWorkoutSession: post("session"), addWorkoutSet: post("set") } };
});
vi.mock("../../src/data/db", () => ({
  listQueuedWrites: async () => h.queue.map((w) => ({ ...w })),
  countQueuedWrites: async () => h.queue.length,
  removeQueuedWrite: async (id: number) => {
    h.queue = h.queue.filter((w) => w.id !== id);
  },
  updateQueuedWrite: async (id: number, patch: object) => {
    h.queue = h.queue.map((w) => (w.id === id ? { ...w, ...patch } : w));
  },
}));
vi.mock("../../src/components/toast", () => ({ showToast: (...a: unknown[]) => h.toasts.push(a) }));
vi.mock("../../src/dashboard/water", () => ({ waterRefused: (id: string) => h.dropped.push(id), waterSynced: (id: string) => h.calls.push(["synced", id]) }));
vi.mock("../../src/i18n", () => ({ t: (k: string) => k }));
vi.mock("../../src/log/foodLogs", () => ({
  refused: (id: string) => h.dropped.push(id),
  sendQueuedLog: async (w: { id: number; tempId: string }) => {
    h.calls.push(["log", w.tempId]);
    if (h.fail.has("log")) throw Object.assign(new Error("x"), { status: h.fail.get("log") });
    h.queue = h.queue.filter((q) => q.id !== w.id);
  },
}));
vi.mock("../../src/train", () => ({ applySyncedWorkoutSession: () => h.calls.push(["workout"]), dropUnsyncableWorkoutSession: (id: string) => h.dropped.push(id) }));

import { setAccount } from "../../src/data/accountStorage";
import { sendQueue, verdict } from "../../src/data/writeQueue";
import { markDelete, unmarkDelete } from "../../src/log/pendingDeletes";

const log = (id: number) => ({ id, type: "createLog", tempId: `l${id}`, payload: {} });
const water = (id: number) => ({ id, type: "addWater", tempId: `w${id}`, payload: { amount: 250 } });
let n = 0;
beforeEach(() => {
  document.body.innerHTML = '<div id="offline-banner"><span id="offline-queue-count"></span></div>';
  setAccount(`u${++n}`);
  Object.assign(h, { queue: [], calls: [], fail: new Map(), dropped: [], toasts: [], during: () => {} });
});
const names = () => h.calls.map((c) => (c as unknown[])[0]);

test("which errors are worth another try", () => {
  expect([undefined, 401, 408, 429, 502, 503, 504].map(verdict)).toEqual(Array(7).fill("wait"));
  expect([500, 501].map(verdict)).toEqual(["skip", "skip"]);
  expect([400, 409, 422].map(verdict)).toEqual(["never", "never", "never"]);
});

test("all of it, in order, then says how many", async () => {
  h.queue = [log(1), water(2), { id: 3, type: "from the future", tempId: "x", payload: {} }];
  await sendQueue();
  expect(h.calls).toEqual([["log", "l1"], ["water", 250], ["synced", "w2"]]);
  expect(h.queue).toEqual([]);
  expect(h.toasts).toEqual([["toast.syncedOfflineChanges", "success", null, { waitTurn: true }]]);
  expect(document.getElementById("offline-banner")?.hidden).toBe(true);
});

test("a workout's sets go to the session the server made", async () => {
  const set = (id: number) => ({ id, type: "addWorkoutSet", tempId: `s${id}`, payload: { reps: 5 }, sessionId: null, sessionTempId: "temp-s" });
  h.queue = [{ id: 1, type: "createWorkoutSession", tempId: "temp-s", payload: {} }, set(2), set(3)];
  await sendQueue();
  expect(h.calls.filter((c) => (c as unknown[])[0] === "set")).toEqual([["set", "session-real", { reps: 5 }], ["set", "session-real", { reps: 5 }]]);
});

test("its sets wait for it when the server stumbles, and the rest goes on", async () => {
  h.fail.set("session", 500);
  h.queue = [{ id: 1, type: "createWorkoutSession", tempId: "temp-s", payload: {} }, { id: 2, type: "addWorkoutSet", tempId: "s", payload: {}, sessionId: null, sessionTempId: "temp-s" }, water(3)];
  await sendQueue();
  expect(names()).toEqual(["session", "water", "synced"]);
  expect(h.queue.map((w) => w.id)).toEqual([1, 2]);
  expect(h.dropped).toEqual([]);
});

test("no connection stops it; a refusal drops that one only", async () => {
  h.fail.set("water", undefined);
  h.queue = [water(1), log(2)];
  await sendQueue();
  expect(h.queue).toHaveLength(2);
  expect(names()).toEqual(["water"]);
  expect(document.getElementById("offline-banner")?.hidden).toBe(false);
  h.fail.set("water", 422);
  await sendQueue();
  expect(h.dropped).toEqual(["w1"]);
  expect(h.queue).toEqual([]);
});

test("a meal being deleted is not sent, until that is undone", async () => {
  h.queue = [log(1)];
  markDelete("l1");
  await sendQueue();
  expect(h.calls).toEqual([]);
  unmarkDelete("l1");
  await sendQueue();
  expect(h.calls).toEqual([["log", "l1"]]);
});

test("someone else signing in stops it, and is shown none of it", async () => {
  h.queue = [water(1), water(2)];
  h.during = () => setAccount("someone else");
  await sendQueue();
  expect(names()).toEqual(["water"]);
  expect(h.toasts).toEqual([]);
});

test("asked twice at once, it sends once", async () => {
  h.queue = [water(1)];
  await Promise.all([sendQueue(), sendQueue()]);
  expect(names()).toEqual(["water", "synced"]);
});

test("asked again while one is under way, it goes once more after it", async () => {
  // At start: begun for nobody, and then someone is signed in.
  const first = sendQueue();
  setAccount(`u${++n}`);
  h.queue = [log(1)];
  void sendQueue();
  await first;
  await vi.waitFor(() => expect(h.queue).toEqual([]));
  expect(h.calls).toEqual([["log", "l1"]]);
});
