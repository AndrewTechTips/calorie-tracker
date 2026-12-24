// @vitest-environment jsdom
// Which foods "Log again" offers, and in what order.
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { SavedMeal } from "../../src/data/appState";
import type { FoodLog } from "../../src/log/foodLogs";

const h = vi.hoisted(() => ({ uses: {} as Record<string, { count: number; atThisTime: number }>, view: "dashboard" }));
vi.mock("../../src/pantry/savedMealStats", () => ({ usesOf: (id: string) => h.uses[id] ?? { count: 0, atThisTime: 0 } }));
vi.mock("../../src/pantry/savedMealPhotos", () => ({ savedMealPhotoUrl: () => undefined }));
vi.mock("../../src/log/scanThumbs", () => ({ getScanThumbnailUrl: (id: string) => (id === "with-photo" ? "blob:p" : undefined), onThumbnailsChanged: () => {} }));
vi.mock("../../src/shell/views", () => ({ getView: () => h.view, subscribeView: () => () => {} }));

import { getLogAgain, paintLogAgain, rank, resetLogAgain } from "../../src/dashboard/logAgain";
import { resetState, state } from "../../src/data/appState";

const NOW = new Date(2026, 11, 24, 8, 30);
const TODAY = "2026-12-24";
let n = 0;
const log = (name: string, daysAgo: number, hour: number, more: Partial<FoodLog> = {}): FoodLog => {
  const at = new Date(2026, 11, 24 - daysAgo, hour, 15);
  const date = `2026-12-${String(24 - daysAgo).padStart(2, "0")}`;
  return { id: `l${++n}`, food_name: name, weight_g: 100, calories: 200, protein: 10, carbs: 20, fats: 5, log_date: date, logged_at: at.toISOString(), source: "ai", ...more };
};
const meal = (id: string, name: string, more: Partial<SavedMeal> = {}) =>
  ({ id, name, weight_g: 300, calories: 600, protein: 40, carbs: 60, fats: 20, fiber: 5, sugar: 0, sodium: 0, servings: 1, type: "meal", ...more }) as SavedMeal;
const names = (logs: FoodLog[], meals: SavedMeal[] = [], now = NOW) => rank(logs, meals, TODAY, now);

beforeEach(() => {
  h.uses = {};
  h.view = "dashboard";
  resetState();
  resetLogAgain();
});

