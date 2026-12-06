// The Pantry store (UPGRADE_PLAN.md 3.5a): the order is held until the screen
// is entered again, the filters toggle, a +kcal chip belongs to its tap, and
// a sign-out leaves nothing of the account behind.
import { beforeEach, describe, expect, test, vi } from "vitest";

type Store = typeof import("../../src/pantry/pantryStore");
let store: Store;

beforeEach(async () => {
  vi.resetModules();
  store = await import("../../src/pantry/pantryStore");
});

const snap = (...ids: string[]) => ({ ids, bands: new Map(), grouped: false });

describe("the pantry store", () => {
  test("the order is taken once and held, retaken after an entry, and retaken while empty", () => {
    const take = vi.fn().mockReturnValueOnce(snap()).mockReturnValueOnce(snap("a")).mockReturnValueOnce(snap("b"));
    expect(store.heldOrder(take).ids).toEqual([]);
    expect(store.heldOrder(take).ids).toEqual(["a"]);
    expect(store.heldOrder(take).ids).toEqual(["a"]);
    expect(take).toHaveBeenCalledTimes(2);
    store.refreshPantryOrder();
    expect(store.heldOrder(take).ids).toEqual(["b"]);
  });

  test("an entry bumps the epoch; a publish bumps the version", () => {
    const { orderEpoch, version } = store.getPantry();
    store.refreshPantryOrder();
    store.publishPantry({ savedMeals: [], logs: [], customFoods: [] });
    expect(store.getPantry()).toMatchObject({ orderEpoch: orderEpoch + 1, version: version + 1 });
  });

  test("filters toggle, as a new set each time", () => {
    const before = store.getPantry().filters;
    store.toggleFilter("meal");
    store.toggleFilter("custom");
    expect([...store.getPantry().filters]).toEqual(["meal", "custom"]);
    expect(store.getPantry().filters).not.toBe(before);
    store.toggleFilter("meal");
    expect([...store.getPantry().filters]).toEqual(["custom"]);
  });

  test("a +kcal chip is removed only by its own tap's end", () => {
    store.addPop("m1", 400);
    const first = store.getPantry().pops.get("m1")?.key as number;
    store.addPop("m1", 400);
    store.removePop("m1", first);
    expect(store.getPantry().pops.get("m1")?.key).toBe(first + 1);
    store.removePop("m1", first + 1);
    expect(store.getPantry().pops.size).toBe(0);
  });

  test("sign-out forgets the library, the filters, the sheets and the order", () => {
    store.publishPantry({ savedMeals: [{ id: "m" } as never], logs: [], customFoods: [] });
    store.toggleFilter("product");
    store.openItem("meal", "m");
    store.openInfo();
    store.addPop("m", 1);
    const take = vi.fn(() => snap("m"));
    store.heldOrder(take);
    store.resetPantry();
    expect(store.getPantry()).toMatchObject({ savedMeals: [], item: null, infoOpen: false });
    expect(store.getPantry().filters.size).toBe(0);
    expect(store.getPantry().pops.size).toBe(0);
    store.heldOrder(take);
    expect(take).toHaveBeenCalledTimes(2);
  });

  test("hooks default to doing nothing and can be replaced in part", () => {
    expect(store.pantryHooks().logMeal({} as never)).toBeNull();
    const back = vi.fn();
    store.setPantryHooks({ back });
    store.pantryHooks().back();
    expect(back).toHaveBeenCalled();
    expect(store.pantryHooks().logMeal({} as never)).toBeNull();
  });
});
