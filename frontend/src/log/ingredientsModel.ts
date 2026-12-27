// The shared ingredient editor's state and arithmetic. No React and no DOM:
// manualSheet.ts and scan.ts create their editors at boot, read them
// synchronously at submit time and from their own input listeners, and that must
// work before (and without) the React view in IngredientsView.tsx having loaded.
//
// The aggregate (top-level weight/calories/protein/carbs/fats/fiber) is
// ALWAYS the computed sum of the rows, never an independently editable
// field, so there is never a question of which number is authoritative.
// This mirrors how the backend finalizes an AI scan response
// (gemini_service.py::_finalize_ingredients).
//
// One editor is a list of rows. Each row carries, besides its numbers:
//   original  the snapshot it had when seeded from a real source (an AI or
//             barcode result, a saved meal, an existing log), so a plain
//             weight edit rescales the rest of the row ("I ate 250 g of what
//             was scanned, not 200 g"). A hand-added row has no known
//             density to scale from, so it is null and a weight edit on it
//             is taken as-is.
//   corrected the person typed its figures. A new weight or name is not that.
//   scale     the "Scale from label" tool, when open: a one-time snapshot of
//             the row's numbers (the label's, at referenceWeight grams) that
//             every weight change is rescaled from. It writes straight into
//             the row's own fields, so what is on screen is what is sent.
//   expanded  whether its trust card (the scan review's folded rows) is open.
import { t } from "../i18n/runtime";
import type { components } from "../api/schema";
import { caloriesFromMacros, roundTo1, scaleMacrosByWeight } from "../lib/nutritionMath";

export interface Ingredient {
  food_name: string;
  weight_g: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
  sugar: number;
  sodium: number;
  /** "usda" / "openfoodfacts" / "user_stated" / "user_custom" /
   *  "ai_estimate", or null for untagged. Never guessed from a bad type. */
  macro_source?: components["schemas"]["IngredientItem"]["macro_source"];
}

export type MacroField = "calories" | "protein" | "carbs" | "fats" | "fiber";

export interface Aggregate {
  weight_g: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
  sugar: number;
  sodium: number;
}

type ScaledFields = Pick<Ingredient, "calories" | "protein" | "carbs" | "fats" | "fiber" | "sugar" | "sodium">;

export interface ScaleTool {
  basis: ScaledFields;
  /** As typed into "Label says", or null before anything was. */
  referenceWeight: string | null;
}

export interface Row {
  /** Stable for the row's life, so React keeps its inputs across a remove. */
  key: number;
  ing: Ingredient;
  original: Ingredient | null;
  /** The calories were typed by hand, off a label: the macros leave them. */
  ownCalories: boolean;
  corrected: boolean;
  scale: ScaleTool | null;
  expanded: boolean;
}

export interface EditorSnapshot {
  rows: readonly Row[];
}

// The frontend half of "one malformed ingredient must not break the whole
// result" (the backend drops a malformed one in _resolve_ingredient_tolerant
// first, so this is a backstop): every field is coerced to a safe
// primitive, so an unexpected shape renders as a blank-ish row instead of
// throwing later. Calories are whole numbers end to end; the macros keep
// their one decimal.
function sanitizeIngredient(source: unknown): Ingredient {
  const safe = (source && typeof source === "object" ? source : {}) as Record<string, unknown>;
  return {
    food_name: typeof safe.food_name === "string" ? safe.food_name : "",
    weight_g: Number(safe.weight_g) || 0,
    calories: Math.round(Number(safe.calories) || 0),
    protein: Number(safe.protein) || 0,
    carbs: Number(safe.carbs) || 0,
    fats: Number(safe.fats) || 0,
    fiber: Number(safe.fiber) || 0,
    sugar: Number(safe.sugar) || 0,
    sodium: Number(safe.sodium) || 0,
    macro_source: typeof safe.macro_source === "string" ? (safe.macro_source as Ingredient["macro_source"]) : null,
  };
}

/** Every entry has at least one ingredient: a plain single-food log is a
 *  one-row list. Wraps a flat {food_name, weight_g, calories, ...} result (a
 *  scan with no breakdown, a legacy log or saved meal) into that shape. */
export function asImplicitIngredient(source: unknown): Ingredient {
  return sanitizeIngredient(source);
}

function blankIngredient(): Ingredient {
  return { food_name: "", weight_g: 0, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, sugar: 0, sodium: 0 };
}

