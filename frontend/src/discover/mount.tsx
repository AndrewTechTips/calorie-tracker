// Discover's React tree (UPGRADE_PLAN.md Phase 3.3). index.ts, itself
// lazy-loaded the first time the tab is warmed or opened, mounts it; nothing
// here is in the first-load bundle. Never imports src/main.ts.
//
// One island for the whole tab (#discover-root) and one for its sheets. The
// type tabs and the three panels keep the ids and classes they had as static
// markup, so style.css and anything addressing them are unchanged.
import { type KeyboardEvent, useRef } from "react";
import { mountIsland } from "../react/island";
import { ActivityPanel, ChallengePanel } from "./ActivityPanel";
import { CookModeSheet } from "./CookMode";
import { ExerciseDetailSheet, PlanDetailSheet, RecipeDetailSheet } from "./DetailSheets";
import { type DiscoverPanel, noteTabOpened, showPanel, useDiscover } from "./discoverStore";
import { FitPicks } from "./FitPicks";
import { ensureDiscoverStrings, useDT } from "./i18n";
import { ProductsPanel } from "./ProductsPanel";
import { RecipesPanel } from "./RecipesPanel";
import { WorkoutsPanel } from "./WorkoutsPanel";

const TABS = [
  { panel: "recipes", label: "discover.tabRecipes" },
  { panel: "workouts", label: "discover.tabWorkouts" },
  { panel: "products", label: "discover.tabProducts" },
] as const satisfies readonly { panel: DiscoverPanel; label: string }[];

/** Recipes / Workouts / Products. Arrow keys, Home and End move between
 *  them, as in any tab list. */
function TypeTabs() {
  const dt = useDT();
  const { panel } = useDiscover();
  const list = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((tab) => tab.panel === panel);
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % TABS.length
        : event.key === "ArrowLeft"
          ? (index - 1 + TABS.length) % TABS.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? TABS.length - 1
              : -1;
    const tab = TABS[next];
    if (!tab) return;
    event.preventDefault();
    showPanel(tab.panel);
    list.current?.querySelector<HTMLElement>(`[data-type="${tab.panel}"]`)?.focus();
  };

  return (
    <div className="pill-tabs" id="discover-type-tabs" role="tablist" ref={list} onKeyDown={onKeyDown}>
      {TABS.map((tab) => {
        const selected = tab.panel === panel;
        return (
          <button
            key={tab.panel}
            type="button"
            className={selected ? "pill-tab active" : "pill-tab"}
            id={`discover-tab-${tab.panel}`}
            data-type={tab.panel}
            role="tab"
            aria-selected={selected}
            aria-controls={`discover-panel-${tab.panel}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => showPanel(tab.panel)}
          >
            {dt(tab.label)}
          </button>
        );
      })}
    </div>
  );
}

/** Tonight's pick and the rail, the weekly challenge, the type tabs and the
 *  Recipes (cooked counter, rotation, shelves and search), Workouts and
 *  Products panels. A panel loads its lists on its first visit. */
export function DiscoverView() {
  const { panel } = useDiscover();
  const panelProps = (name: DiscoverPanel) => ({
    className: "discover-panel",
    id: `discover-panel-${name}`,
    role: "tabpanel",
    "aria-labelledby": `discover-tab-${name}`,
    hidden: panel !== name,
  });
  return (
    <>
      <div id="discover-fit-root">
        <FitPicks />
      </div>
      <div id="discover-challenge-root">
        <ChallengePanel />
      </div>
      <TypeTabs />
      <div {...panelProps("recipes")}>
        <div id="discover-activity-root">
          <ActivityPanel />
        </div>
        <div id="discover-recipes-root">
          <RecipesPanel />
        </div>
      </div>
      <div {...panelProps("workouts")}>
        <WorkoutsPanel />
      </div>
      <div {...panelProps("products")}>
        <ProductsPanel />
      </div>
    </>
  );
}

/** The recipe sheet hands off to cook mode in one store update, so both
 *  sheets change in the same commit and the scroll lock never lapses. */
function DiscoverSheets() {
  return (
    <>
      <PlanDetailSheet />
      <ExerciseDetailSheet />
      <RecipeDetailSheet />
      <CookModeSheet />
    </>
  );
}

let mounted = false;

/** Mounts the tab and its sheets, once. Their strings are in the lazy
 *  `discover` chunk, loaded first so nothing renders a raw key. */
export async function mountDiscover(): Promise<void> {
  await ensureDiscoverStrings();
  if (mounted) return;
  const root = document.getElementById("discover-root");
  if (!root) return;
  mounted = true;
  mountIsland(root, DiscoverView, {});
  const sheets = document.createElement("div");
  sheets.id = "discover-sheets-root";
  document.body.append(sheets);
  mountIsland(sheets, DiscoverSheets, {});
}

/** The Discover tab was opened (the recipes load on the first time). */
export function discoverTabOpened(): void {
  noteTabOpened();
}
