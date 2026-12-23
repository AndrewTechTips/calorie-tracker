// The Pantry's entry (UPGRADE_PLAN.md Phase 3.5a). src/app/lazy.ts imports it
// (at boot, after the dashboard's data, and on the first entry to the
// screen) and talks to it through these calls only.
import { styled } from "../app/screenStyles";
import { refreshPantryOrder, resetPantry, setPantryHooks } from "./pantryStore";

export { publishPantry, setReadyNowContext } from "./pantryStore";
export type { PantryHooks } from "./pantryStore";

/** Once: the writes the screen reaches through src/main.ts, then the island. */
export function initPantry(hooks: Parameters<typeof setPantryHooks>[0]): Promise<void> {
  setPantryHooks(hooks);
  return styled(import("./mount")).then((m) => m.mountPantry());
}

/** The screen was entered: the library is ranked afresh on this paint. */
export function onPantryEntered(): void {
  refreshPantryOrder();
}

/** Sign-out. Its sheets are closed by closeAllSheets() (src/components/sheets.ts). */
export function resetPantryScreen(): void {
  resetPantry();
}
