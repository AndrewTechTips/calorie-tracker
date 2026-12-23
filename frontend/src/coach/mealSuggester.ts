// The meal suggester's entry (UPGRADE_PLAN.md Phase 3.6b; was
// js/mealSuggester.js, now deleted). src/app/lazy.ts imports it the first time
// "Suggest a meal" is tapped and talks to it through these calls only.
import { styled } from "../app/screenStyles";
import { setDayLocked as setLock, openSuggester, resetSuggester, setLogHook, setRemaining } from "./suggesterStore";
import type { Ingredient, Suggestion } from "./suggesterMath";

/** What is left of today's budget, pushed on every render. */
export function setContext(next: Parameters<typeof setRemaining>[0]): void {
  setRemaining(next);
}

/** The End Day lock: no AI call and no log while the day is closed. */
export function setDayLocked(ended: boolean): void {
  setLock(ended);
}

/** Once: how a suggestion is logged (src/log/logging.ts), then the
 *  island. */
export function initMealSuggester({ logSuggestion }: { logSuggestion: (s: Suggestion & { ingredients: Ingredient[] }) => void }): Promise<void> {
  setLogHook(logSuggestion);
  return styled(import("./mountSuggester")).then((m) => m.mountSuggester());
}

export function openMealSuggesterSheet(): boolean {
  return openSuggester();
}

/** Sign-out (its sheet is closed by closeAllSheets()). */
export function resetMealSuggester(): void {
  resetSuggester();
}
