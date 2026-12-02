// The Train tab's React parts (UPGRADE_PLAN.md Phase 3.2), loaded with a
// dynamic import the first time the tab is shown. Never imports js/app.js.
import { mountIsland } from "../react/island";
import { MuscleMap } from "./MuscleMap";

let mounted = false;

export function mountTrain(): void {
  if (mounted) return;
  const root = document.getElementById("muscle-map-root");
  if (!root) return;
  mounted = true;
  mountIsland(root, MuscleMap, {});
}
