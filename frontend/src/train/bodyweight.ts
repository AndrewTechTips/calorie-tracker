// The bodyweight the cardio preview is priced at (UPGRADE_PLAN.md Phase 3.2c).
// Every equation is per kilogram, so the preview says nothing true without
// it. Fetched on the first open of the sheet, not at boot (most sessions log
// no cardio), and latched so a failure does not retry on every open. Until it
// arrives, and if it fails, the preview uses the same 70 kg the backend uses
// for a user with no weigh-in, so the two agree. The SAVED figure is always
// computed server-side from the real latest weigh-in.
import { useSyncExternalStore } from "react";
import { api } from "../../js/api.js";

export const FALLBACK_BODYWEIGHT_KG = 70; // mirrors workout_service.DEFAULT_BODYWEIGHT_KG

let kg = FALLBACK_BODYWEIGHT_KG;
let requested = false;
const listeners = new Set<() => void>();

export function ensureBodyweight(): void {
  if (requested) return;
  requested = true;
  api
    .listWeight()
    .then((rows: { weight_kg?: number }[] | null) => {
      const latest = Number(rows?.[0]?.weight_kg);
      if (latest > 0) {
        kg = latest;
        for (const fn of listeners) fn();
      }
    })
    .catch(() => {});
}

export function useBodyweight(): number {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => kg,
  );
}
