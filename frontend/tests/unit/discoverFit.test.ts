// The macro-fit engine behind Tonight's pick and the "More that fit" rail
// (src/discover/fit.ts, UPGRADE_PLAN.md Phase 3.3c): which recipes are
// candidates at all, how each part of the score moves, the ranking's
// tie-breaks, when a dessert may headline, and which "why" line wins.
import { describe, expect, test } from "vitest";
import {
  dailyJitter,
  type FitContext,
  fitComponents,
  fitReason,
  heroEligible,
  MEANINGFUL_PROTEIN_GAP_G,
  mealSlot,
  PICK_CANDIDATES,
  picksFor,
  RAIL_SIZE,
  railFor,
  rankRecipesByFit,
} from "../../src/discover/fit";
import type { Recipe } from "../../src/discover/recipes";

function recipe(id: string, extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    name: id,
    icon: "bowl",
    tags: [],
    calories: 400,
    protein: 20,
    carbs: 30,
    fats: 15,
    fiber: 5,
    prep_minutes: 25,
    weight_g: 350,
    servings: 1,
    ingredients: [],
    instructions: [],
    ...extra,
  };
}

function ctx(calories: number, protein: number, extra: Partial<FitContext> = {}): FitContext {
  return { remaining: { calories, protein }, goalType: "maintain", trainedToday: false, loggedToday: true, ...extra };
}

// Local times on one date; the jitter keys on the UTC date, which these share.
const EVENING = new Date(2026, 11, 3, 19, 0);
const MIDDAY = new Date(2026, 11, 3, 13, 0);
const MORNING = new Date(2026, 11, 3, 8, 0);
const fitOf = (r: Recipe, c: FitContext, now = EVENING) => fitComponents(r, c, now);
const jitterOf = (id: string, now = EVENING) => (dailyJitter(id, now) - 0.5) * 0.04;

describe("who is a candidate", () => {
  test("nothing without a context, with no calories left, or for a recipe with no calories", () => {
    expect(fitOf(recipe("a"), { ...ctx(500, 50), remaining: null })).toBeNull();
    expect(fitOf(recipe("a"), ctx(0, 50))).toBeNull();
    expect(fitOf(recipe("a"), ctx(-20, 50))).toBeNull();
    expect(fitOf(recipe("a", { calories: 0 }), ctx(500, 50))).toBeNull();
  });

  test("each goal has its own ceiling over what is left, and an unknown goal uses maintain's", () => {
    const at = (calories: number, goalType: string) => fitOf(recipe("a", { calories }), ctx(1000, 50, { goalType }));
    expect(at(1050, "cut")).not.toBeNull();
    expect(at(1051, "cut")).toBeNull();
    expect(at(1150, "maintain")).not.toBeNull();
    expect(at(1151, "maintain")).toBeNull();
    expect(at(1300, "bulk")).not.toBeNull();
    expect(at(1301, "bulk")).toBeNull();
    for (const goal of ["", "recomp", "constructor"]) {
      expect(at(1150, goal)).not.toBeNull();
      expect(at(1151, goal)).toBeNull();
    }
  });
});

