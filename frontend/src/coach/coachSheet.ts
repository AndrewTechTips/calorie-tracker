// The AI Coach sheet's entry (replaces
// js/coachChat.js). src/app/lazy.ts imports this on the first tap of the header
// avatar or the status banner, and calls initCoachChat() once. The 2D layer is CoachLayer.tsx; the 3D Ollie is OllieStage.tsx and
// ollie3d.ts.
import { stopVoiceInput } from "../log/voiceInput";
import { PetController } from "./ollie3d";
import { openSheet } from "../components/sheets";
import { mountIsland } from "../react/island";
import { couldNotOpen } from "../components/couldNotOpen";
import { openWeeklyRecapSheet } from "../recap/index";
import { resetChat, resetConversation, seedInsight } from "./chatStore";
import { CoachLayerIsland, resizeComposer, setHelpOpen } from "./CoachLayer";
import { computeInsight } from "./coachInsight";
import { PetHud } from "./petModel";
import { setWardrobeOpen } from "./wardrobe";

/** How long his sheet takes to come in (.sheet-ollie-3d's animation). */
const STEP_IN_MS = 450;

const insight = () => computeInsight();

/** Also the dashboard's status line's, which is a preview of the same coach. */
export function openCoachSheet(at?: "wardrobe"): void {
  // Fire-and-forget: model-viewer and the .glb, unless src/app/load.ts's idle
  // warm-up already fetched them (memoised either way).
  import("./modelViewerLoader").then((mod) => mod.lazyLoadModelViewer()).catch(() => {});
  // Cancels an armed teardown of the model, or restores it if one ran.
  PetController.remount(STEP_IN_MS);
  openSheet("ai-coach-sheet");
  PetController.setState("idle");
  // His hello, and a recall of what was just logged, from a clean idle.
  const wardrobe = at === "wardrobe";
  setWardrobeOpen(wardrobe);
  PetHud.greet({ wardrobe });
  // He says it here: not once more on the home screen.
  PetHud.heard();
  if (!wardrobe) void seedInsight(insight); // or once it is closed
  // scrollHeight reads 0 while the sheet was [hidden].
  resizeComposer();
}

let initialised = false;

export function initCoachChat(): void {
  if (initialised) return;
  initialised = true;

  const sheet = document.getElementById("ai-coach-sheet");
  const hudHost = document.getElementById("ollie-hud-root");
  const stageHost = document.getElementById("ollie-stage-root");
  const actions = document.getElementById("ollie-actions-root");
  const dock = document.getElementById("ollie-dock-root");
  const help = document.getElementById("ollie-help-root");
  if (sheet && hudHost && stageHost && actions && dock && help) {
    mountIsland(hudHost, CoachLayerIsland, {
      hosts: { stage: stageHost, actions, dock, help },
      onReset: () => resetConversation(insight),
      onDressed: () => {
        setWardrobeOpen(false);
        void seedInsight(insight);
      },
      onRecap: () => void openWeeklyRecapSheet().catch(couldNotOpen),
    });

    // However the sheet closes (X, swipe, backdrop, Back, sign-out): stop
    // the mic, put Ollie back to a clean idle (a one-shot still mid-flight
    // when model-viewer stops rendering never fires 'finished'), arm the
    // model's idle teardown, and close the help panel.
    new MutationObserver(() => {
      if (!sheet.hidden) return;
      stopVoiceInput();
      PetController.reset();
      PetController.scheduleIdleTeardown();
      PetHud.heard();
      setHelpOpen(false);
      setWardrobeOpen(false);
    }).observe(sheet, { attributes: true, attributeFilter: ["hidden"] });
  }
}

/** Sign-out: the conversation and the help panel; the sheet itself is
 *  closed by closeAllSheets(). */
export function resetCoachSheet(): void {
  resetChat();
  setHelpOpen(false);
}
