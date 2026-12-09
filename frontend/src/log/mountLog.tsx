// The lazy half of src/log/ingredientsEditor.ts and src/log/dayPicker.ts:
// React is only downloaded once one of them is first needed.
import { mountIsland } from "../react/island";
import { type EditorOptions, LegacyEditor } from "./IngredientsView";
import type { IngredientsModel } from "./ingredientsModel";
import type { LogDayModel } from "./logDay";
import { LogDayPicker } from "./LogDayPicker";

export function mountIngredients(props: EditorOptions & { model: IngredientsModel; listEl: Element; totalsEl: Element | null; addBtnEl: Element | null }): () => void {
  return mountIsland(props.listEl, LegacyEditor, props);
}

export function mountLogDay(root: Element, props: { model: LogDayModel; optionsId: string; onChange?: (date: string | null) => void }): () => void {
  return mountIsland(root, LogDayPicker, props);
}
