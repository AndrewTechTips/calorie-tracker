// The Discover tab's entry point (UPGRADE_PLAN.md Phase 3.3e; replaces
// js/discover.js). src/app/lazy.ts imports it the first time the tab is warmed
// at boot or opened, and talks to it through these four calls only.
//
// The tab is recipes (the curated static catalog), workout plans (also
// curated) with a live exercise search (wger.de), and a live product search
// (Open Food Facts); see backend/routers/discover.py and
// backend/data/discover_data.py for the server side.
import { toast } from "../components/toast";
import { t } from "../../js/i18n.js";
import { refreshActivity, resetActivity } from "./activity";
import { setFitContext } from "./discoverStore";
import type { FitContext } from "./fit";
import { warmDiscoverMediaCache } from "./media";
import { discoverTabOpened, mountDiscover } from "./mount";
import { setRecipeHooks } from "./recipes";

/** What src/app/render.ts pushes on every render: { remaining, goalType, trainedToday,
 *  loggedToday }. A bare remaining-macros object (the older call shape) is
 *  still accepted. */
export function setDiscoverContext(ctx: Partial<FitContext> | FitContext["remaining"]): void {
  setFitContext(ctx && "remaining" in ctx ? ctx : { remaining: ctx as FitContext["remaining"] });
}

/** At sign-out: the counter, rotation, challenge and the pick's context
 *  belong to the account that left. The next sign-in pushes its own context
 *  and asks for its own activity. Its sheets are closed by sheets.ts's
 *  closeAllSheets(), which they report back through. */
export function resetDiscover(): void {
  resetActivity();
  setFitContext({ remaining: null, trainedToday: false, loggedToday: false, goalType: "maintain" });
}

/** Once, when src/app/lazy.ts first loads this module. `onDataChanged` refreshes the
 *  dashboard after a recipe is logged. */
export function initDiscover({ onDataChanged }: { onDataChanged?: () => Promise<unknown> | unknown } = {}): void {
  void warmDiscoverMediaCache();
  // A recipe log (the recipe sheet, cook mode's finish, the rotation)
  // refreshes the dashboard, then the cooked counter, the rotation and the
  // challenge bar (the server recomputes both live).
  setRecipeHooks({
    afterLog: async () => {
      await onDataChanged?.();
      void refreshActivity();
    },
  });
  mountDiscover().catch(() => toast(t("common.openFailed"), { variant: "error" }));
}

/** The tab was opened: the lists load on the first open and are then kept
 *  for the session; a later open only retries what never arrived. */
export function onDiscoverTabOpened(): void {
  discoverTabOpened();
}
