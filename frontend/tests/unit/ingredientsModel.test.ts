// The ingredient editor's state and arithmetic (src/log/ingredientsModel.ts),
// with no DOM: what every mount site reads back at submit time.
import { describe, expect, test, vi } from "vitest";

vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => (k === "ingredients.unnamed" ? "Ingredient" : k), translate: (k: string) => (k === "ingredients.unnamed" ? "Ingredient" : k) }));

import { asImplicitIngredient, computeAggregate, createIngredientsModel, macroCalories, scaleRatio } from "../../src/log/ingredientsModel";

const seeded = (over = {}) => ({ food_name: "Rice", weight_g: 200, calories: 260, protein: 5, carbs: 56, fats: 0.6, fiber: 0.8, sugar: 0.2, sodium: 2, macro_source: "usda", ...over });
type Model = ReturnType<typeof createIngredientsModel>;
const rowsOf = (m: Model) => m.getSnapshot().rows;
const at = (m: Model, i: number) => {
  const r = m.getSnapshot().rows[i];
  if (!r) throw new Error(`no row ${i}`);
  return r;
};

describe("seeding", () => {
  test("a new editor holds one blank row", () => {
    const m = createIngredientsModel();
    expect(rowsOf(m)).toHaveLength(1);
    expect(at(m, 0).ing).toMatchObject({ food_name: "", weight_g: 0, calories: 0 });
    expect(at(m, 0).original).toBeNull();
  });

  test("an empty or missing list seeds one blank row, never none", () => {
    const m = createIngredientsModel();
    m.setIngredients([]);
    expect(rowsOf(m)).toHaveLength(1);
    m.setIngredients(null);
    expect(rowsOf(m)).toHaveLength(1);
  });

  test("a malformed source becomes a safe row instead of throwing", () => {
    const m = createIngredientsModel();
    m.setIngredients([null, { food_name: 4, weight_g: "abc", calories: "12.6", protein: Number.NaN, macro_source: 7 }]);
    expect(rowsOf(m).map((r) => r.ing)).toEqual([
      { food_name: "", weight_g: 0, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, sugar: 0, sodium: 0, macro_source: null },
      { food_name: "", weight_g: 0, calories: 13, protein: 0, carbs: 0, fats: 0, fiber: 0, sugar: 0, sodium: 0, macro_source: null },
    ]);
  });

  test("a seeded row with a weight keeps a snapshot to rescale from; one without has none", () => {
    const m = createIngredientsModel();
    m.setIngredients([seeded(), seeded({ weight_g: 0 })]);
    expect(at(m, 0).original).toMatchObject({ weight_g: 200, calories: 260 });
    expect(at(m, 1).original).toBeNull();
    // Every tool starts folded, every card closed.
    expect(rowsOf(m).map((r) => [r.scale, r.expanded])).toEqual([[null, false], [null, false]]);
  });

  test("re-seeding gives every row a new identity (inputs start from the new numbers)", () => {
    const m = createIngredientsModel();
    m.setIngredients([seeded()]);
    const before = at(m, 0).key;
    m.setIngredients([seeded()]);
    expect(at(m, 0).key).not.toBe(before);
  });

  test("asImplicitIngredient wraps a flat result as the one row", () => {
    expect(asImplicitIngredient({ food_name: "Toast", weight_g: 60, calories: 120 })).toMatchObject({ food_name: "Toast", weight_g: 60, calories: 120, fiber: 0, macro_source: null });
  });
});

describe("what the person corrected", () => {
  test("typed figures count; a new weight, name, label scale or untouched row does not", () => {
    const m = createIngredientsModel();
    m.setIngredients([seeded(), seeded({ food_name: "Beans" })]);
    m.setWeight(0, 100);
    m.setName(0, "Basmati rice");
    m.toggleScale(0);
    m.setReferenceWeight(0, "50");
    expect(m.getCorrected()).toEqual([]);
    m.setMacro(1, "protein", 9);
    expect(m.getCorrected()).toEqual([1]);
    m.setWeight(1, 120);
    expect(m.getCorrected()).toEqual([1]);
    m.setIngredients([seeded()]);
    expect(m.getCorrected()).toEqual([]);
    // A scan's rows added to an entry being edited bring theirs along.
    m.setIngredients([seeded(), seeded()], [1]);
    expect(m.getCorrected()).toEqual([1]);
  });

  test("the positions are those of the rows sent, and one of several without a name is left out", () => {
    const m = createIngredientsModel();
    m.setIngredients([seeded()]);
    m.add(); // abandoned: not sent
    m.add();
    m.setWeight(2, 30);
    m.setMacro(2, "calories", 90);
    expect(m.getIngredients()).toHaveLength(2);
    expect(m.getCorrected()).toEqual([]);
    m.setName(2, "Cheese");
    expect(m.getCorrected()).toEqual([1]);
  });
});

