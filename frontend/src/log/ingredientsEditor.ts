// The shared ingredient editor, as the legacy screens create it (was
// js/ingredientsList.js's createIngredientsEditor, same options and same
// methods). js/app.js and js/scan.js build theirs at boot, so this module
// has no React import: the model is ready at once and answers
// getIngredients() synchronously, and the view (IngredientsView.tsx)
// mounts lazily, at idle or on the first setIngredients() (the moment a
// sheet opens), whichever comes first. React code mounts IngredientRows /
// IngredientTotals itself instead (Discover's recipe portion does).
import { type Aggregate, createIngredientsModel, type Ingredient, type IngredientsModel } from "./ingredientsModel";

export { asImplicitIngredient, computeAggregate } from "./ingredientsModel";

export interface IngredientsEditorOptions {
  listEl: Element | null;
  totalsEl?: Element | null;
  addBtnEl?: Element | null;
  /** Called with the live totals after every change, for a caller's own
   *  "more nutrients" line or basis label. */
  onTotalsChange?: ((agg: Aggregate) => void) | null;
  enableScaleTool?: boolean;
  showTrust?: boolean;
}

export interface IngredientsEditor {
  setIngredients(list: readonly unknown[] | null | undefined): void;
  getIngredients(): Ingredient[];
  getAggregate(): Aggregate;
  readonly model: IngredientsModel;
}

const whenIdle = (fn: () => void) =>
  typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(fn) : window.setTimeout(fn, 2000);

export function createIngredientsEditor({
  listEl,
  totalsEl = null,
  addBtnEl = null,
  onTotalsChange = null,
  enableScaleTool = false,
  showTrust = false,
}: IngredientsEditorOptions): IngredientsEditor {
  const model = createIngredientsModel();
  if (onTotalsChange) model.subscribe(() => onTotalsChange(model.liveAggregate()));

  let mounted = false;
  const mount = () => {
    if (mounted || !listEl) return;
    mounted = true;
    import("./mountIngredients")
      .then((m) => m.mountIngredients({ model, listEl, totalsEl, addBtnEl, enableScaleTool, showTrust }))
      .catch((err) => {
        mounted = false;
        console.error("The ingredient editor failed to load", err);
      });
  };
  whenIdle(mount);

  return {
    model,
    setIngredients(list) {
      model.setIngredients(list);
      mount();
    },
    getIngredients: () => model.getIngredients(),
    getAggregate: () => model.getAggregate(),
  };
}
