// Mounts the meal suggester's island. The sheet
// portals to <body>; the host only anchors the root.
import { mountIsland } from "../react/island";
import { MealSuggesterSheet } from "./MealSuggesterSheet";

let mounted = false;

export function mountSuggester(): void {
  if (mounted) return;
  const host = document.getElementById("meal-suggester-root");
  if (!host) return;
  mountIsland(host, MealSuggesterSheet, {});
  mounted = true;
}