describe("weight", () => {
  test("rescales a seeded row from its own snapshot, every time from the original", () => {
    const m = createIngredientsModel();
    m.setIngredients([seeded()]);
    m.setWeight(0, 100);
    expect(at(m, 0).ing).toMatchObject({ weight_g: 100, calories: 130, protein: 2.5, carbs: 28, fats: 0.3, fiber: 0.4, sugar: 0.1, sodium: 1 });
    m.setWeight(0, 300);
    expect(at(m, 0).ing).toMatchObject({ weight_g: 300, calories: 390, protein: 7.5 });
  });

  test("a source silent on fiber stays at zero at any weight (never a guess)", () => {
    const m = createIngredientsModel();
    m.setIngredients([seeded({ fiber: 0 })]);
    m.setWeight(0, 400);
    expect(at(m, 0).ing.fiber).toBe(0);
  });

  test("a hand-added row takes the weight as-is", () => {
    const m = createIngredientsModel();
    m.setMacro(0, "calories", 90);
    m.setWeight(0, 50);
    expect(at(m, 0).ing).toMatchObject({ weight_g: 50, calories: 90 });
  });
});

describe("macros", () => {
  test("protein, carbs or fats recompute calories at 4/4/9", () => {
    const m = createIngredientsModel();
    m.setMacro(0, "protein", 20);
    m.setMacro(0, "carbs", 7);
    m.setMacro(0, "fats", 4);
    expect(at(m, 0).ing.calories).toBe(144);
  });

  test("calories and fiber are plain fields with no cascade", () => {
    const m = createIngredientsModel();
    m.setMacro(0, "protein", 20);
    m.setMacro(0, "calories", 146);
    m.setMacro(0, "fiber", 3);
    expect(at(m, 0).ing).toMatchObject({ protein: 20, calories: 146, fiber: 3 });
  });
});

describe("calories typed by hand", () => {
  const typed = (calories: number) => {
    const m = createIngredientsModel();
    m.setMacro(0, "calories", calories);
    m.setMacro(0, "protein", 20);
    m.setMacro(0, "carbs", 7);
    m.setMacro(0, "fats", 4);
    return m;
  };

  test("stay as the macros are filled in after them, and are given up only when emptied", () => {
    const m = typed(146);
    expect(at(m, 0).ing.calories).toBe(146);
    expect(macroCalories(at(m, 0))).toBeNull(); // 144: a label's rounding
    m.setMacro(0, "calories", 0);
    m.setMacro(0, "fats", 5);
    expect(at(m, 0).ing.calories).toBe(153);
  });

  test("a figure far from the macros is said, and can be put right", () => {
    const m = typed(460);
    expect(at(m, 0).ing.calories).toBe(460);
    expect(macroCalories(at(m, 0))).toBe(144);
    m.takeMacroCalories(0);
    expect(at(m, 0).ing.calories).toBe(144);
    expect(macroCalories(at(m, 0))).toBeNull();
    m.setMacro(0, "protein", 10);
    expect(at(m, 0).ing.calories).toBe(104);
  });

  test("nothing is said before there are macros, nor of figures that were not typed", () => {
    const m = createIngredientsModel();
    m.setMacro(0, "calories", 300);
    expect(macroCalories(at(m, 0))).toBeNull();
    m.setMacro(0, "protein", 10); // the rest is still to come
    expect(macroCalories(at(m, 0))).toBeNull();
    m.setMacro(0, "fats", 40);
    expect(macroCalories(at(m, 0))).toBe(400);
    m.setIngredients([{ food_name: "Whisky", weight_g: 40, calories: 100, protein: 1, carbs: 0, fats: 0 }]);
    expect(macroCalories(at(m, 0))).toBeNull();
  });

  test("a copy keeps them, and they go with the weight", () => {
    const m = createIngredientsModel();
    m.setIngredients([{ food_name: "Bar", weight_g: 100, calories: 400, protein: 30, carbs: 40, fats: 12 }]);
    m.setMacro(0, "calories", 350);
    m.duplicate(0);
    m.setMacro(1, "protein", 31);
    expect(at(m, 1).ing.calories).toBe(350);
    m.setWeight(1, 50);
    expect(at(m, 1).ing).toMatchObject({ calories: 175, protein: 15.5 });
  });
});

