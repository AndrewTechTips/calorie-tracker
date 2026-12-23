// The "Your week" recap sheet's entry (UPGRADE_PLAN.md Phase 3.4f; was
// js/weeklyRecap.js, now deleted). Two callers open it: the recap chip in
// the AI Coach sheet (src/coach/coachSheet.ts) and the Sunday push's deep link
// (src/app/lazy.ts, ?view=weekly_recap). React mounts on the first open only, so
// neither caller pays for it before then.
import { styled } from "../app/screenStyles";
import { openRecap } from "./recapStore";

let mounting: Promise<void> | null = null;

function ensureMounted(): Promise<void> {
  if (!mounting) {
    mounting = styled(import("./mount")).then((m) => m.mountRecap());
    // A failed chunk load (offline) may be retried by the next open.
    mounting.catch(() => {
      mounting = null;
    });
  }
  return mounting;
}

export function openWeeklyRecapSheet(): Promise<void> {
  return ensureMounted().then(openRecap);
}

