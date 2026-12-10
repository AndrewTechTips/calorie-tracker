// The AI Coach sheet's entry (UPGRADE_PLAN.md Phase 3.6c; replaces
// js/coachChat.js). js/app.js lazy-imports this on the first tap of the header
// avatar or the status banner and calls initCoachChat(), which takes over
// both. The 2D layer is CoachLayer.tsx; the 3D Ollie is OllieStage.tsx and
// ollie3d.ts.
import { stopVoiceInput } from "../log/voiceInput";
import { PetController } from "./ollie3d";
import { openSheet, vibrate } from "../../js/ui.js";
import { mountIsland } from "../react/island";
import { openWeeklyRecapSheet } from "../recap/index";
import { resetChat, resetConversation, seedInsight } from "./chatStore";
import { CoachLayerIsland, resizeComposer, setHelpOpen } from "./CoachLayer";
import { computeInsight, waveOllie } from "./coachInsight";
import { PetHud } from "./petModel";

/** The avatar's tap flourish plays before the sheet opens (same as the
 *  settings and fasting header buttons). */
const PRESS_ANIMATION_MS = 220;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const insight = () => computeInsight();

function openCoachSheet(): void {
  // Fire-and-forget: model-viewer and the .glb, unless app.js's idle
  // warm-up already fetched them (memoised either way).
  void import("../../js/modelViewerLoader.js").then((mod) => mod.lazyLoadModelViewer());
  // Cancels an armed teardown of the model, or restores it if one ran.
  PetController.remount();
  openSheet("ai-coach-sheet");
  waveOllie();
  PetController.setState("idle");
  // The flourish, and a recall of what was just logged, from a clean idle.
  PetController.greet();
  // Opening the sheet is the acknowledgement the header dot asks for.
  PetHud.clearUnseenAction();
  void seedInsight(insight);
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
      onRecap: () => void openWeeklyRecapSheet(),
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
      PetHud.clearUnseenAction();
      setHelpOpen(false);
    }).observe(sheet, { attributes: true, attributeFilter: ["hidden"] });
  }

  const btn = document.getElementById("ai-coach-btn");
  let pressPending = false;
  btn?.addEventListener("click", () => {
    if (pressPending) return;
    vibrate(10);
    if (reducedMotion()) {
      openCoachSheet();
      return;
    }
    btn.classList.remove("pulse");
    void btn.offsetWidth;
    btn.classList.add("pulse");
    pressPending = true;
    setTimeout(() => {
      pressPending = false;
      openCoachSheet();
    }, PRESS_ANIMATION_MS);
  });

  // The dashboard's status banner is a preview of the same coach. It is a
  // role="button" div (its layout is shared with a static variant), so it
  // needs its own keyboard activation.
  const banner = document.getElementById("status-banner");
  banner?.addEventListener("click", openCoachSheet);
  banner?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    openCoachSheet();
  });
}

/** Sign-out: the conversation and the help panel; the sheet itself is
 *  closed by closeAllSheets(). */
export function resetCoachSheet(): void {
  resetChat();
  setHelpOpen(false);
}
