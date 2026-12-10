// The recap sheet's store (UPGRADE_PLAN.md 3.4f): each open loads afresh,
// shows loading before it shows the sheet, and only the newest load lands.
import { beforeEach, describe, expect, test, vi } from "vitest";

const getWeeklyRecap = vi.fn();
vi.mock("../../src/api/api", () => ({ api: { getWeeklyRecap: () => getWeeklyRecap() } }));

type Store = typeof import("../../src/recap/recapStore");
let store: Store;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}
const week = (start: string) => ({ week_start: start }) as never;

beforeEach(async () => {
  vi.resetModules();
  getWeeklyRecap.mockReset();
  store = await import("../../src/recap/recapStore");
});

describe("the recap store", () => {
  test("an open shows loading, never the week a previous open fetched", async () => {
    getWeeklyRecap.mockResolvedValueOnce(week("2026-11-23"));
    store.openRecap();
    await vi.waitFor(() => expect(store.getRecap().status).toBe("ready"));
    store.closeRecap();
    getWeeklyRecap.mockReturnValueOnce(new Promise(() => {}));
    // Every state the sheet could render while opening.
    const seen: string[] = [];
    const stop = store.subscribeRecap(() => seen.push(`${store.getRecap().open}:${store.getRecap().status}`));
    store.openRecap();
    stop();
    expect(seen).toEqual(["false:loading", "true:loading"]);
  });

  test("the newest load wins", async () => {
    const older = deferred();
    const newer = deferred();
    getWeeklyRecap.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const a = store.loadRecap();
    const b = store.loadRecap();
    newer.resolve(week("new"));
    await b;
    older.resolve(week("old"));
    await a;
    expect(store.getRecap()).toMatchObject({ status: "ready", recap: { week_start: "new" } });
  });

  test("a failed load shows the error; Try again loads it", async () => {
    getWeeklyRecap.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(week("ok"));
    await store.loadRecap();
    expect(store.getRecap().status).toBe("error");
    await store.loadRecap();
    expect(store.getRecap()).toMatchObject({ status: "ready", recap: { week_start: "ok" } });
  });
});