describe("the score's parts", () => {
  test("calorie fit peaks at about two thirds of what is left, and falls off on both sides", () => {
    const cf = (calories: number, goalType = "maintain") => fitOf(recipe("a", { calories }), ctx(1000, 50, { goalType }))?.calorieFit;
    expect(cf(125)).toBeCloseTo(0.3);
    expect(cf(250)).toBeCloseTo(0.6);
    expect(cf(650)).toBeCloseTo(1);
    expect(cf(450)).toBeCloseTo(0.8);
    expect(cf(900)).toBeCloseTo(0.75);
    expect(cf(950)).toBeCloseTo(0.625);
    expect(cf(1000)).toBeCloseTo(0.5);
    expect(cf(1075)).toBeCloseTo(0.25);
    expect(cf(1150)).toBeCloseTo(0);
    // Over budget falls off over the goal's own room: bulk has more of it.
    expect(cf(1150, "bulk")).toBeCloseTo(0.25);
  });

  test("protein: the share of the gap closed, and neutral once protein is essentially met", () => {
    expect(fitOf(recipe("a", { protein: 20 }), ctx(1000, 40))?.proteinClose).toBeCloseTo(0.5);
    expect(fitOf(recipe("a", { protein: 60 }), ctx(1000, 40))?.proteinClose).toBe(1);
    expect(fitOf(recipe("a", { protein: 6 }), ctx(1000, 24))?.proteinClose).toBeCloseTo(0.25);
    const met = fitOf(recipe("a", { protein: 60 }), ctx(1000, MEANINGFUL_PROTEIN_GAP_G));
    expect(met).toMatchObject({ proteinClose: 0.5, proteinIsGap: false, proteinGap: MEANINGFUL_PROTEIN_GAP_G });
    expect(fitOf(recipe("a"), ctx(1000, MEANINGFUL_PROTEIN_GAP_G + 0.1))?.proteinIsGap).toBe(true);
    // Protein over target counts as no gap, never as a negative one.
    expect(fitOf(recipe("a"), ctx(1000, -30))).toMatchObject({ proteinGap: 0, proteinIsGap: false, proteinClose: 0.5 });
  });

  test("goal alignment reads the recipe's tags for the active goal only", () => {
    const ga = (tags: string[], goalType: string) => fitOf(recipe("a", { tags }), ctx(1000, 50, { goalType }))?.goalAlign;
    expect(ga([], "cut")).toBeCloseTo(0.5);
    expect(ga(["cut", "low-calorie", "high-protein"], "cut")).toBeCloseTo(1);
    expect(ga(["cut"], "cut")).toBeCloseTo(0.78);
    expect(ga(["bulk"], "cut")).toBeCloseTo(0.28);
    expect(ga(["dessert", "bulk"], "cut")).toBeCloseTo(0.08);
    expect(ga(["bulk", "high-protein", "comfort-food"], "bulk")).toBeCloseTo(0.98);
    expect(ga(["low-calorie"], "bulk")).toBeCloseTo(0.38);
    expect(ga(["cut"], "bulk")).toBeCloseTo(0.5);
    expect(ga(["balanced", "maintain", "high-protein"], "maintain")).toBeCloseTo(0.96);
    expect(ga(["bulk"], "maintain")).toBeCloseTo(0.5);
    expect(ga(["balanced"], "recomp")).toBeCloseTo(0.74);
  });

  test("the training bonus counts only after a logged workout meal", () => {
    const tb = (r: Recipe, trainedToday: boolean) => fitOf(r, ctx(1000, 50, { trainedToday }))?.trainingBonus;
    const both = recipe("a", { tags: ["high-protein"], carbs: 35 });
    expect(tb(both, false)).toBe(0);
    expect(tb(both, true)).toBe(1);
    expect(tb(recipe("a", { carbs: 35 }), true)).toBe(0.5);
    expect(tb(recipe("a", { carbs: 34.9 }), true)).toBe(0);
    expect(tb(recipe("a", { tags: ["high-protein"], carbs: 10 }), true)).toBe(0.5);
  });

  test("the score is the weighted parts, the meal-time nudge, the penalties and the day's jitter", () => {
    const r = recipe("plate", { calories: 650, protein: 20, tags: ["balanced"] });
    const f = fitOf(r, ctx(1000, 40));
    // calorie 1, protein 0.5, goal 0.74, no training, evening, no penalties.
    expect(f?.score).toBeCloseTo(0.34 * 1 + 0.34 * 0.5 + 0.22 * 0.74 + jitterOf("plate"), 10);
  });

  test("the meal-time nudge: breakfast leads in the morning, a long cook does not, breakfast fades at night", () => {
    const base = 0.34 * 1 + 0.34 * 0.5 + 0.22 * 0.5;
    const at = (r: Recipe, now: Date) => fitOf(r, ctx(1000, 40), now)?.score;
    const breakfast = recipe("b", { calories: 650, tags: ["breakfast"] });
    expect(at(breakfast, MORNING)).toBeCloseTo(base + 0.12 + jitterOf("b", MORNING), 10);
    expect(at(breakfast, MIDDAY)).toBeCloseTo(base + jitterOf("b", MIDDAY), 10);
    expect(at(breakfast, EVENING)).toBeCloseTo(base - 0.08 + jitterOf("b"), 10);
    const slow = recipe("s", { calories: 650, prep_minutes: 36 });
    expect(at(slow, MORNING)).toBeCloseTo(base - 0.1 + jitterOf("s", MORNING), 10);
    expect(at(recipe("s", { calories: 650, prep_minutes: 35 }), MORNING)).toBeCloseTo(base + jitterOf("s", MORNING), 10);
  });

  test("going over what is left costs by goal, and a dessert always costs a little", () => {
    const parts = (cf: number) => 0.34 * cf + 0.34 * 0.5 + 0.22 * 0.5;
    const over = (goalType: string) => fitOf(recipe("o", { calories: 1050 }), ctx(1000, 40, { goalType }))?.score;
    expect(over("cut")).toBeCloseTo(parts(0) - 0.05 * 1.0 + jitterOf("o"), 10);
    expect(over("maintain")).toBeCloseTo(parts(0.5 - (0.05 / 0.15) * 0.5) - 0.05 * 0.6 + jitterOf("o"), 10);
    expect(over("bulk")).toBeCloseTo(parts(0.5 - (0.05 / 0.3) * 0.5) - 0.05 * 0.35 + jitterOf("o"), 10);
    const dessert = fitOf(recipe("d", { calories: 650, tags: ["dessert"] }), ctx(1000, 40));
    expect(dessert).toMatchObject({ isDessert: true });
    expect(dessert?.score).toBeCloseTo(parts(1) - 0.12 + jitterOf("d"), 10);
  });

  test("the score stays between 0 and 1", () => {
    const top = fitOf(recipe("t", { calories: 650, protein: 80, tags: ["breakfast", "balanced", "maintain", "high-protein"], carbs: 50 }), ctx(1000, 40, { trainedToday: true }), MORNING);
    expect(top?.score).toBe(1);
    const bottom = fitOf(recipe("z", { calories: 1050, protein: 0, tags: ["dessert", "bulk", "breakfast"] }), ctx(1000, 40, { goalType: "cut" }));
    expect(bottom?.score).toBe(0);
  });
});

