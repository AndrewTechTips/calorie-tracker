// The scan review form's state (src/log/scanReviewStore.ts), with no DOM:
// what a result seeds, how it is trusted, what an edit changes, and what a
// fresh sheet resets.
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => (k === "ingredients.unnamed" ? "Ingredient" : k), translate: (k: string) => (k === "ingredients.unnamed" ? "Ingredient" : k) }));

import {
  getReview,
  populateReview,
  resetReview,
  reviewIngredients,
  setReviewCached,
  setReviewContext,
  setReviewFavoriteType,
  setReviewName,
  setReviewSaveFavorite,
  setReviewWorkoutTag,
  subscribeReview,
} from "../../src/log/scanReviewStore";

const GENERIC = "generic note";
const row = (food_name: string, macro_source: string | null, over = {}) => ({ food_name, weight_g: 100, calories: 100, protein: 5, carbs: 10, fats: 3, fiber: 1, macro_source, ...over });
const result = (over = {}) => ({ food_name: "Dinner", weight_g: 200, calories: 300, protein: 20, carbs: 30, fats: 10, fiber: 3, confidence_note: null, ingredients: [row("Rice", "usda"), row("Stew", "ai_estimate")], ...over });

beforeEach(() => resetReview());

describe("a result", () => {
  test("seeds the name and the rows, and is announced", () => {
    const fn = vi.fn();
    const off = subscribeReview(fn);
    populateReview(result(), { genericNote: GENERIC });
    off();
    expect(fn).toHaveBeenCalled();
    expect(getReview().name).toBe("Dinner");
    expect(reviewIngredients.getIngredients().map((i) => i.food_name)).toEqual(["Rice", "Stew"]);
  });

  test("with no breakdown becomes one row of its own totals", () => {
    populateReview(result({ ingredients: [] }));
    expect(reviewIngredients.getIngredients()).toEqual([expect.objectContaining({ food_name: "Dinner", calories: 300, weight_g: 200 })]);
  });

  test("an AI result gets its tier, and the generic note only when it is not database verified and the model said nothing", () => {
    populateReview(result(), { genericNote: GENERIC });
    expect(getReview()).toMatchObject({ tier: "mixed", note: GENERIC, isProduct: false });
    populateReview(result({ ingredients: [row("Rice", "usda")] }), { genericNote: GENERIC });
    expect(getReview()).toMatchObject({ tier: "db-verified", note: null });
    populateReview(result({ confidence_note: "Hard to tell the sauce" }), { genericNote: GENERIC });
    expect(getReview()).toMatchObject({ tier: "uncertain", note: "Hard to tell the sauce" });
  });

  test("a product is verified whatever its note says, shows only its own note, and its brand and photo", () => {
    populateReview(result({ confidence_note: "rough estimate", brand: "Olympus", image_url: "https://x/y.jpg" }), { isProduct: true, genericNote: GENERIC });
    expect(getReview()).toMatchObject({ tier: "verified", note: "rough estimate", brand: "Olympus", imageUrl: "https://x/y.jpg" });
    populateReview(result(), { isProduct: true, genericNote: GENERIC });
    expect(getReview()).toMatchObject({ tier: "verified", note: null, brand: null, imageUrl: null });
  });

  test("a new result clears the last one's cache mark and correction, and keeps the user's choices and the sheet's context", () => {
    populateReview(result());
    setReviewCached(true);
    setReviewName("Dinner, small");
    setReviewWorkoutTag("post_workout");
    setReviewSaveFavorite(true);
    setReviewFavoriteType("product");
    setReviewContext({ appending: true, targetDate: "2026-12-07" });
    const before = getReview().session;
    populateReview(result({ food_name: "Lunch" }));
    expect(getReview()).toMatchObject({
      name: "Lunch",
      cached: false,
      corrected: false,
      workoutTag: "post_workout",
      saveFavorite: true,
      favoriteType: "product",
      appending: true,
      targetDate: "2026-12-07",
    });
    expect(getReview().session).toBe(before + 1);
  });
});

describe("an edit", () => {
  test.each([
    ["a new name", () => setReviewName("Supper")],
    ["a new weight", () => reviewIngredients.setWeight(0, 150)],
    ["a new figure", () => reviewIngredients.setMacro(1, "protein", 12)],
    ["a row taken out", () => reviewIngredients.remove(1)],
    ["a row copied", () => reviewIngredients.duplicate(0)],
    ["a row added", () => reviewIngredients.add()],
  ])("%s makes an AI result the user's own", (_what, edit) => {
    populateReview(result());
    expect(getReview().corrected).toBe(false);
    edit();
    expect(getReview().corrected).toBe(true);
  });

  test("is said once", () => {
    populateReview(result());
    reviewIngredients.setWeight(0, 150);
    const fn = vi.fn();
    const off = subscribeReview(fn);
    reviewIngredients.setWeight(0, 160);
    off();
    expect(fn).not.toHaveBeenCalled();
  });

  test("is not opening a row, nor its label tool", () => {
    populateReview(result());
    reviewIngredients.toggleExpanded(0);
    reviewIngredients.toggleScale(0);
    reviewIngredients.toggleScale(0);
    reviewIngredients.toggleExpanded(0);
    expect(getReview().corrected).toBe(false);
  });

  test("leaves a product's verified match alone", () => {
    populateReview(result(), { isProduct: true });
    reviewIngredients.setWeight(0, 150);
    expect(getReview().corrected).toBe(false);
  });
});

test("a fresh sheet is back to every default, rows included", () => {
  populateReview(result({ brand: "B" }), { isProduct: true });
  setReviewCached(true);
  setReviewWorkoutTag("pre_workout");
  setReviewSaveFavorite(true);
  setReviewFavoriteType("product");
  setReviewContext({ appending: true, targetDate: "2026-12-07" });
  resetReview();
  expect(getReview()).toMatchObject({
    name: "",
    tier: "db-verified",
    isProduct: false,
    note: null,
    corrected: false,
    cached: false,
    brand: null,
    imageUrl: null,
    workoutTag: "regular",
    saveFavorite: false,
    favoriteType: "meal",
    appending: false,
    targetDate: null,
  });
  expect(reviewIngredients.getSnapshot().rows).toHaveLength(1);
});
