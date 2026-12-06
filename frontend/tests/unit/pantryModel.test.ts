// The Pantry's order (UPGRADE_PLAN.md 3.5a): ranked by use, held while the
// screen is open, banded once the library has earned it, closed by last
// month's rotation, and the right empty line for each empty case.
import { describe, expect, test } from "vitest";
import {
  type Band,
  emptyTextKey,
  logFrequency,
  newSavedType,
  type PantryFilter,
  type PantryStats,
  pantryItems,
  type Rotation,
  type SavedMeal,
  takeSnapshot,
} from "../../src/pantry/pantryModel";

const meal = (id: string, name = id, type = "meal") => ({ id, name, type, servings: 1, calories: 100, protein: 1, carbs: 1, fats: 1, fiber: 0, weight_g: 100 }) as unknown as SavedMeal;
const food = (id: string) => ({ id, display_name: id }) as never;
const log = (name: string, source = "saved_meal") => ({ food_name: name, source });

function stats({ counts = {}, bands = {}, group = false, rotation = null }: { counts?: Record<string, number>; bands?: Record<string, Band>; group?: boolean; rotation?: Rotation | null } = {}): PantryStats {
  return {
    logCountFor: (id) => counts[id] ?? 0,
    wearTier: (n) => (n >= 25 ? 3 : n >= 10 ? 2 : n ? 1 : 0),
    bandFor: (id) => bands[id] ?? "anytime",
    shouldGroupIntoBands: () => group,
    monthlyRotation: () => rotation,
  };
}
const filters = (...f: PantryFilter[]) => new Set(f);
const ids = (items: { id: string }[]) => items.map((i) => i.id);

describe("ranking", () => {
  test("the tally first, then how often the name is in the log window, then saved order", () => {
    const meals = [meal("a"), meal("b"), meal("c"), meal("d")];
    const logs = [log("c"), log("c"), log("d"), log("b", "manual"), log("b", "manual")];
    const snap = takeSnapshot(meals, logs, stats({ counts: { d: 1 } }));
    expect(snap.ids).toEqual(["d", "c", "a", "b"]);
  });

  test("logFrequency counts saved-meal logs only", () => {
    expect([...logFrequency([log("x"), log("x"), log("y", "scan")])]).toEqual([["x", 2]]);
  });

  test("the held order wins over the live tally; a meal saved since goes on top", () => {
    const meals = [meal("a"), meal("b")];
    const snapshot = takeSnapshot(meals, [], stats());
    const s = stats({ counts: { b: 9 } });
    expect(ids(pantryItems({ savedMeals: [...meals, meal("new")], customFoods: [], filters: filters(), snapshot, stats: s }))).toEqual(["new", "a", "b"]);
  });

  test("counts and wear are live, on the card where it is", () => {
    const meals = [meal("a")];
    const snapshot = takeSnapshot(meals, [], stats());
    const [item] = pantryItems({ savedMeals: meals, customFoods: [], filters: filters(), snapshot, stats: stats({ counts: { a: 12 } }) });
    expect(item).toMatchObject({ kind: "meal", count: 12, wear: 2 });
  });
});

describe("filters", () => {
  const meals = [meal("m"), meal("p", "p", "product"), { ...meal("u"), type: undefined } as unknown as SavedMeal];
  const snapshot = takeSnapshot(meals, [], stats());
  const run = (f: Set<PantryFilter>) => ids(pantryItems({ savedMeals: meals, customFoods: [food("c")], filters: f, snapshot, stats: stats() }));
  test("none is everything, meals then My Foods", () => expect(run(filters())).toEqual(["m", "p", "u", "c"]));
  test("a meal with no type counts as a meal", () => expect(run(filters("meal"))).toEqual(["m", "u"]));
  test("they add up", () => expect(run(filters("product", "custom"))).toEqual(["p", "c"]));
  test("My Foods alone", () => expect(run(filters("custom"))).toEqual(["c"]));
});

describe("bands", () => {
  const meals = [meal("a"), meal("b"), meal("c"), meal("d")];
  test("not until the library earns them", () => {
    const snapshot = takeSnapshot(meals, [], stats({ bands: { a: "morning" } }));
    expect(pantryItems({ savedMeals: meals, customFoods: [], filters: filters(), snapshot, stats: stats() }).some((i) => i.kind === "band")).toBe(false);
  });
  test("chronological with Anytime last; each header counts its run; bands are held too", () => {
    const s = stats({ bands: { a: "evening", b: "morning", c: "anytime", d: "morning" }, group: true });
    const snapshot = takeSnapshot(meals, [], s);
    // b crosses into Middays live: it stays in Mornings until the next entry.
    const live = stats({ bands: { a: "evening", b: "midday", c: "anytime", d: "morning" }, group: true });
    const out = pantryItems({ savedMeals: meals, customFoods: [food("x")], filters: filters(), snapshot, stats: live });
    expect(out.map((i) => (i.kind === "band" ? `${i.band}:${i.size}` : i.id))).toEqual(["morning:2", "b", "d", "evening:1", "a", "anytime:1", "c", "x"]);
  });
  test("a meal saved since falls in its live band", () => {
    const s = stats({ bands: { a: "morning" }, group: true });
    const snapshot = takeSnapshot([meal("a")], [], s);
    const out = pantryItems({ savedMeals: [meal("a"), meal("n")], customFoods: [], filters: filters(), snapshot, stats: stats({ bands: { n: "evening" } }) });
    expect(out.map((i) => i.id)).toEqual(["band:morning", "a", "band:evening", "n"]);
  });
});

describe("the rotation note", () => {
  const rotation: Rotation = { monthKey: "2026-11", year: 2026, monthIndex: 10, mealCount: 2, topMealId: "a", topCount: 6 };
  const meals = [meal("a"), meal("b")];
  const snapshot = takeSnapshot(meals, [], stats());
  test("closes the whole library", () => {
    const out = pantryItems({ savedMeals: meals, customFoods: [food("c")], filters: filters(), snapshot, stats: stats({ rotation }) });
    expect(out.at(-1)).toMatchObject({ kind: "rotation", id: "rotation:2026-11", topMeal: { id: "a" } });
  });
  test("not under a filter, and never naming a deleted meal", () => {
    expect(pantryItems({ savedMeals: meals, customFoods: [], filters: filters("meal"), snapshot, stats: stats({ rotation }) }).some((i) => i.kind === "rotation")).toBe(false);
    expect(pantryItems({ savedMeals: [meal("b")], customFoods: [], filters: filters(), snapshot, stats: stats({ rotation }) }).some((i) => i.kind === "rotation")).toBe(false);
  });
});

describe("the empty line and + New", () => {
  test("which empty line", () => {
    expect(emptyTextKey(filters())).toBe("saved.empty");
    expect(emptyTextKey(filters("custom"))).toBe("saved.customEmpty");
    expect(emptyTextKey(filters("product"))).toBe("saved.emptyFiltered");
    expect(emptyTextKey(filters("custom", "meal"))).toBe("saved.emptyFiltered");
  });
  test("+ New makes a product only when Products is the one filter", () => {
    expect(newSavedType(filters("product"))).toBe("product");
    expect(newSavedType(filters())).toBe("meal");
    expect(newSavedType(filters("product", "meal"))).toBe("meal");
    expect(newSavedType(filters("custom"))).toBe("meal");
  });
});
