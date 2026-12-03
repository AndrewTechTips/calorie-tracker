// Discover's React parts (UPGRADE_PLAN.md Phase 3.3). js/discover.js, itself
// lazy-loaded the first time the tab is warmed or opened, mounts them; nothing
// here is in the first-load bundle. Never imports js/app.js.
import type { ComponentType } from "react";
import { mountIsland } from "../react/island";
import { ExerciseDetailSheet, PlanDetailSheet, RecipeDetailSheet } from "./DetailSheets";
import { ActivityPanel, ChallengePanel } from "./ActivityPanel";
import { FitPicks } from "./FitPicks";
import { type DiscoverPanel, noteTabOpened, showPanel } from "./discoverStore";
import { ensureDiscoverStrings } from "./i18n";
import { ProductsPanel } from "./ProductsPanel";
import { RecipesPanel } from "./RecipesPanel";
import { WorkoutsPanel } from "./WorkoutsPanel";

const mounted = new Set<string>();

/** Mounts `Component` into the element `rootId`, once. A root that is not
 *  in index.html is created at the end of <body> (sheets portal anyway). */
function mountOnce(rootId: string, Component: ComponentType<object>): void {
  if (mounted.has(rootId)) return;
  let root = document.getElementById(rootId);
  if (!root) {
    root = document.createElement("div");
    root.id = rootId;
    document.body.append(root);
  }
  mounted.add(rootId);
  mountIsland(root, Component, {});
}

function DiscoverSheets() {
  return (
    <>
      <PlanDetailSheet />
      <ExerciseDetailSheet />
      <RecipeDetailSheet />
    </>
  );
}

/** Tonight's pick and the rail, the weekly challenge, the cooked counter and
 *  rotation, the Recipes, Workouts and Products panels and the detail
 *  sheets. Their strings are in the lazy `discover` chunk, loaded first so
 *  nothing renders a raw key. */
export async function mountDiscover(): Promise<void> {
  await ensureDiscoverStrings();
  mountOnce("discover-fit-root", FitPicks);
  mountOnce("discover-challenge-root", ChallengePanel);
  mountOnce("discover-activity-root", ActivityPanel);
  mountOnce("discover-recipes-root", RecipesPanel);
  mountOnce("discover-panel-workouts", WorkoutsPanel);
  mountOnce("discover-panel-products", ProductsPanel);
  mountOnce("discover-sheets-root", DiscoverSheets);
}

/** The type tab became `panel` (the panels load on their first visit). */
export function showDiscoverPanel(panel: DiscoverPanel): void {
  showPanel(panel);
}

/** The Discover tab was opened (the recipes load on the first time). */
export function discoverTabOpened(): void {
  noteTabOpened();
}