describe("the daily jitter and the meal slot", () => {
  test("the jitter holds for a whole UTC day, moves the next, and stays in [0, 1)", () => {
    const a = dailyJitter("sarmale", new Date(Date.UTC(2026, 11, 3, 0, 0)));
    expect(dailyJitter("sarmale", new Date(Date.UTC(2026, 11, 3, 23, 59)))).toBe(a);
    const days = Array.from({ length: 14 }, (_, d) => dailyJitter("sarmale", new Date(Date.UTC(2026, 11, 4 + d))));
    expect(days.some((j) => j !== a)).toBe(true);
    for (const j of [a, ...days, dailyJitter("", EVENING)]) {
      expect(j).toBeGreaterThanOrEqual(0);
      expect(j).toBeLessThan(1);
    }
  });

  test("the meal slot follows the local hour", () => {
    expect(mealSlot(new Date(2026, 11, 3, 0, 0))).toBe("morning");
    expect(mealSlot(new Date(2026, 11, 3, 10, 59))).toBe("morning");
    expect(mealSlot(new Date(2026, 11, 3, 11, 0))).toBe("midday");
    expect(mealSlot(new Date(2026, 11, 3, 15, 59))).toBe("midday");
    expect(mealSlot(new Date(2026, 11, 3, 16, 0))).toBe("evening");
    expect(mealSlot(new Date(2026, 11, 3, 23, 59))).toBe("evening");
  });
});

