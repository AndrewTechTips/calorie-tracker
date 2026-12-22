// Persists the shared query cache to IndexedDB, one entry PER ACCOUNT
// (UPGRADE_PLAN.md Phase 2.1).
//
// This is what an offline cold start renders from. It replaces the legacy
// db.js dashboard snapshot, which had one fixed key for the whole device: a
// second account signing in on the same phone while offline was shown the
// first account's dashboard. Keying by user id, and deleting the entry at
// sign-out, makes that impossible.
//
// Only successful boot slices and the workout sessions are written
// (PERSISTED_KEYS), and writes are
// throttled: render() publishes the legacy state into the cache after every
// mutation, and a burst of water taps must not become a burst of IndexedDB
// transactions.
import type { QueryClient } from "@tanstack/query-core";
import {
  type PersistedClient,
  type Persister,
  persistQueryClientRestore,
  persistQueryClientSubscribe,
} from "@tanstack/query-persist-client-core";
import { createStore, del, get, set, type UseStore } from "idb-keyval";
import { PERSIST_MAX_AGE_MS, PERSISTED_KEYS } from "./queryClient";

/** Bump when a cached response shape changes incompatibly: a different
 *  buster discards every persisted cache instead of rendering it. */
export const CACHE_BUSTER = "boot-v1";
const THROTTLE_MS = 1000;

const persistedKeys = new Set(PERSISTED_KEYS.map((key) => JSON.stringify(key)));

let store: UseStore | null = null;
function idbStore(): UseStore {
  store ??= createStore("ironlog-query", "cache");
  return store;
}

const storageKey = (userId: string) => `query-cache:${userId}`;

/** An IndexedDB persister for one account. Every operation swallows its own
 *  failure (private browsing, quota): the cache is an optimisation, never a
 *  requirement, the same contract db.ts keeps. */
export function createIdbPersister(userId: string, throttleMs = THROTTLE_MS): Persister & { flush(): Promise<void> } {
  const key = storageKey(userId);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: PersistedClient | null = null;

  const write = async () => {
    timer = null;
    const client = pending;
    pending = null;
    if (client) await set(key, client, idbStore()).catch(() => {});
  };

  return {
    persistClient(client) {
      pending = client;
      timer ??= setTimeout(write, throttleMs);
    },
    async restoreClient() {
      return (await get<PersistedClient>(key, idbStore()).catch(() => undefined)) ?? undefined;
    },
    async removeClient() {
      // A throttled write still in flight would otherwise re-create the
      // entry right after it was deleted.
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
      await del(key, idbStore()).catch(() => {});
    },
    async flush() {
      if (timer) clearTimeout(timer);
      await write();
    },
  };
}

interface Session {
  userId: string;
  persister: ReturnType<typeof createIdbPersister>;
  unsubscribe: () => void;
}
let session: Session | null = null;

/** The account whose cache is loaded, or null when signed out. Set by the
 *  time src/app/load.ts's loadAll() runs (it waits for startCacheSession). */
export function cacheSessionUser(): string | null {
  return session?.userId ?? null;
}

/** Sign-in: load this account's cache from disk, then keep it written.
 *  The in-memory cache is cleared first, so nothing from a previous account
 *  can survive into this one even if the sign-out path was skipped. */
export async function startCacheSession(
  queryClient: QueryClient,
  userId: string,
  { throttleMs = THROTTLE_MS } = {},
): Promise<void> {
  if (session?.userId === userId) return;
  endCacheSession(queryClient);
  queryClient.clear();
  const persister = createIdbPersister(userId, throttleMs);
  await persistQueryClientRestore({ queryClient, persister, maxAge: PERSIST_MAX_AGE_MS, buster: CACHE_BUSTER });
  const unsubscribe = persistQueryClientSubscribe({
    queryClient,
    persister,
    buster: CACHE_BUSTER,
    dehydrateOptions: {
      shouldDehydrateQuery: (query) => query.state.status === "success" && persistedKeys.has(query.queryHash),
    },
  });
  session = { userId, persister, unsubscribe };
}

/** Sign-out: stop writing and empty the in-memory cache. With `forget`, the
 *  account's entry on disk is deleted too — a signed-out device should not
 *  keep someone's food log. */
export function endCacheSession(queryClient: QueryClient, { forget = false } = {}): Promise<void> {
  const ending = session;
  session = null;
  ending?.unsubscribe();
  queryClient.clear();
  return forget && ending ? Promise.resolve(ending.persister.removeClient()) : Promise.resolve();
}
