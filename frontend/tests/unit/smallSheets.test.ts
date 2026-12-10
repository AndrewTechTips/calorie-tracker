import { describe, expect, it } from "vitest";
import { oneServing, servingsIn } from "../../src/log/servings";
import type { SavedMeal } from "../../src/pantry/pantryModel";

const meal = (over: Partial<SavedMeal> = {}) =>
  ({ id: "m", name: "Prep", weight_g: 1000, calories: 1001, protein: 100, carbs: 50, fats: 33, fiber: 7, sugar: 9, sodium: 1000, type: "meal", servings: 1, ingredients: [{ food_name: "x" }], ...over }) as unknown as SavedMeal;

describe("what a saved meal logs", () => {
  it("is all of it when it is one serving, breakdown included", () => {
    expect(oneServing(meal())).toMatchObject({ food_name: "Prep", weight_g: 1000, calories: 1001, sugar: 9, sodium: 1000, source: "saved_meal" });
    expect(oneServing(meal()).ingredients).toHaveLength(1);
  });
  it("is one of several, every figure, without the batch's breakdown", () => {
    const one = oneServing(meal({ servings: 3 }));
    expect(one).toMatchObject({ weight_g: 333.3, calories: 334, protein: 33.3, carbs: 16.7, fats: 11, fiber: 2.3, sugar: 3, sodium: 333.3 });
    expect(one.ingredients).toBeUndefined();
  });
  it("leaves unsaid what the meal does not say", () => {
    expect(oneServing(meal({ servings: 2, fiber: undefined, sugar: undefined })).fiber).toBeUndefined();
  });
  it("takes a meal with no servings as one", () => {
    expect(servingsIn(meal({ servings: 0 }))).toBe(1);
    expect(servingsIn(meal({ servings: undefined }))).toBe(1);
  });
});