describe("the order", () => {
  test("nothing logged and nothing saved: nothing to offer", () => {
    expect(names([])).toEqual([]);
  });
  test("breakfast in the morning, dinner in the evening", () => {
    const logs = [log("Soup", 1, 19), log("Oats", 1, 8), log("Soup", 2, 20), log("Oats", 2, 9)];
    expect(names(logs)).toEqual(["food:oats", "food:soup"]);
    expect(names(logs, [], new Date(2026, 11, 24, 19, 0))).toEqual(["food:soup", "food:oats"]);
  });
  test("midnight is one hour from eleven, not twenty-three", () => {
    const logs = [log("Lunch", 1, 13), log("Late yogurt", 2, 23)];
    expect(names(logs, [], new Date(2026, 11, 24, 0, 30))[0]).toBe("food:late yogurt");
  });
  test("more often comes first", () => {
    expect(names([log("Eggs", 1, 8), log("Oats", 1, 8), log("Oats", 2, 8)])[0]).toBe("food:oats");
  });
  test("just eaten goes last, and stays", () => {
    const logs = [log("Oats", 0, 8), log("Oats", 1, 8), log("Oats", 2, 8), log("Pizza", 3, 20)];
    expect(names(logs)).toEqual(["food:pizza", "food:oats"]);
  });
  test("logged for the first time today is not a habit; twice today is", () => {
    expect(names([log("Oats", 0, 7)])).toEqual([]);
    expect(names([log("Coffee", 0, 7), log("Coffee", 0, 8)])).toEqual(["food:coffee"]);
  });
  test("one entry a food, whatever its capitals and accents", () => {
    expect(names([log("Brânză  de vaci", 1, 8), log("branza de vaci", 2, 8)])).toEqual(["food:branza de vaci"]);
  });
  test("an entry of a saved meal, by its link or its name, is that meal", () => {
    const meals = [meal("m1", "My oats"), meal("m2", "Shake")];
    expect(names([log("Renamed since", 1, 8, { saved_meal_id: "m1" }), log("shake", 2, 20)], meals)).toEqual(["meal:m1", "meal:m2"]);
    // The meal is gone: the food itself is still offered.
    expect(names([log("Old meal", 1, 8, { saved_meal_id: "gone" })], meals)[0]).toBe("food:old meal");
  });
  test("a saved meal's own count reaches further back than the week", () => {
    h.uses = { m1: { count: 20, atThisTime: 18 } };
    expect(names([log("Eggs", 1, 8)], [meal("m2", "Never used"), meal("m1", "Shake")])).toEqual(["meal:m1", "food:eggs", "meal:m2"]);
  });
  test("added to a past day afterwards: the hour says nothing", () => {
    const backfilled = log("Dinner", 2, 20, { logged_at: new Date(2026, 11, 23, 8, 30).toISOString() });
    expect(names([backfilled, log("Eggs", 3, 9)])).toEqual(["food:eggs", "food:dinner"]);
  });
  test("eight at most", () => {
    expect(names(Array.from({ length: 12 }, (_, i) => log(`Food ${i}`, 1, 8)))).toHaveLength(8);
  });
});

describe("the row", () => {
  const shown = () => getLogAgain().map((i) => i.name);
  const open = (logs: FoodLog[], meals: SavedMeal[] = []) => {
    Object.assign(state, { logs, savedMeals: meals, dayState: { date: TODAY, ended: false } });
    paintLogAgain();
  };
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    return () => vi.useRealTimers();
  });

  test("keeps its order while it is on screen, and takes the new one behind another", () => {
    const logs = [log("Oats", 1, 8), log("Oats", 2, 8), log("Eggs", 1, 8)];
    open(logs);
    expect(shown()).toEqual(["Oats", "Eggs"]);
    state.logs = [log("Oats", 0, 8), ...logs];
    paintLogAgain();
    expect(shown()).toEqual(["Oats", "Eggs"]);
    h.view = "progress";
    paintLogAgain();
    h.view = "dashboard";
    expect(shown()).toEqual(["Eggs", "Oats"]);
  });
  test("a meal deleted leaves it, one renamed says so", () => {
    open([], [meal("m1", "Shake"), meal("m2", "Oats")]);
    state.savedMeals = [meal("m2", "Oats with milk")];
    paintLogAgain();
    expect(shown()).toEqual(["Oats with milk"]);
  });
  test("a recipe is offered by the portion, which is what a tap logs", () => {
    open([], [meal("m1", "Chilli", { servings: 4, calories: 1800 })]);
    expect(getLogAgain()[0]).toMatchObject({ calories: 450, macros: { protein: 10 } });
  });
  test("the newest portion, and the photo of any of them", () => {
    open([log("Pasta", 1, 8, { calories: 510 }), log("Pasta", 2, 8, { calories: 700, id: "with-photo" })]);
    expect(getLogAgain()).toMatchObject([{ name: "Pasta", calories: 510, photo: "blob:p" }]);
  });
  test("an ended day takes nothing, so nothing is offered", () => {
    open([log("Oats", 1, 8)]);
    state.dayState = { ...state.dayState, date: TODAY, ended: true } as typeof state.dayState;
    paintLogAgain();
    expect(shown()).toEqual([]);
  });
  test("nothing of the account that signed out", () => {
    open([log("Oats", 1, 8)]);
    resetLogAgain();
    expect(shown()).toEqual([]);
  });
});
