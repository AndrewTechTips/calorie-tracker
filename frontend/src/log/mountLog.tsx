// The lazy half of src/log/ingredientsEditor.ts, manualMount.ts and scanMount.ts:
// React is only downloaded once one of them is first needed.
import { mountIsland } from "../react/island";
import { type EditorOptions, LegacyEditor } from "./IngredientsView";
import type { IngredientsModel } from "./ingredientsModel";
import { ManualForm } from "./ManualForm";
import { ScanSheet } from "./ScanSheet";

export function mountIngredients(props: EditorOptions & { model: IngredientsModel; listEl: Element; totalsEl: Element | null; addBtnEl: Element | null }): () => void {
  return mountIsland(props.listEl, LegacyEditor, props);
}

export function mountManual(host: Element): () => void {
  return mountIsland(host, ManualForm, {});
}

export function mountScan(host: Element): () => void {
  return mountIsland(host, ScanSheet, {});
}
