// Each account's cached dashboard lives under its own key, survives a
// reload, and is gone after sign-out (UPGRADE_PLAN.md 2.1).
import "fake-indexeddb/auto";
import { afterEach, describe, expect, test } from "vitest";
import { CACHE_BUSTER, createIdbPersister, endCacheSession, startCacheSession } from "../../src/data/persist";
import { bootKeys, createQueryClient } from "../../src/data/queryClient";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// The subscription persists on cache events, which query-core delivers on a
// zero-delay timer; the persister then writes after its own throttle (0 here).
const settle = () => wait(30);

const opts = { throttleMs: 0 };
const clients: ReturnType<typeof createQueryClient>[] = [];
function freshClient() {
  const client = createQueryClient();
  clients.push(client);
  return client;
}

afterEach(async () => {
  for (const client of clients.splice(0)) await endCacheSession(client, { forget: true });
  await createIdbPersister("alice").removeClient();
  await createIdbPersister("bob").removeClient();
});

describe("per-account persistence", () => {
  test("a session's boot data is restored after a reload", async () => {
    const before = freshClient();
    await startCacheSession(before, "alice", opts);
    before.setQueryData(bootKeys.logs, [{ id: 1, food_name: "oats" }]);
    await settle();
    await endCacheSession(before); // a reload: stop without forgetting

    const after = freshClient();
    await startCacheSession(after, "alice", opts);
    expect(after.getQueryData(bootKeys.logs)).toEqual([{ id: 1, food_name: "oats" }]);
  });

  test("another account on the same device never sees the first one's data", async () => {
    const client = freshClient();
    await startCacheSession(client, "alice", opts);
    client.setQueryData(bootKeys.targets, { display_name: "Alice" });
    await settle();
    await endCacheSession(client);

    await startCacheSession(client, "bob", opts);
    expect(client.getQueryData(bootKeys.targets)).toBeUndefined();
  });

  test("switching accounts without a sign-out also clears memory", async () => {
    const client = freshClient();
    await startCacheSession(client, "alice", opts);
    client.setQueryData(bootKeys.targets, { display_name: "Alice" });
    await startCacheSession(client, "bob", opts);
    expect(client.getQueryData(bootKeys.targets)).toBeUndefined();
  });

  test("sign-out deletes the account's entry from disk", async () => {
    const client = freshClient();
    await startCacheSession(client, "alice", opts);
    client.setQueryData(bootKeys.water, { total_ml: 750 });
    await settle();
    expect(await createIdbPersister("alice").restoreClient()).toBeDefined();

    await endCacheSession(client, { forget: true });
    expect(await createIdbPersister("alice").restoreClient()).toBeUndefined();
    expect(client.getQueryData(bootKeys.water)).toBeUndefined();
  });

  test("only boot slices are written to disk", async () => {
    const client = freshClient();
    await startCacheSession(client, "alice", opts);
    client.setQueryData(bootKeys.pet, { hearts: 3 });
    client.setQueryData(["coach", "chat"], ["private message"]);
    await settle();
    const stored = await createIdbPersister("alice").restoreClient();
    const keys = stored?.clientState.queries.map((q) => q.queryHash);
    expect(keys).toEqual([JSON.stringify(bootKeys.pet)]);
  });

  test("a cache written under another buster is discarded, not rendered", async () => {
    const persister = createIdbPersister("alice", 0);
    persister.persistClient({
      timestamp: Date.now(),
      buster: `${CACHE_BUSTER}-old`,
      clientState: { mutations: [], queries: [] },
    });
    await persister.flush();
    const client = freshClient();
    await startCacheSession(client, "alice", opts);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  test("a burst of changes becomes one write", async () => {
    const persister = createIdbPersister("bob", 50);
    for (let i = 1; i <= 5; i++) {
      persister.persistClient({ timestamp: i, buster: CACHE_BUSTER, clientState: { mutations: [], queries: [] } });
    }
    await wait(80);
    expect((await persister.restoreClient())?.timestamp).toBe(5);
  });

  test("a pending write cannot resurrect an entry deleted after it", async () => {
    const persister = createIdbPersister("bob", 30);
    persister.persistClient({ timestamp: 1, buster: CACHE_BUSTER, clientState: { mutations: [], queries: [] } });
    await persister.removeClient();
    await wait(60);
    expect(await persister.restoreClient()).toBeUndefined();
  });
});