describe("the ranking", () => {
  test("best score first, and what is over the ceiling is not ranked at all", () => {
    const c = ctx(1000, 60);
    const ranked = rankRecipesByFit([recipe("small", { calories: 120, protein: 5 }), recipe("right", { calories: 650, protein: 50 }), recipe("huge", { calories: 1200 })], c, EVENING);
    expect(ranked.map((x) => x.recipe.id)).toEqual(["right", "small"]);
    expect(ranked[0]?.fit).toEqual(fitOf(recipe("right", { calories: 650, protein: 50 }), c));
  });

  test("a tie goes to more protein, then the shorter cook", () => {
    // Same id, so the same jitter; protein met, so it does not move the score.
    const c = ctx(1000, 0);
    const lean = recipe("same", { calories: 650, protein: 10, prep_minutes: 10 });
    const rich = recipe("same", { calories: 650, protein: 30, prep_minutes: 40 });
    const quick = recipe("same", { calories: 650, protein: 30, prep_minutes: 15 });
    expect(rankRecipesByFit([lean, rich, quick], c, EVENING).map((x) => x.recipe)).toEqual([quick, rich, lean]);
  });

  test("on a tie at the floor, the savoury dish goes first", () => {
    const c = ctx(1000, 40, { goalType: "cut" });
    const sweet = recipe("same", { calories: 1050, protein: 0, tags: ["dessert", "bulk", "breakfast"] });
    const savoury = recipe("same", { calories: 1050, protein: 0, tags: ["bulk", "breakfast"] });
    const ranked = rankRecipesByFit([sweet, savoury], c, EVENING);
    expect(ranked.map((x) => x.fit.score)).toEqual([0, 0]);
    expect(ranked.map((x) => x.recipe)).toEqual([savoury, sweet]);
  });
});

describe("the hero", () => {
  const entry = (r: Recipe, c: FitContext) => ({ recipe: r, fit: fitOf(r, c) as NonNullable<ReturnType<typeof fitOf>> });

  test("anything savoury may headline; a dessert only with protein met and room to spare", () => {
    expect(heroEligible(entry(recipe("a"), ctx(1000, 80)), ctx(1000, 80))).toBe(true);
    const cake = (calories: number) => recipe("cake", { calories, tags: ["dessert"] });
    const met = ctx(1000, MEANINGFUL_PROTEIN_GAP_G);
    expect(heroEligible(entry(cake(600), met), met)).toBe(true);
    expect(heroEligible(entry(cake(601), met), met)).toBe(false);
    const gap = ctx(1000, MEANINGFUL_PROTEIN_GAP_G + 1);
    expect(heroEligible(entry(cake(300), gap), gap)).toBe(false);
  });

  test("picks: none before a context, a calm 'met' once calories are spent, else the top eligible five", () => {
    const desserts = ["d1", "d2"].map((id) => recipe(id, { calories: 500, protein: 2, tags: ["dessert"] }));
    const mains = Array.from({ length: 7 }, (_, i) => recipe(`m${i}`, { calories: 300 + i * 50, protein: 10 + i * 5 }));
    const catalog = [...desserts, ...mains];
    expect(picksFor(catalog, { ...ctx(800, 60), remaining: null }, EVENING)).toEqual({ state: "none", candidates: [], ranked: [] });
    expect(picksFor(catalog, ctx(0, 60), EVENING)).toEqual({ state: "met", candidates: [], ranked: [] });
    expect(picksFor(catalog, ctx(-5, 60), EVENING).state).toBe("met");

    const picks = picksFor(catalog, ctx(800, 60), EVENING);
    expect(picks.state).toBe("picks");
    expect(PICK_CANDIDATES).toBe(5);
    expect(picks.candidates).toHaveLength(5);
    expect(picks.candidates.every((x) => !x.fit.isDessert)).toBe(true);
    expect(picks.ranked).toEqual(rankRecipesByFit(catalog, ctx(800, 60), EVENING));
    expect(picks.candidates).toEqual(picks.ranked.filter((x) => !x.fit.isDessert).slice(0, PICK_CANDIDATES));

    // Only ineligible desserts: no hero, but they are still ranked (the rail).
    const onlySweet = picksFor(desserts, ctx(800, 60), EVENING);
    expect(onlySweet.state).toBe("none");
    expect(onlySweet.ranked).toHaveLength(2);
  });

  test("the rail is the best four that are not the hero", () => {
    const mains = Array.from({ length: 7 }, (_, i) => recipe(`m${i}`, { calories: 300 + i * 50, protein: 10 + i * 5 }));
    const { ranked } = picksFor(mains, ctx(800, 60), EVENING);
    const second = ranked[1]?.recipe.id ?? "";
    expect(railFor(ranked, second).map((x) => x.recipe.id)).toEqual(ranked.filter((x) => x.recipe.id !== second).slice(0, RAIL_SIZE).map((x) => x.recipe.id));
    expect(RAIL_SIZE).toBe(4);
    expect(railFor(ranked, null)).toEqual(ranked.slice(0, 4));
    expect(railFor(ranked.slice(0, 2), ranked[0]?.recipe.id ?? "")).toEqual([ranked[1]]);
  });
});

