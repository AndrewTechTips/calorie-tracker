// Discover's recipe catalog rules (src/discover/recipes.ts, UPGRADE_PLAN.md
// Phase 3.3b): which shelves show and in what order, one serving scaled, the
// shared catalog request and its offline fallback, and what a recipe log
// sends.
import { beforeEach, describe, expect, test, vi } from "vitest";

let language = "en";
const getRecipes = vi.fn();
const saveMeal = vi.fn();
const logSavedMeal = vi.fn();
const cached = new Map<string, unknown>();
const pulseRecipe = vi.fn();

vi.mock("../../js/i18n.js", () => ({ getLanguage: () => language, t: (k: string) => k }));
vi.mock("../../js/api.js", () => ({
  api: {
    getRecipes: (...args: unknown[]) => getRecipes(...args),
    saveMeal: (...args: unknown[]) => saveMeal(...args),
    logSavedMeal: (...args: unknown[]) => logSavedMeal(...args),
  },
}));
vi.mock("../../js/db.js", () => ({
  cacheDiscoverList: async (type: string, lang: string, list: unknown) => void cached.set(`${type}|${lang}`, list),
  getCachedDiscoverList: async (type: string, lang: string) => cached.get(`${type}|${lang}`) ?? null,
}));
vi.mock("../../js/petHud.js", () => ({ PetHud: { pulseRecipe: (name: string) => pulseRecipe(name) } }));

import {
  COLLECTIONS,
  getBaselineRecipes,
  MIN_SHELF_RECIPES,
  orderedCollections,
  persistRecipeLog,
  type Recipe,
  scaleServing,
  setRecipeHooks,
  shelvesFor,
} from "../../src/discover/recipes";

function recipe(id: string, extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    name: id,
    icon: "bowl",
    tags: [],
    calories: 500,
    protein: 20,
    carbs: 50,
    fats: 15,
    fiber: 5,
    prep_minutes: 30,
    weight_g: 350,
    servings: 1,
    ingredients: [],
    instructions: [],
    ...extra,
  };
}

const WEEK = 7 * 864e5;
const ids = (list: { id: string }[]) => list.map((c) => c.id);

describe("the shelves", () => {
  test("the goal's own collection leads, and the rest rotate one place a week", () => {
    const week0 = orderedCollections("cut", 0);
    expect(week0[0]?.id).toBe("cutting-board");
    expect(ids(week0).slice(1)).toEqual(["bunicas-kitchen", "fast-protein", "big-plates", "no-cook", "one-pan"]);
    expect(ids(orderedCollections("cut", WEEK)).slice(1)).toEqual(["fast-protein", "big-plates", "no-cook", "one-pan", "bunicas-kitchen"]);
    expect(orderedCollections("bulk", 0)[0]?.id).toBe("big-plates");
    expect(orderedCollections("maintain", 0)[0]?.id).toBe("bunicas-kitchen");
  });

  test("an unknown goal leads with maintain's, and every collection is always there once", () => {
    for (const goal of ["", "recomp", "constructor"]) {
      const order = ids(orderedCollections(goal, 3 * WEEK));
      expect(order[0]).toBe("bunicas-kitchen");
      expect([...order].sort()).toEqual(ids([...COLLECTIONS]).sort());
    }
  });

  test(`a collection needs ${MIN_SHELF_RECIPES} recipes to be a shelf`, () => {
    const romanian = ["a", "b", "c"].map((id) => recipe(id, { tags: ["romanian"] }));
    const bulk = ["d", "e"].map((id) => recipe(id, { tags: ["bulk"] }));
    const shelves = shelvesFor([...romanian, ...bulk], "maintain", 0);
    expect(shelves.map((s) => s.collection.id)).toEqual(["bunicas-kitchen"]);
    expect(ids(shelves[0]?.items ?? [])).toEqual(["a", "b", "c"]);
  });

  test("each collection's rule, at its edges", () => {
    const rule = (id: string) => COLLECTIONS.find((c) => c.id === id)?.match ?? (() => false);
    expect(rule("fast-protein")(recipe("x", { prep_minutes: 20, protein: 28 }))).toBe(true);
    expect(rule("fast-protein")(recipe("x", { prep_minutes: 21, protein: 28 }))).toBe(false);
    expect(rule("fast-protein")(recipe("x", { prep_minutes: 20, protein: 27.9 }))).toBe(false);
    expect(rule("cutting-board")(recipe("x", { tags: ["cut"] }))).toBe(true);
    expect(rule("cutting-board")(recipe("x", { calories: 330, protein: 22 }))).toBe(true);
    expect(rule("cutting-board")(recipe("x", { calories: 331, protein: 22 }))).toBe(false);
    expect(rule("no-cook")(recipe("x", { prep_minutes: 8 }))).toBe(true);
    expect(rule("no-cook")(recipe("x", { prep_minutes: 9 }))).toBe(false);
    expect(rule("one-pan")(recipe("x", { icon: "soup" }))).toBe(true);
    expect(rule("one-pan")(recipe("x", { icon: "salad" }))).toBe(false);
  });
});

