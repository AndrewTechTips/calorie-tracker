// Mounts the Pantry's island (UPGRADE_PLAN.md Phase 3.5): the heading and
// Ready now are portalled into their own hosts, the chips and the list render
// in theirs, the sheets portal to <body> (Sheet does that). The hosts draw no
// box (`display: contents`), so the screen's layout is unchanged.
import { mountIsland } from "../react/island";
import { PantryIsland } from "./PantryScreen";

let unmount: (() => void) | null = null;

export function mountPantry(): void {
  if (unmount) return;
  const headHost = document.getElementById("pantry-head-root");
  const readyHost = document.getElementById("pantry-ready-root");
  const listHost = document.getElementById("pantry-list-root");
  if (!headHost || !readyHost || !listHost) return;
  unmount = mountIsland(listHost, PantryIsland, { headHost, readyHost });
}
