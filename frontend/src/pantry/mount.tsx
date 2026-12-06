// Mounts the Pantry's island (UPGRADE_PLAN.md Phase 3.5a): the heading is
// portalled into its own host above Ready now, the chips and the list render
// in theirs, the two sheets portal to <body> (Sheet does that). Both hosts
// draw no box (`display: contents`), so the screen's layout is unchanged.
import { mountIsland } from "../react/island";
import { PantryIsland } from "./PantryScreen";

let unmount: (() => void) | null = null;

export function mountPantry(): void {
  if (unmount) return;
  const headHost = document.getElementById("pantry-head-root");
  const listHost = document.getElementById("pantry-list-root");
  if (!headHost || !listHost) return;
  unmount = mountIsland(listHost, PantryIsland, { headHost });
}
