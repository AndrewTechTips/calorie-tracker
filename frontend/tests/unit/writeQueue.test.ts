// @vitest-environment jsdom
// Offline writes are replayed only for the account that made them: the queue
// is one store per device, and a replay is sent with whoever is signed in.
import "fake-indexeddb/auto";
import { beforeEach, expect, test } from "vitest";
import * as db from "../../src/data/db";

const queue = db as {
  setQueueOwner(userId: string | null): void;
  enqueueWrite(item: object): Promise<number | null>;
  listQueuedWrites(): Promise<{ id: number; type: string; ownerId: string | null }[]>;
  countQueuedWrites(): Promise<number>;
  removeQueuedWrite(id: number): Promise<void>;
};

beforeEach(async () => {
  // Empty the store between tests, whoever owns what is in it.
  for (const owner of ["alice", "bob", null]) {
    queue.setQueueOwner(owner ?? "legacy-sweeper");
    for (const item of await queue.listQueuedWrites()) await queue.removeQueuedWrite(item.id);
  }
  queue.setQueueOwner(null);
});

test("an account only sees, counts and replays its own queued writes", async () => {
  queue.setQueueOwner("alice");
  await queue.enqueueWrite({ type: "createLog", payload: { food_name: "Alice's lunch" } });
  queue.setQueueOwner("bob");
  expect(await queue.listQueuedWrites()).toEqual([]);
  expect(await queue.countQueuedWrites()).toBe(0);

  await queue.enqueueWrite({ type: "addWater", payload: { amount: 250 } });
  expect((await queue.listQueuedWrites()).map((i) => i.type)).toEqual(["addWater"]);

  queue.setQueueOwner("alice");
  const alice = await queue.listQueuedWrites();
  expect(alice).toHaveLength(1);
  expect(alice[0]).toMatchObject({ type: "createLog", ownerId: "alice" });
});

test("nothing is listed while signed out", async () => {
  queue.setQueueOwner("alice");
  await queue.enqueueWrite({ type: "createLog", payload: {} });
  queue.setQueueOwner(null);
  expect(await queue.listQueuedWrites()).toEqual([]);
});

test("signed out, a write is kept only for the account that made it", async () => {
  queue.setQueueOwner(null);
  expect(await queue.enqueueWrite({ type: "createLog", payload: {} })).toBeNull();
  expect(await queue.enqueueWrite({ type: "createLog", payload: {}, ownerId: "alice" })).not.toBeNull();
  queue.setQueueOwner("bob");
  expect(await queue.countQueuedWrites()).toBe(0);
  queue.setQueueOwner("alice");
  expect(await queue.countQueuedWrites()).toBe(1);
});

test("from before ownership existed: anyone's; from a signed-out moment: nobody's", async () => {
  const open = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open("ironlog-db");
    req.onsuccess = () => resolve(req.result);
  });
  const store = open.transaction("writeQueue", "readwrite").objectStore("writeQueue");
  store.add({ type: "old" });
  store.add({ type: "stray", ownerId: null });
  await new Promise((resolve) => {
    store.transaction.oncomplete = resolve;
  });
  open.close();
  queue.setQueueOwner("bob");
  expect((await queue.listQueuedWrites()).map((w) => w.type)).toEqual(["old"]);
});