describe("the why line", () => {
  const why = (r: Recipe, c: FitContext) => fitReason({ recipe: r, fit: fitOf(r, c) as NonNullable<ReturnType<typeof fitOf>> }, c);

  test("after a workout meal, a real refuel says so first", () => {
    const refuel = recipe("a", { tags: ["high-protein"], protein: 41.6, carbs: 52.4, calories: 650 });
    expect(why(refuel, ctx(1000, 80, { trainedToday: true }))).toEqual({ key: "discover.fitReasonPostWorkout", vars: { protein: 42, carbs: 52 } });
    // Half the bonus is not enough to lead with it.
    expect(why(recipe("a", { carbs: 52, calories: 650 }), ctx(1000, 0, { trainedToday: true })).key).not.toBe("discover.fitReasonPostWorkout");
  });

  test("then a plate that closes a real share of the protein gap", () => {
    expect(why(recipe("a", { protein: 34.4, calories: 650 }), ctx(1000, 50))).toEqual({ key: "discover.fitReasonProtein", vars: { grams: 34 } });
    // Capped at the gap itself.
    expect(why(recipe("a", { protein: 70, calories: 650 }), ctx(1000, 50))).toEqual({ key: "discover.fitReasonProtein", vars: { grams: 50 } });
    // 25g is enough on a big gap, even below 60% of it.
    expect(why(recipe("a", { protein: 25, calories: 650 }), ctx(1000, 50)).key).toBe("discover.fitReasonProtein");
    expect(why(recipe("a", { protein: 24, calories: 650 }), ctx(1000, 50)).key).not.toBe("discover.fitReasonProtein");
    // ...and not when the goal fits better than the protein does.
    expect(why(recipe("a", { protein: 30, calories: 650, tags: ["balanced", "maintain"] }), ctx(1000, 50)).key).toBe("discover.fitReasonMaintain");
  });

  test("then a strong goal fit, in the goal's own words", () => {
    expect(why(recipe("a", { calories: 650, tags: ["cut"] }), ctx(1000, 0, { goalType: "cut" }))).toEqual({ key: "discover.fitReasonCut" });
    expect(why(recipe("a", { calories: 650, tags: ["bulk"] }), ctx(1000, 0, { goalType: "bulk" }))).toEqual({ key: "discover.fitReasonBulk" });
    expect(why(recipe("a", { calories: 650, tags: ["balanced"] }), ctx(1000, 0))).toEqual({ key: "discover.fitReasonMaintain" });
    // Strong starts at exactly 0.72 (maintain + high-protein); 0.70 (a cut
    // dish that is also tagged bulk) is short of it.
    expect(why(recipe("a", { calories: 650, tags: ["maintain", "high-protein"] }), ctx(1000, 0))).toEqual({ key: "discover.fitReasonMaintain" });
    expect(why(recipe("a", { calories: 650, tags: ["cut", "low-calorie", "bulk"] }), ctx(1000, 0, { goalType: "cut" })).key).toBe("discover.fitReasonCalories");
  });

  test("then a neat calorie fit, else the generic line", () => {
    expect(why(recipe("a", { calories: 650 }), ctx(1000.4, 0))).toEqual({ key: "discover.fitReasonCalories", vars: { calories: 1000 } });
    expect(why(recipe("a", { calories: 240 }), ctx(1000, 0))).toEqual({ key: "discover.fitReasonGeneric" });
  });
});
