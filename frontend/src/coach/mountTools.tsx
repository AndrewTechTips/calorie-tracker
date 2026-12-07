// Mounts the fasting sheet and the Damage Control card (UPGRADE_PLAN.md Phase
// 3.6a): one island, mounted the first time either is needed. The card
// renders in its host (where the static card was); the sheet portals to
// <body> (Sheet does that).
import { useSyncExternalStore } from "react";
import { mountIsland } from "../react/island";
import { DamageControlCard } from "./DamageControlCard";
import { FastingSheet } from "./FastingSheet";

// Whether the fasting sheet is open: a store rather than component state, so
// an open asked for before the island's first render is not lost.
let fastingOpen = false;
const listeners = new Set<() => void>();
function setFastingOpen(open: boolean) {
  if (open === fastingOpen) return;
  fastingOpen = open;
  for (const fn of listeners) fn();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

function ToolsIsland() {
  const open = useSyncExternalStore(subscribe, () => fastingOpen);
  return (
    <>
      <DamageControlCard />
      <FastingSheet open={open} onClose={() => setFastingOpen(false)} />
    </>
  );
}

let mounted = false;

export function mountTools(): { openFasting: () => void } {
  if (!mounted) {
    const host = document.getElementById("damage-control-root");
    if (host) {
      mountIsland(host, ToolsIsland, {});
      mounted = true;
    }
  }
  return { openFasting: () => setFastingOpen(true) };
}

/** Sign-out: closeAllSheets() closes it; this keeps the flag in step. */
export function closeFasting(): void {
  setFastingOpen(false);
}