describe("scaleServing", () => {
  test("scales one serving, whole calories and grams, macros to a tenth", () => {
    const r = recipe("x", { weight_g: 333, calories: 417, protein: 31.27, carbs: 12.04, fats: 9.95, fiber: 3.33 });
    expect(scaleServing(r, 1.5)).toEqual({ weight_g: 500, calories: 626, protein: 46.9, carbs: 18.1, fats: 14.9, fiber: 5 });
    expect(scaleServing(r, 1)).toEqual({ weight_g: 333, calories: 417, protein: 31.3, carbs: 12, fats: 10, fiber: 3.3 });
  });
  test("a recipe with no weight or fiber logs zero, not NaN", () => {
    const r = recipe("x", { weight_g: 0, fiber: 0 });
    expect(scaleServing(r, 2)).toMatchObject({ weight_g: 0, fiber: 0 });
  });
});

describe("the catalog request", () => {
  beforeEach(() => {
    getRecipes.mockReset();
    cached.clear();
  });

  test("is shared by every caller in a language, kept on the device, and asked again in a new language", async () => {
    language = "en";
    getRecipes.mockResolvedValue([recipe("en-1")]);
    const [a, b] = await Promise.all([getBaselineRecipes(), getBaselineRecipes()]);
    expect(a).toBe(b);
    await getBaselineRecipes();
    expect(getRecipes).toHaveBeenCalledTimes(1);
    expect(getRecipes).toHaveBeenCalledWith({ language: "en" });
    expect(cached.get("recipes|en")).toEqual([recipe("en-1")]);

    language = "ro";
    getRecipes.mockResolvedValue([recipe("ro-1")]);
    expect(ids(await getBaselineRecipes())).toEqual(["ro-1"]);
    expect(getRecipes).toHaveBeenLastCalledWith({ language: "ro" });
  });

  test("a failure answers from the device's copy, and the next call tries the network again", async () => {
    language = "de";
    cached.set("recipes|de", [recipe("old")]);
    getRecipes.mockRejectedValueOnce(new Error("offline"));
    expect(ids(await getBaselineRecipes())).toEqual(["old"]);
    getRecipes.mockResolvedValueOnce([recipe("fresh")]);
    expect(ids(await getBaselineRecipes())).toEqual(["fresh"]);
    expect(getRecipes).toHaveBeenCalledTimes(2);
  });

  test("a failure with no copy is thrown, and not kept", async () => {
    language = "fr";
    getRecipes.mockRejectedValueOnce(new Error("offline"));
    await expect(getBaselineRecipes()).rejects.toThrow("offline");
    getRecipes.mockResolvedValueOnce([recipe("later")]);
    expect(ids(await getBaselineRecipes())).toEqual(["later"]);
  });
});

describe("logging a recipe", () => {
  test("saves the portion as a meal, logs it as this recipe's cook, then lets Ollie and the app react", async () => {
    const order: string[] = [];
    saveMeal.mockImplementation(async () => {
      order.push("save");
      return { id: "meal-9" };
    });
    logSavedMeal.mockImplementation(async () => void order.push("log"));
    pulseRecipe.mockImplementation(() => void order.push("ollie"));
    setRecipeHooks({ afterLog: async () => void order.push("after"), openCookMode: vi.fn() });
    const portion = { weight_g: 300, calories: 420, protein: 30, carbs: 40, fats: 12, fiber: 4, sugar: 9, sodium: 500 };
    await persistRecipeLog(recipe("sarmale", { name: "Sarmale" }), portion);
    // Only what a saved meal stores: the editor's sugar and sodium stay out.
    expect(saveMeal).toHaveBeenCalledWith({ name: "Sarmale", weight_g: 300, calories: 420, protein: 30, carbs: 40, fats: 12, fiber: 4 });
    expect(logSavedMeal).toHaveBeenCalledWith("meal-9", "sarmale");
    expect(pulseRecipe).toHaveBeenCalledWith("Sarmale");
    expect(order).toEqual(["save", "log", "ollie", "after"]);
  });

  test("a failed save logs nothing and lets nothing react", async () => {
    saveMeal.mockReset().mockRejectedValue(new Error("nope"));
    logSavedMeal.mockReset();
    pulseRecipe.mockReset();
    const afterLog = vi.fn();
    setRecipeHooks({ afterLog, openCookMode: vi.fn() });
    await expect(persistRecipeLog(recipe("x"), scaleServing(recipe("x"), 1))).rejects.toThrow("nope");
    expect(logSavedMeal).not.toHaveBeenCalled();
    expect(pulseRecipe).not.toHaveBeenCalled();
    expect(afterLog).not.toHaveBeenCalled();
  });
});
