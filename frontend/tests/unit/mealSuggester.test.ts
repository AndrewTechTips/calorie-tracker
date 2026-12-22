// The meal suggester's portion maths and state (UPGRADE_PLAN.md 3.6b).
import { beforeEach, describe, expect, test, vi } from "vitest";

const { api, showToast } = vi.hoisted(() => ({ api: { suggestMeals: vi.fn() }, showToast: vi.fn() }));
vi.mock("../../src/api/api", () => ({ api }));
vi.mock("../../src/components/toast", () => ({ showToast }));
vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => k, translate: (k: string) => k }));
vi.mock("../../src/log/ingredientsModel", () => ({
  computeAggregate: (ings: { [k: string]: number }[]) => {
    const sum = (f: string) => ings.reduce((t, i) => t + (Number(i[f]) || 0), 0);
    return { weight_g: sum("weight_g"), calories: Math.round(sum("calories")), protein: sum("protein"), carbs: sum("carbs"), fats: sum("fats"), fiber: sum("fiber"), sugar: sum("sugar"), sodium: Math.round(sum("sodium")) };
  },
}));

import { loggedSuggestion, normalizeIngredients, scaledIngredient } from "../../src/coach/suggesterMath";

const ing = (food_name: string, weight_g: number, calories: number) => ({ food_name, weight_g, calories, protein: 10, carbs: 20, fats: 5, fiber: 2, sugar: 3, sodium: 100 }) as never;
const sugg = (over = {}) => ({ name: "Bowl", note: "", weight_g: 300, calories: 500, protein: 30, carbs: 50, fats: 10, fiber: 4, sugar: 6, sodium: 200, ingredients: null, ...over }) as never;

describe("portion maths", () => {
  test("no breakdown is one ingredient of itself", () => {
    expect(normalizeIngredients(sugg())).toEqual([{ food_name: "Bowl", weight_g: 300, calories: 500, protein: 30, carbs: 50, fats: 10, fiber: 4, sugar: 6, sodium: 200 }]);
    const withIngs = sugg({ ingredients: [ing("A", 100, 100)] });
    expect(normalizeIngredients(withIngs)).toHaveLength(1);
  });
  test("scales by weight; no weight (or none to scale from) is all zero", () => {
    expect(scaledIngredient(ing("A", 100, 200), 50)).toMatchObject({ weight_g: 50, calories: 100, protein: 5 });
    expect(scaledIngredient(ing("A", 100, 200), 0)).toMatchObject({ weight_g: 0, calories: 0, sodium: 0 });
    expect(scaledIngredient(ing("A", 100, 200), Number.NaN)).toMatchObject({ weight_g: 0, calories: 0 });
    expect(scaledIngredient(ing("A", 0, 200), 50)).toMatchObject({ weight_g: 50, calories: 0 });
  });
  test("logging drops zeroed rows and sums the rest; nothing weighed is null", () => {
    const ings = [ing("A", 100, 200), ing("B", 100, 100)];
    const out = loggedSuggestion(sugg(), ings, [50, 0]);
    expect(out).toMatchObject({ name: "Bowl", calories: 100, weight_g: 50 });
    expect(out?.ingredients.map((i) => i.food_name)).toEqual(["A"]);
    expect(loggedSuggestion(sugg(), ings, [0, 0])).toBeNull();
  });
});

describe("the suggester's state", () => {
  type S = typeof import("../../src/coach/suggesterStore");
  let s: S;
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    api.suggestMeals.mockReset();
    showToast.mockReset();
    s = await import("../../src/coach/suggesterStore");
  });
  const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };

  test("filters go in their fixed order; a result cools the button down; a failure does not", async () => {
    s.toggleFilter("fast_prep");
    s.toggleFilter("high_protein");
    api.suggestMeals.mockResolvedValueOnce({ suggestions: [sugg()] });
    await s.fetchSuggestions();
    expect(api.suggestMeals).toHaveBeenCalledWith(["high_protein", "fast_prep"]);
    expect(s.getSuggester()).toMatchObject({ status: "ready", coolingDown: true });
    expect(s.getSuggester().cards[0]?.edits).toEqual([null]);
    await s.fetchSuggestions();
    expect(api.suggestMeals).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(s.RESULT_COOLDOWN_MS);
    expect(s.getSuggester().coolingDown).toBe(false);
    api.suggestMeals.mockRejectedValueOnce({ status: 503, message: "busy" });
    await s.fetchSuggestions();
    expect(s.getSuggester()).toMatchObject({ status: "error", error: "busy", coolingDown: false });
    api.suggestMeals.mockRejectedValueOnce(new Error(""));
    await s.fetchSuggestions();
    expect(s.getSuggester().error).toBe("mealSuggester.errorGeneric");
  });

  test("a closed day blocks the request and the open, with a toast", async () => {
    s.setDayLocked(true);
    expect(s.openSuggester()).toBe(false);
    await s.fetchSuggestions();
    expect(api.suggestMeals).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("day.addBlockedToast", "error");
  });

  test("weights: untouched is the exact suggestion, typed is what counts", async () => {
    api.suggestMeals.mockResolvedValueOnce({ suggestions: [sugg({ ingredients: [ing("A", 150.4, 1), ing("B", 10, 1)] })] });
    await s.fetchSuggestions();
    s.setWeight(0, 1, "");
    const card = s.getSuggester().cards[0];
    if (!card) throw new Error("no card");
    expect(s.weightsOf(card)).toEqual([150.4, 0]);
    s.setWeight(0, 0, "90");
    expect(s.weightsOf(s.getSuggester().cards[0] as never)).toEqual([90, 0]);
  });

  test("sign-out: a request in flight lands nowhere and nothing stays", async () => {
    let answer: (v: unknown) => void = () => {};
    api.suggestMeals.mockReturnValueOnce(new Promise((r) => (answer = r)));
    s.toggleFilter("budget");
    s.setRemaining({ remainingCalories: 900 });
    const done = s.fetchSuggestions();
    s.resetSuggester();
    answer({ suggestions: [sugg()] });
    await done;
    await flush();
    expect(s.getSuggester()).toMatchObject({ status: "idle", cards: [], remaining: { remainingCalories: 0 } });
    expect(s.getSuggester().filters.size).toBe(0);
  });
});
