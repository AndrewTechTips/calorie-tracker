// Mounts the recap sheet's island (UPGRADE_PLAN.md Phase 3.4f). The Sheet
// portals to <body>; the host only anchors the root.
import { mountIsland } from "../react/island";
import { WeeklyRecap } from "./WeeklyRecap";

let unmount: (() => void) | null = null;

export function mountRecap(): void {
  if (unmount) return;
  const host = document.getElementById("weekly-recap-root");
  if (!host) return;
  unmount = mountIsland(host, WeeklyRecap, {});
}
