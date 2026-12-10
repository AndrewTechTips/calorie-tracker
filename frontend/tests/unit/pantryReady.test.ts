// Ready now's ranking and the recipe builder's sums (UPGRADE_PLAN.md 3.5b).
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { SavedMeal } from "../../src/pantry/pantryModel";
import { perServing, suggestFoods } from "../../src/pantry/readyNow";
import { canSaveRecipe, recipePayload, recipeTotals, servingsOf } from "../../src/pantry/recipe";

const meal = (id: string, calories: number, protein: number, over: Partial<SavedMeal> = {}) =>
  ({ id, name: id, calories, protein, carbs: 30, fats: 10, fiber: 2, weight_g: 200, servings: 1, type: "meal", ...over }) as SavedMeal;
const left = (calories: number, protein = 150, carbs = 240, fats = 70) => ({ calories, protein, carbs, fats });
const ids = (r: ReturnType<typeof suggestFoods>) => r.items.map((i) => i.meal.id);

describe("Ready now", () => {
  test("why it is empty", () => {
    expect(suggestFoods(left(500), []).emptyReason).toBe("noSavedMeals");
    expect(suggestFoods(left(0), [meal("a", 100, 1)]).emptyReason).toBe("budgetSpent");
    expect(suggestFoods(null, [meal("a", 100, 1)]).emptyReason).toBe("budgetSpent");
    expect(suggestFoods(left(100), [meal("a", 121, 1)]).emptyReason).toBe("nothingFits");
  });

  test("up to 20% over what is left is close enough; zero-calorie meals never", () => {
    expect(ids(suggestFoods(left(100), [meal("in", 120, 1), meal("out", 121, 1), meal("zero", 0, 0)]))).toEqual(["in"]);
  });

  test("while protein is the gap, the most protein first, three at most", () => {
    const r = suggestFoods(left(2000), [meal("a", 300, 10), meal("b", 300, 40), meal("c", 300, 20), meal("d", 300, 30)]);
    expect(ids(r)).toEqual(["b", "d", "c"]);
    expect(r.items[0]?.reason).toEqual({ key: "suggestions.reasonProtein", vars: { grams: 40 } });
  });

  test("the protein reason never claims more than is left", () => {
    expect(suggestFoods(left(2000, 20), [meal("a", 300, 45)]).items[0]?.reason).toEqual({ key: "suggestions.reasonProtein", vars: { grams: 20 } });
  });

  test("protein met (5g or less left): the biggest that fits, and the reason is calories", () => {
    const r = suggestFoods(left(1000, 5), [meal("s", 200, 50), meal("l", 900, 1)]);
    expect(ids(r)).toEqual(["l", "s"]);
    expect(r.items[0]?.reason).toEqual({ key: "suggestions.reasonFits", vars: { calories: 900 } });
  });

  test("blowing the carb or fat budget ranks after fitting it", () => {
    expect(ids(suggestFoods(left(2000), [meal("fat", 500, 90, { fats: 80 }), meal("carb", 500, 80, { carbs: 300 }), meal("ok", 500, 10)]))).toEqual([
      "ok",
      "fat",
      "carb",
    ]);
    // Nothing left of a macro: only a meal with none of it fits.
    expect(ids(suggestFoods(left(2000, 150, 0, 70), [meal("c", 500, 50), meal("none", 500, 10, { carbs: 0 })]))).toEqual(["none", "c"]);
  });

  test("a recipe is judged per serving, keeping its id and name", () => {
    const batch = meal("r", 2400, 160, { servings: 4, weight_g: 1600, name: "Prep" });
    expect(perServing(batch)).toMatchObject({ id: "r", name: "Prep", calories: 600, protein: 40, weight_g: 400, carbs: 7.5 });
    expect(perServing(meal("x", 1, 1))).toEqual(meal("x", 1, 1));
    expect(ids(suggestFoods(left(700), [batch]))).toEqual(["r"]);
  });
});

describe("the recipe builder", () => {
  const a = meal("a", 500.4, 10.26, { name: "Rice", sugar: 7, sodium: 1200 });
  const b = meal("b", 400, 45.12, { name: "Chicken", fiber: undefined as unknown as number });
  test("sums the batch", () => {
    const totals = recipeTotals([a, b]);
    expect(totals).toMatchObject({ weight_g: 400, carbs: 60, fats: 20, fiber: 2 });
    expect(totals.calories).toBeCloseTo(900.4, 9);
    expect(totals.protein).toBeCloseTo(55.38, 9);
  });
  test("two meals and a name", () => {
    expect(canSaveRecipe([a], "Bowl")).toBe(false);
    expect(canSaveRecipe([a, b], "  ")).toBe(false);
    expect(canSaveRecipe([a, b], "Bowl")).toBe(true);
  });
  test("servings are at least one", () => {
    expect(servingsOf("")).toBe(1);
    expect(servingsOf("0")).toBe(1);
    expect(servingsOf("abc")).toBe(1);
    expect(servingsOf("-2")).toBe(1);
    expect(servingsOf("3")).toBe(3);
  });
  test("the payload: rounded totals, one ingredient per meal, a meal with its servings", () => {
    expect(recipePayload([a, b], " Bowl ", "2")).toEqual({
      name: "Bowl",
      weight_g: 400,
      calories: 900,
      protein: 55.4,
      carbs: 60,
      fats: 20,
      fiber: 2,
      sugar: 7,
      sodium: 1200,
      ingredients: [
        { food_name: "Rice", weight_g: 200, calories: 500.4, protein: 10.26, carbs: 30, fats: 10, fiber: 2, sugar: 7, sodium: 1200 },
        { food_name: "Chicken", weight_g: 200, calories: 400, protein: 45.12, carbs: 30, fats: 10, fiber: 0, sugar: 0, sodium: 0 },
      ],
      type: "meal",
      servings: 2,
    });
  });
});

describe("the store's Ready now and recipe state", () => {
  type Store = typeof import("../../src/pantry/pantryStore");
  let store: Store;
  beforeEach(async () => {
    vi.resetModules();
    store = await import("../../src/pantry/pantryStore");
  });
  test("either half of the context keeps the other", () => {
    store.setReadyNowContext({ remaining: left(500), savedMeals: [meal("a", 1, 1)] });
    store.setReadyNowContext({ remaining: left(200) });
    expect(store.getPantry().ready.savedMeals.map((m) => m.id)).toEqual(["a"]);
    store.setReadyNowContext({ savedMeals: [] });
    expect(store.getPantry().ready.remaining?.calories).toBe(200);
    store.setReadyNowContext({ remaining: null });
    expect(store.getPantry().ready.remaining).toBeNull();
  });
  test("each recipe open is a new form; sign-out forgets Ready now and closes it", () => {
    store.openRecipe();
    const first = store.getPantry().recipeSession;
    store.closeRecipe();
    store.openRecipe();
    expect(store.getPantry().recipeSession).toBe(first + 1);
    store.setReadyNowContext({ remaining: left(1), savedMeals: [meal("a", 1, 1)] });
    store.resetPantry();
    expect(store.getPantry()).toMatchObject({ recipeOpen: false, ready: { remaining: null, savedMeals: [] } });
    expect(store.getPantry().recipeSession).toBe(first + 2);
  });
});