describe("Scale from label", () => {
  test("opening snapshots the row's numbers once; both weights then rescale them", () => {
    const m = createIngredientsModel();
    m.setMacro(0, "protein", 10);
    m.setMacro(0, "carbs", 20);
    m.setMacro(0, "fats", 5);
    m.toggleScale(0);
    expect(at(m, 0).scale).toEqual({ basis: { calories: 165, protein: 10, carbs: 20, fats: 5, fiber: 0, sugar: 0, sodium: 0 }, referenceWeight: null });
    // Nothing moves until both weights are known.
    m.setWeight(0, 250);
    expect(at(m, 0).ing.protein).toBe(10);
    expect(scaleRatio(at(m, 0)).ratio).toBeNull();
    m.setReferenceWeight(0, "100");
    expect(at(m, 0).ing).toMatchObject({ weight_g: 250, protein: 25, carbs: 50, fats: 12.5, calories: 413 });
    expect(scaleRatio(at(m, 0))).toEqual({ ref: 100, actual: 250, ratio: 2.5 });
    m.setWeight(0, 50);
    expect(at(m, 0).ing).toMatchObject({ protein: 5, carbs: 10, calories: 83 });
  });

  test("a hand edit overrides it and closes it, and the next weight no longer clobbers the edit", () => {
    const m = createIngredientsModel();
    m.setMacro(0, "protein", 10);
    m.toggleScale(0);
    m.setReferenceWeight(0, "100");
    m.setWeight(0, 200);
    m.setMacro(0, "protein", 7);
    expect(at(m, 0).scale).toBeNull();
    m.setWeight(0, 400);
    expect(at(m, 0).ing.protein).toBe(7);
  });

  test("a reference weight typed with the tool closed is ignored; toggling closes it", () => {
    const m = createIngredientsModel();
    m.setReferenceWeight(0, "100");
    expect(at(m, 0).scale).toBeNull();
    m.toggleScale(0);
    m.toggleScale(0);
    expect(at(m, 0).scale).toBeNull();
  });
});

describe("rows", () => {
  test("add opens a blank row at the end; duplicate copies right after, rescale snapshot and all", () => {
    const m = createIngredientsModel();
    m.setIngredients([seeded(), seeded({ food_name: "Beans" })]);
    m.duplicate(0);
    expect(rowsOf(m).map((r) => r.ing.food_name)).toEqual(["Rice", "Rice", "Beans"]);
    expect(at(m, 1)).toMatchObject({ expanded: true, scale: null });
    expect(at(m, 1).original).toEqual(at(m, 0).original);
    expect(at(m, 1).original).not.toBe(at(m, 0).original);
    m.setWeight(1, 100);
    expect(at(m, 1).ing.calories).toBe(130);
    expect(at(m, 0).ing.calories).toBe(260);
    m.add();
    expect(rowsOf(m)).toHaveLength(4);
    expect(at(m, 3)).toMatchObject({ expanded: true, original: null });
  });

  test("a duplicate's scale tool starts closed even when the source's is open", () => {
    const m = createIngredientsModel();
    m.toggleScale(0);
    m.duplicate(0);
    expect(at(m, 1).scale).toBeNull();
  });

  test("removing the last row leaves a blank one", () => {
    const m = createIngredientsModel();
    m.setIngredients([seeded(), seeded({ food_name: "Beans" })]);
    m.remove(0);
    expect(rowsOf(m).map((r) => r.ing.food_name)).toEqual(["Beans"]);
    m.remove(0);
    expect(rowsOf(m)).toHaveLength(1);
    expect(at(m, 0).ing).toMatchObject({ food_name: "", weight_g: 0 });
  });

  test("an out-of-range index changes nothing", () => {
    const m = createIngredientsModel();
    const before = m.getSnapshot();
    m.setName(5, "x");
    m.duplicate(5);
    expect(m.getSnapshot()).toBe(before);
  });

  test("every change notifies, with a new snapshot", () => {
    const m = createIngredientsModel();
    const fn = vi.fn();
    const off = m.subscribe(fn);
    const before = m.getSnapshot();
    m.setName(0, "Soup");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(m.getSnapshot()).not.toBe(before);
    m.toggleExpanded(0);
    expect(at(m, 0).expanded).toBe(true);
    off();
    m.add();
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("what is read back", () => {
  test("trailing rows left empty are dropped, a nameless row is named, the first row always stays", () => {
    const m = createIngredientsModel();
    m.setName(0, "  ");
    m.add();
    m.setWeight(1, 40);
    m.add();
    m.add();
    m.setName(3, " Salt ");
    expect(m.getIngredients().map((i) => [i.food_name, i.weight_g])).toEqual([
      ["Ingredient", 0],
      ["Ingredient", 40],
      ["Salt", 0],
    ]);
  });

  test("the aggregate is the sum of the rows, rounded the way a log stores it", () => {
    expect(
      computeAggregate([
        { weight_g: 100.04, calories: 100.4, protein: 1.04, carbs: 2, fats: 3, fiber: 0.06, sugar: 1, sodium: 10.4 },
        { weight_g: 50, calories: 50.4, protein: 1, carbs: "x", fats: null, fiber: 0, sugar: 0, sodium: 0.4 },
      ]),
    ).toEqual({ weight_g: 150, calories: 151, protein: 2, carbs: 2, fats: 3, fiber: 0.1, sugar: 1, sodium: 11 });
  });

  test("getAggregate sums what is sent; liveAggregate what is shown, and they agree", () => {
    const m = createIngredientsModel();
    m.setIngredients([seeded()]);
    m.add();
    expect(m.getAggregate()).toEqual(m.liveAggregate());
    expect(m.getAggregate()).toMatchObject({ weight_g: 200, calories: 260, protein: 5 });
  });
});
