// The workout sessions in the shared query cache (src/train/sessionsStore.ts,
// UPGRADE_PLAN.md Phase 3.2f): every write is a new list, subscribers hear
// real changes only, an offline load keeps the restored copy, a fetch from a
// signed-out account never lands, and the list is persisted per account.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const listWorkoutSessions = vi.fn();
vi.mock("../../src/api/api", () => ({ api: { listWorkoutSessions: () => listWorkoutSessions() } }));

import { createIdbPersister, endCacheSession, startCacheSession } from "../../src/data/persist";
import { createQueryClient, queryClient, sessionsKey } from "../../src/data/queryClient";
import {
  allSetsFlat,
  findSession,
  forgetSessionLoads,
  getSessions,
  isTempId,
  loadSessions,
  removeSession,
  replaceSession,
  type StoredSession,
  sessionsForDate,
  subscribeSessions,
  tempId,
} from "../../src/train/sessionsStore";

const session = (id: string, session_date = "2026-12-01", sets: string[] = []): StoredSession => ({
  id,
  session_date,
  started_at: `${session_date}T10:00:00Z`,
  sets: sets.map((name, i) => ({ id: `${id}-${i}`, exercise_name: name, set_number: i + 1, reps: 5, weight_kg: 50, logged_at: `${session_date}T10:0${i}:00Z` })),
});

beforeEach(() => {
  queryClient.clear();
  listWorkoutSessions.mockReset();
});

describe("the sessions store", () => {
  test("starts empty, with the same empty list every time", () => {
    expect(getSessions()).toEqual([]);
    expect(getSessions()).toBe(getSessions());
  });

  test("replace puts a new session first and swaps an existing one in place, always as a new list", () => {
    replaceSession(session("a"));
    replaceSession(session("b"));
    const before = getSessions();
    expect(before.map((s) => s.id)).toEqual(["b", "a"]);
    replaceSession({ ...session("a"), name: "Push" });
    expect(getSessions()).not.toBe(before);
    expect(getSessions().map((s) => [s.id, s.name])).toEqual([
      ["b", undefined],
      ["a", "Push"],
    ]);
    // The earlier list was not touched: React compares by reference.
    expect(before[1]?.name).toBeUndefined();
  });

  test("lookups: by id, by date, and every set flattened", () => {
    replaceSession(session("a", "2026-12-01", ["Squat"]));
    replaceSession(session("b", "2026-12-02", ["Bench", "Row"]));
    expect(findSession("a")?.id).toBe("a");
    expect(findSession(null)).toBeNull();
    expect(findSession("nope")).toBeNull();
    expect(sessionsForDate("2026-12-02").map((s) => s.id)).toEqual(["b"]);
    expect(allSetsFlat().map((s) => s.exercise_name)).toEqual(["Bench", "Row", "Squat"]);
  });

  test("subscribers hear a change, not a no-op, and the cache being emptied at sign-out", async () => {
    const heard = vi.fn();
    const stop = subscribeSessions(heard);
    replaceSession(session("a"));
    expect(heard).toHaveBeenCalledTimes(1);
    removeSession("missing");
    expect(heard).toHaveBeenCalledTimes(1);
    removeSession("a");
    expect(heard).toHaveBeenCalledTimes(2);
    replaceSession(session("b"));
    queryClient.clear();
    expect(getSessions()).toEqual([]);
    expect(heard).toHaveBeenCalledTimes(4);
    stop();
    replaceSession(session("c"));
    expect(heard).toHaveBeenCalledTimes(4);
  });

  test("a load replaces the list; a failed one (offline) keeps what was there", async () => {
    replaceSession(session("restored"));
    listWorkoutSessions.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect((await loadSessions()).map((s) => s.id)).toEqual(["restored"]);
    listWorkoutSessions.mockResolvedValueOnce([session("fresh")]);
    expect((await loadSessions()).map((s) => s.id)).toEqual(["fresh"]);
  });

  test("a load the previous account started never lands after sign-out", async () => {
    let answer: (v: StoredSession[]) => void = () => {};
    listWorkoutSessions.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const loading = loadSessions();
    forgetSessionLoads();
    queryClient.clear();
    answer([session("previous-account")]);
    expect(await loading).toEqual([]);
    expect(getSessions()).toEqual([]);
  });

  test("temp ids are plainly not server ids", () => {
    const id = tempId("session");
    expect(isTempId(id)).toBe(true);
    expect(id).toMatch(/^temp-session-\d+-[a-z0-9]+$/);
    expect(isTempId("3f2b0c1e-0000-4000-8000-000000000000")).toBe(false);
    expect(isTempId(42)).toBe(false);
  });
});

describe("persistence", () => {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  afterEach(async () => {
    await createIdbPersister("alice").removeClient();
    await createIdbPersister("bob").removeClient();
  });

  test("the sessions are written under the account, offline rows included, and only that account gets them back", async () => {
    const before = createQueryClient();
    await startCacheSession(before, "alice", { throttleMs: 0 });
    const offline = { ...session(tempId("session")), _pending: true };
    before.setQueryData(sessionsKey, [offline, session("real")]);
    await wait(30);
    await endCacheSession(before);

    const alice = createQueryClient();
    await startCacheSession(alice, "alice", { throttleMs: 0 });
    expect((alice.getQueryData(sessionsKey) as StoredSession[]).map((s) => s.id)).toEqual([offline.id, "real"]);
    await endCacheSession(alice);

    const bob = createQueryClient();
    await startCacheSession(bob, "bob", { throttleMs: 0 });
    expect(bob.getQueryData(sessionsKey)).toBeUndefined();
    await endCacheSession(bob);
  });

  test("signing out with forget deletes them from disk", async () => {
    const client = createQueryClient();
    await startCacheSession(client, "alice", { throttleMs: 0 });
    client.setQueryData(sessionsKey, [session("a")]);
    await wait(30);
    await endCacheSession(client, { forget: true });
    const again = createQueryClient();
    await startCacheSession(again, "alice", { throttleMs: 0 });
    expect(again.getQueryData(sessionsKey)).toBeUndefined();
    await endCacheSession(again);
  });
});