export function computeAggregate(ingredients: readonly Partial<Record<keyof Aggregate, unknown>>[]): Aggregate {
  const sum = (field: keyof Aggregate, rounder: (n: number) => number) =>
    rounder(ingredients.reduce((total, i) => total + (Number(i[field]) || 0), 0));
  return {
    weight_g: sum("weight_g", roundTo1),
    calories: sum("calories", Math.round),
    protein: sum("protein", roundTo1),
    carbs: sum("carbs", roundTo1),
    fats: sum("fats", roundTo1),
    fiber: sum("fiber", roundTo1),
    // Not in the rows or the totals strip (already dense on a phone): summed
    // so a caller can show them in its own "more nutrients" line.
    sugar: sum("sugar", roundTo1),
    sodium: sum("sodium", Math.round),
  };
}

/** The ratio "Scale from label" applies, once both weights are known. */
export function scaleRatio(row: Row): { ref: number; actual: number; ratio: number | null } {
  const ref = Number(row.scale?.referenceWeight) || 0;
  const actual = Number(row.ing.weight_g) || 0;
  return { ref, actual, ratio: ref > 0 && actual > 0 ? actual / ref : null };
}

/** What the macros come to, when that is too far from the calories typed to be
 *  rounding or fiber; null when there is nothing to say. Too few is only said
 *  once all three are in, or it would be said while they are being typed. */
export function macroCalories({ ing, ownCalories }: Row): number | null {
  const fromMacros = caloriesFromMacros(ing);
  const apart = fromMacros - ing.calories;
  const near = Math.abs(apart) <= ing.calories * 0.15;
  return ownCalories && !near && (apart > 0 || (ing.protein && ing.carbs && ing.fats)) ? fromMacros : null;
}

export type IngredientsModel = ReturnType<typeof createIngredientsModel>;

