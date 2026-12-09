// The lazy half of src/log/ingredientsEditor.ts: React is only downloaded
// once an editor is first needed.
import { mountIsland } from "../react/island";
import { type EditorOptions, LegacyEditor } from "./IngredientsView";
import type { IngredientsModel } from "./ingredientsModel";

export function mountIngredients(props: EditorOptions & { model: IngredientsModel; listEl: Element; totalsEl: Element | null; addBtnEl: Element | null }): () => void {
  return mountIsland(props.listEl, LegacyEditor, props);
}
