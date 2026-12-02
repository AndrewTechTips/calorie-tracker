// The bridge keeps js/app.js's `state` and the shared query cache equal
// without either side echoing the other's writes back (UPGRADE_PLAN.md 2.1).
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  adoptCachedSlice,
  cachedBootSlice,
  fetchBootSlice,
  onExternalUpdate,
  publishLegacyState,
  resetBridge,
} from "../../src/data/legacyBridge";
import { bootKeys, queryClient } from "../../src/data/queryClient";

// query-core delivers cache events on a zero-delay timer.
const flushEvents = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  queryClient.clear();
  resetBridge();
});

describe("fetchBootSlice", () => {
  test("concurrent callers for one slice share a single request", async () => {
    let release!: (v: { daily_calories: number }) => void;
    const fetcher = vi.fn(() => new Promise<{ daily_calories: number }>((r) => (release = r)));
    const a = fetchBootSlice("targets", fetcher);
    const b = fetchBootSlice("targets", fetcher);
    release({ daily_calories: 2000 });
    const [ra, rb] = await Promise.all([a, b]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(ra).toBe(rb);
  });

  test("a later call asks the server again (the boot data is never served stale)", async () => {
    const fetcher = vi.fn(async () => ({ total_ml: 500 }));
    await fetchBootSlice("water", fetcher);
    await fetchBootSlice("water", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  test("returns the exact object the server sent, even when nothing changed", async () => {
    const first = { daily_calories: 2000 };
    const second = { daily_calories: 2000 };
    await fetchBootSlice("targets", async () => first);
    expect(await fetchBootSlice("targets", async () => second)).toBe(second);
  });

  // The offline cold start: the restored slice's fetch fails, and the
  // restored data must still be there for the fallback to render.
  test("a failure rejects and leaves the previous data in the cache", async () => {
    await fetchBootSlice("logs", async () => [{ id: 1 }]);
    await expect(fetchBootSlice("logs", async () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
    expect(cachedBootSlice("logs")?.data).toEqual([{ id: 1 }]);
  });
});

describe("publishLegacyState", () => {
  test("does not publish placeholders before the slice has been loaded", () => {
    publishLegacyState({ logs: [], water: { total_ml: 0 } });
    expect(queryClient.getQueryData(bootKeys.logs)).toBeUndefined();
    expect(queryClient.getQueryData(bootKeys.water)).toBeUndefined();
  });

  test("publishes an optimistic edit once the slice is loaded", async () => {
    await fetchBootSlice("logs", async () => [{ id: 1 }]);
    const optimistic = [{ id: 1 }, { id: "temp-2", pending: true }];
    publishLegacyState({ logs: optimistic });
    expect(queryClient.getQueryData(bootKeys.logs)).toBe(optimistic);
  });

  test("an adopted offline slice is published after later edits", () => {
    queryClient.setQueryData(bootKeys.water, { total_ml: 250 });
    resetBridge(); // as after a restore from disk: nothing loaded this session
    adoptCachedSlice("water");
    const next = { total_ml: 500 };
    publishLegacyState({ water: next });
    expect(queryClient.getQueryData(bootKeys.water)).toBe(next);
  });

  test("null slices are skipped (targets not loaded yet)", async () => {
    await fetchBootSlice("targets", async () => ({ daily_calories: 1 }));
    publishLegacyState({ targets: null });
    expect(queryClient.getQueryData(bootKeys.targets)).toEqual({ daily_calories: 1 });
  });
});

describe("onExternalUpdate", () => {
  test("reports a write made outside the legacy code, once", async () => {
    await fetchBootSlice("targets", async () => ({ daily_calories: 2000 }));
    const listener = vi.fn();
    const stop = onExternalUpdate(listener);
    const fromIsland = { daily_calories: 1800 };
    queryClient.setQueryData(bootKeys.targets, fromIsland);
    await flushEvents();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith("targets", fromIsland);
    // The legacy side then renders, which publishes the same object: no echo.
    publishLegacyState({ targets: fromIsland });
    await flushEvents();
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  test("never reports the legacy side's own fetches or publishes", async () => {
    const listener = vi.fn();
    const stop = onExternalUpdate(listener);
    await fetchBootSlice("logs", async () => [{ id: 1 }]);
    publishLegacyState({ logs: [{ id: 1 }, { id: 2 }] });
    await flushEvents();
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  test("a fetch that resolves after an optimistic edit is not pushed over it", async () => {
    await fetchBootSlice("logs", async () => [{ id: 1 }]);
    const listener = vi.fn();
    const stop = onExternalUpdate(listener);
    let release!: (v: unknown[]) => void;
    const refetch = fetchBootSlice("logs", () => new Promise<unknown[]>((r) => (release = r)));
    publishLegacyState({ logs: [{ id: 1 }, { id: "temp" }] }); // user logs food meanwhile
    release([{ id: 1 }]);
    await refetch;
    await flushEvents();
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  test("republishing equal content keeps the new object and does not echo", async () => {
    await fetchBootSlice("water", async () => ({ total_ml: 500 }));
    const listener = vi.fn();
    const stop = onExternalUpdate(listener);
    const same = { total_ml: 500 };
    publishLegacyState({ water: same });
    await flushEvents();
    expect(queryClient.getQueryData(bootKeys.water)).toBe(same);
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  test("ignores queries that are not boot slices", async () => {
    const listener = vi.fn();
    const stop = onExternalUpdate(listener);
    queryClient.setQueryData(["discover", "recipes"], [1, 2]);
    await flushEvents();
    expect(listener).not.toHaveBeenCalled();
    stop();
  });
});

test("cachedBootSlice reports when the data was last updated", async () => {
  const before = Date.now();
  await fetchBootSlice("dayState", async () => ({ date: "2026-12-02", ended: false }));
  const cached = cachedBootSlice("dayState");
  expect(cached?.data).toEqual({ date: "2026-12-02", ended: false });
  expect(cached?.updatedAt).toBeGreaterThanOrEqual(before);
  expect(cachedBootSlice("pet")).toBeNull();
});