export function createIngredientsModel() {
  let nextKey = 1;
  const row = (ing: Ingredient, over: Partial<Row> = {}): Row => ({
    key: nextKey++,
    ing,
    original: null,
    ownCalories: false,
    corrected: false,
    scale: null,
    expanded: false,
    ...over,
  });

  /** Trailing rows added and abandoned (no name, no weight) are dropped
   *  rather than sent as zeros. */
  const kept = () => snapshot.rows.filter(({ ing }, idx) => idx === 0 || ing.food_name.trim() || ing.weight_g > 0);

  let snapshot: EditorSnapshot = { rows: [row(blankIngredient())] };
  const listeners = new Set<() => void>();

  function commit(rows: Row[]) {
    snapshot = { rows };
    for (const fn of listeners) fn();
  }

  function update(idx: number, change: (r: Row) => Row) {
    const rows = snapshot.rows.slice();
    const current = rows[idx];
    if (!current) return;
    rows[idx] = change(current);
    commit(rows);
  }

  // Recomputes a row from its scale tool's basis at the current ratio. A
  // ratio not resolvable yet (no reference weight, or no weight) leaves the
  // fields as they are: still what the user typed, never a guessed or
  // blanked value.
  function applyScale(r: Row): Row {
    const { ratio } = scaleRatio(r);
    if (!r.scale || ratio === null) return r;
    const b = r.scale.basis;
    return {
      ...r,
      ing: {
        ...r.ing,
        calories: Math.round(b.calories * ratio),
        protein: roundTo1(b.protein * ratio),
        carbs: roundTo1(b.carbs * ratio),
        fats: roundTo1(b.fats * ratio),
        fiber: roundTo1(b.fiber * ratio),
        sugar: roundTo1(b.sugar * ratio),
        sodium: Math.round(b.sodium * ratio),
      },
    };
  }

  return {
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getSnapshot(): EditorSnapshot {
      return snapshot;
    },

    /** Seed from a real source (or an empty list, for one blank row). Every
     *  row starts with its tools folded: a real source already has absolute
     *  numbers, so there is nothing to scale from until asked. `corrected`:
     *  another form's getCorrected(), when the rows come from there. */
    setIngredients(list: readonly unknown[] | null | undefined, corrected: readonly number[] = []): void {
      const ingredients = (list?.length ? list : [blankIngredient()]).map(sanitizeIngredient);
      commit(ingredients.map((ing, idx) => row(ing, { original: ing.weight_g > 0 ? { ...ing } : null, corrected: corrected.includes(idx) })));
    },

    /** The rows as they will be sent. Each row's fields are already the real
     *  absolute numbers (the scale tool writes into them), so there is no
     *  resolve-at-read-time step. */
    getIngredients(): Ingredient[] {
      return kept().map(({ ing }) => ({ ...ing, food_name: ing.food_name.trim() || t("ingredients.unnamed") }));
    },

    /** Which of getIngredients() have figures typed by the person: the server
     *  keeps those as their own foods. One of several without a name has
     *  nothing to be kept under; an only row goes by the form's name. */
    getCorrected(): number[] {
      const rows = kept();
      return rows.flatMap((r, idx) => (r.corrected && (rows.length === 1 || r.ing.food_name.trim()) ? [idx] : []));
    },

    getAggregate(): Aggregate {
      return computeAggregate(this.getIngredients());
    },

    /** The totals of every row as shown, abandoned ones included (they are
     *  zeros, so the sums agree with getAggregate()). */
    liveAggregate(): Aggregate {
      return computeAggregate(snapshot.rows.map((r) => r.ing));
    },

    setName(idx: number, name: string): void {
      update(idx, (r) => ({ ...r, ing: { ...r.ing, food_name: name } }));
    },

    /** The one place a new weight is applied: typed into either weight field
     *  or set by a household-measure chip. Rescales from the scale tool when
     *  it is open, else from the seeded snapshot. Fiber scales like the rest:
     *  a source that had none stays at zero, never a guess (the backend
     *  omits what its source is silent on, so "unverified" stays distinct
     *  from "verified zero"). */
    setWeight(idx: number, value: number): void {
      update(idx, (r) => {
        const next = { ...r, ing: { ...r.ing, weight_g: value } };
        if (r.scale) return applyScale(next);
        if (r.original?.weight_g) {
          const scaled = scaleMacrosByWeight(r.original, value);
          return { ...next, ing: { ...next.ing, ...scaled, weight_g: value } };
        }
        return next;
      });
    },

    /** The scale tool's own "Label says" field. */
    setReferenceWeight(idx: number, text: string): void {
      update(idx, (r) => (r.scale ? applyScale({ ...r, scale: { ...r.scale, referenceWeight: text } }) : r));
    },

    /** A hand edit to a macro. With the scale tool open, it overrides the
     *  tool, which closes rather than clobbering the edit at the next weight
     *  change; a seeded row is rescaled from the edited numbers from then on.
     *  Protein, carbs or fats recompute the row's calories (4/4/9) until the
     *  calories are typed: a label's own figure is not ours to change (fiber,
     *  polyols and rounding make it differ). Emptied, they are ours again. */
    setMacro(idx: number, field: MacroField, value: number): void {
      update(idx, (r) => {
        const ing = { ...r.ing, [field]: value };
        const ownCalories = field === "calories" ? value > 0 : r.ownCalories;
        if (!ownCalories && field !== "calories" && field !== "fiber") ing.calories = caloriesFromMacros(ing);
        const original = r.original && ing.weight_g > 0 ? { ...ing } : r.original;
        return { ...r, scale: null, ing, ownCalories, corrected: true, original };
      });
    },

    /** Gives the calories back to the macros. */
    takeMacroCalories(idx: number): void {
      update(idx, (r) => {
        const ing = { ...r.ing, calories: caloriesFromMacros(r.ing) };
        return { ...r, ing, ownCalories: false, original: r.original && ing.weight_g > 0 ? { ...ing } : r.original };
      });
    },

    /** Opens the scale tool with the row's current numbers as the label's,
     *  or closes it. The snapshot is taken once, at opening, so a number
     *  half-typed afterwards is never what gets scaled. */
    toggleScale(idx: number): void {
      update(idx, (r) => {
        if (r.scale) return { ...r, scale: null };
        const { calories, protein, carbs, fats, fiber, sugar, sodium } = r.ing;
        return { ...r, scale: { basis: { calories, protein, carbs, fats, fiber, sugar, sodium }, referenceWeight: null } };
      });
    },

    toggleExpanded(idx: number): void {
      update(idx, (r) => ({ ...r, expanded: !r.expanded }));
    },

    /** Never leaves the list empty: the last row removed becomes a blank one. */
    remove(idx: number): void {
      const rows = snapshot.rows.filter((_r, i) => i !== idx);
      commit(rows.length ? rows : [row(blankIngredient())]);
    },

    /** A copy right after the source, with its rescale snapshot, so it
     *  behaves like the row it came from. Its scale tool starts closed (a
     *  basis belongs to the moment it was taken) and its card open (a copy
     *  is usually made to be tweaked). */
    duplicate(idx: number): void {
      const source = snapshot.rows[idx];
      if (!source) return;
      const rows = snapshot.rows.slice();
      rows.splice(idx + 1, 0, row({ ...source.ing }, { original: source.original ? { ...source.original } : null, ownCalories: source.ownCalories, corrected: source.corrected, expanded: true }));
      commit(rows);
    },

    /** A blank row at the end, open: there is nothing typed into it yet. */
    add(): void {
      commit([...snapshot.rows, row(blankIngredient(), { expanded: true })]);
    },
  };
}
