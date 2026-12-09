// The 3D Ollie (UPGRADE_PLAN.md Phase 3.6d; was js/ollie3d.js): the
// <model-viewer> rendering assets/ollie_model.glb, his animation state
// machine, the tap-to-poke reaction, the camera snap-back, the backdrop
// parallax and the idle teardown. No React import: the chat (chatStore.ts),
// the pet (petModel.ts) and the coach sheet (coachSheet.ts) call it at any
// time, and OllieStage.tsx hands it the elements once they are rendered
// (`attach`). Until then every animation call is a no-op and the bubble,
// which is a store (speechBubble.ts), already works.
//
// What Ollie SAYS when poked is petModel.ts's (setPokeResponder): this file
// knows the mechanics, not the meaning.
import { bubbleLifetimeFor, dismissBubble, hideTyping, REACTION_BUBBLE_MIN_MS, resetBubble, showBubble } from "./speechBubble";

/** The model-viewer API this file uses (the element is a CDN web component,
 *  loaded on demand by js/modelViewerLoader.js). */
export interface ModelViewerElement extends HTMLElement {
  loaded?: boolean;
  availableAnimations?: string[];
  animationName?: string;
  currentTime: number;
  paused?: boolean;
  duration?: number;
  cameraOrbit: string;
  updateComplete: Promise<unknown>;
  play(options?: { repetitions?: number }): void;
}

export type PetState = "idle" | "thinking" | "talking";
type ClipKey = PetState | "reaction" | "poke" | "greet";

// Read from assets/ollie_model.glb's own animations (5 baked skeletal
// clips). Re-check against `availableAnimations` after any model swap. Every
// clip had its ROOT-BONE TRANSLATION removed before shipping: the speech
// bubble is a hotspot on the rig, and a clip that moves the root drags it
// off his head (one was measured sliding him ~10% of his height sideways).
const ANIMATION_CLIPS: Record<ClipKey, string> = {
  idle: "idle",
  // No "thinking" clip: the calm gesture loop reads as "working on it" and
  // keeps thinking and talking continuous.
  thinking: "talking",
  talking: "talking",
  // A logged meal or drink: a wings-up cheer, the most-seen clip in the app.
  reaction: "celebrate",
  // A poke: the 6 s flex. The longest clip, deliberately: the one thing the
  // user does for its own sake, and the tap lock below lets it finish.
  poke: "flex",
  // Opening the sheet: a short startled head-turn, not the cheer.
  greet: "react",
};
/** If a future model names its clips differently: the closest match. */
const STATE_NAME_HINTS: Record<ClipKey, string[]> = {
  idle: ["idle", "breath", "rest"],
  thinking: ["talking", "think", "look", "curious"],
  talking: ["talking", "talk", "chat", "active"],
  reaction: ["celebrate", "cheer", "wave"],
  poke: ["flex", "curl", "bicep", "celebrate"],
  greet: ["react", "look", "curious", "greet", "wave"],
};
const VALID_STATES: PetState[] = ["idle", "thinking", "talking"];

/** Talking is a beat when a reply lands, never a lingering mode. */
export const TALKING_PULSE_MS = 2500;
/** The floor of the poke lock: past a double-fired pointerdown, under the
 *  gap between two deliberate taps. Once the clip runs, the lock widens to
 *  its real length, so a spam-tapping finger cannot restart the flex from
 *  frame zero (it did, nine times, before it had played once). Every
 *  rejected tap still gets the squash, so the input always registers. */
export const TAP_DEBOUNCE_MS = 620;
/** A bound on waiting for model-viewer's updateComplete (see playOneShot). */
const PLAY_SAFETY_TIMEOUT_MS = 120;
/** The sheet closed this long releases the model's geometry and textures:
 *  longer than any "closed it by accident" gap, inside one sitting. A
 *  teardown and remount re-parses the GLB, so not on every close. */
export const MODEL_IDLE_TEARDOWN_MS = 75000;
/** A one-shot is held for its own clip length plus a margin, clamped, then
 *  forced back to idle if 'finished' never arrived (a superseded clip, a
 *  torn-down element). One constant could not fit clips of 2 s and 6 s. */
export const REACTION_HOLD_MARGIN_MS = 140;
export const REACTION_HOLD_MIN_MS = 700;
export const REACTION_HOLD_MAX_MS = 7000;
export const REACTION_HOLD_FALLBACK_MS = 2200;
/** Read by the Progress tab's Ollie milestones (device-wide, like before). */
export const OLLIE_TAP_COUNT_KEY = "ollieTapCount";
/** Where the restricted orbit snaps back to once the user lets go: a pet
 *  faces you, it is not a spinning product viewer. */
const DEFAULT_CAMERA_ORBIT = "0deg 80deg 170%";
const CAMERA_SNAP_BACK_DELAY_MS = 650;
/** The backdrop's drift toward the pointer: a depth cue, kept small. */
const PARALLAX_MAX_PX = 14;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function recordOllieTap() {
  try {
    const count = Number(localStorage.getItem(OLLIE_TAP_COUNT_KEY) || "0") + 1;
    localStorage.setItem(OLLIE_TAP_COUNT_KEY, String(count));
  } catch {
    // Storage full or blocked: the milestone just does not count this one.
  }
}

function replayClass(node: HTMLElement, className: string) {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

export function reactionHoldMs(durationSeconds: number | undefined): number {
  const seconds = Number(durationSeconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return REACTION_HOLD_FALLBACK_MS;
  return Math.min(REACTION_HOLD_MAX_MS, Math.max(REACTION_HOLD_MIN_MS, seconds * 1000 + REACTION_HOLD_MARGIN_MS));
}

export interface OllieElements {
  model: ModelViewerElement;
  stage: HTMLElement;
  ambient: HTMLElement | null;
}

let model: ModelViewerElement | null = null;
let stage: HTMLElement | null = null;
let ambient: HTMLElement | null = null;
let detachListeners: (() => void) | null = null;
let availableAnimations: string[] = [];
let currentState: PetState | null = "idle";
let isAnimating = false;
let pokeDebounceUntil = 0;
let pokeResponder: (() => string | null) | null = null;
let talkTimer: ReturnType<typeof setTimeout> | undefined;
let reactionFinished: (() => void) | null = null;
let reactionSafetyTimer: ReturnType<typeof setTimeout> | undefined;
let cameraTimer: ReturnType<typeof setTimeout> | undefined;
let idleTeardownTimer: ReturnType<typeof setTimeout> | null = null;
let parallaxRaf = 0;
const parallaxTarget = { x: 0, y: 0 };
/** Non-null: the model is released and this is the path to put back. */
let releasedSrc: string | null = null;
/** The sheet asked for the model before the stage was rendered. */
let wantsModel = false;

function clipFor(key: ClipKey): string | null {
  const exact = ANIMATION_CLIPS[key];
  if (exact && availableAnimations.includes(exact)) return exact;
  const hints = STATE_NAME_HINTS[key] || [];
  return availableAnimations.find((name) => hints.some((hint) => name.toLowerCase().includes(hint))) || null;
}

function onLoad() {
  if (!model) return;
  availableAnimations = model.availableAnimations || [];
  PetController.setState("idle");
}

/** Abandons the one-shot in flight: its 'finished' listener, its safety
 *  timer and the flag. Every path that takes the model over calls it, or a
 *  dangling listener once left isAnimating stuck true and every later poke
 *  silently dropped. */
function interruptReaction() {
  if (reactionFinished && model) model.removeEventListener("finished", reactionFinished);
  reactionFinished = null;
  clearTimeout(reactionSafetyTimer);
  isAnimating = false;
}

/** The squash on the stage wrapper (never the model element: only
 *  model-viewer's camera may set that one's transform). */
function pokeBounce() {
  if (!stage) return;
  const node = stage;
  replayClass(node, "pet-reaction");
  setTimeout(() => node.classList.remove("pet-reaction"), 300);
}

/** Plays `clip` once. Setting animationName makes model-viewer's own update
 *  restart the clip with ITS default ({repetitions: Infinity}) after this
 *  code runs, so play({repetitions: 1}) must wait for updateComplete or it
 *  loses (a second poke used to flap forever). The wait is bounded: if a
 *  mixin never settles, a bare await would hang every later poke. Returns
 *  false when something else took the model over meanwhile. */
async function playOneShot(clip: string): Promise<boolean> {
  if (!model) return false;
  const viewer = model;
  viewer.animationName = clip;
  viewer.currentTime = 0;
  await Promise.race([viewer.updateComplete.catch(() => {}), new Promise((resolve) => setTimeout(resolve, PLAY_SAFETY_TIMEOUT_MS))]);
  if (model !== viewer || viewer.animationName !== clip) return false;
  viewer.play({ repetitions: 1 });
  return true;
}

function showReactionBubble(text: string | null) {
  if (!text) return;
  showBubble(text, { lifetimeMs: Math.max(REACTION_BUBBLE_MIN_MS, bubbleLifetimeFor(text)) });
}

function speakPoke() {
  showReactionBubble(pokeResponder ? pokeResponder() : null);
}

function teardownModel() {
  idleTeardownTimer = null;
  if (!model || releasedSrc) return;
  // Never blank Ollie in front of the user.
  if (document.getElementById("ai-coach-sheet")?.hidden === false) return;
  const src = model.getAttribute("src");
  if (!src) return;
  releasedSrc = src;
  PetController.reset();
  availableAnimations = [];
  currentState = null;
  model.removeAttribute("src");
}

export const PetController = {
  /** OllieStage.tsx, once its elements are in the document. Returns the
   *  detach (the island never unmounts, but StrictMode runs it twice). */
  attach(elements: OllieElements): () => void {
    detachListeners?.();
    model = elements.model;
    stage = elements.stage;
    ambient = elements.ambient;
    // The model starts released: its path is data-src, so the idle-time
    // warm-up never decodes a glTF for a sheet nobody opened (measured as a
    // 1.6 s main-thread block after boot). remount() sets src.
    if (!model.getAttribute("src") && model.dataset.src) releasedSrc = model.dataset.src;
    const viewer = model;
    const stageEl = stage;
    const cleanups: (() => void)[] = [];
    const on = <K extends string>(target: EventTarget, type: K, fn: EventListener) => {
      target.addEventListener(type, fn);
      cleanups.push(() => target.removeEventListener(type, fn));
    };

    // pointerdown, not click: he reacts the instant he is poked. The orbit
    // drag starts from the same pointerdown; disable-tap keeps it from also
    // nudging the camera.
    on(viewer, "pointerdown", () => {
      recordOllieTap();
      PetController.react({ clip: "poke", spamGuard: true, onSettled: speakPoke });
    });
    // Backgrounding the app pauses model-viewer's render loop, so a one-shot
    // in flight never fires 'finished'. Reset on the way out (and again on
    // the way back in, harmlessly).
    on(document, "visibilitychange", () => PetController.reset());

    // Desktop only, and not under reduced motion: on touch, pointermove is
    // noise during a drag and the frame budget is tightest.
    if (ambient && !reducedMotion() && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      const backdrop = ambient;
      on(stageEl, "pointermove", (event) => {
        const rect = stageEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const e = event as PointerEvent;
        parallaxTarget.x = ((e.clientX - rect.left) / rect.width - 0.5) * PARALLAX_MAX_PX;
        parallaxTarget.y = ((e.clientY - rect.top) / rect.height - 0.5) * PARALLAX_MAX_PX;
        if (parallaxRaf) return;
        parallaxRaf = requestAnimationFrame(() => {
          parallaxRaf = 0;
          backdrop.style.transform = `translate3d(${parallaxTarget.x}px, ${parallaxTarget.y}px, 0)`;
        });
      });
    }

    // model-viewer is defined later (a CDN script). On a cached parse it can
    // have loaded before this runs, so check `loaded` as well as listening.
    let live = true;
    void customElements.whenDefined("model-viewer").then(() => {
      if (!live) return;
      if (viewer.loaded) onLoad();
      on(viewer, "load", onLoad);
      on(viewer, "camera-change", (event) => {
        if ((event as CustomEvent<{ source?: string }>).detail?.source !== "user-interaction") return;
        clearTimeout(cameraTimer);
        cameraTimer = setTimeout(() => {
          viewer.cameraOrbit = DEFAULT_CAMERA_ORBIT;
        }, CAMERA_SNAP_BACK_DELAY_MS);
      });
    });

    if (wantsModel) PetController.remount();

    const detach = () => {
      live = false;
      for (const fn of cleanups) fn();
      if (detachListeners === detach) detachListeners = null;
      if (model === viewer) {
        interruptReaction();
        model = null;
        stage = null;
        ambient = null;
      }
    };
    detachListeners = detach;
    return detach;
  },

  /** Every open of the sheet: cancels an armed teardown, and loads the model
   *  if it is released (or remembers to, if the stage is not rendered yet). */
  remount(): void {
    PetController.cancelIdleTeardown();
    if (!model) {
      wantsModel = true;
      return;
    }
    wantsModel = false;
    if (!releasedSrc) return;
    const src = releasedSrc;
    releasedSrc = null;
    model.setAttribute("src", src);
  },

  /** Every close: releases the model after MODEL_IDLE_TEARDOWN_MS unless
   *  the sheet is reopened first. The WebGL context itself stays (it is
   *  model-viewer's shared singleton); the scene, textures and clips go. */
  scheduleIdleTeardown(): void {
    wantsModel = false;
    if (!model || releasedSrc) return;
    if (idleTeardownTimer) clearTimeout(idleTeardownTimer);
    idleTeardownTimer = setTimeout(teardownModel, MODEL_IDLE_TEARDOWN_MS);
  },

  cancelIdleTeardown(): void {
    if (idleTeardownTimer) clearTimeout(idleTeardownTimer);
    idleTeardownTimer = null;
  },

  /** Loops the clip for a state, or holds the last pose if there is none
   *  (never a CSS transform on the model: it fights the camera). */
  setState(next: PetState): void {
    if (!VALID_STATES.includes(next)) return;
    currentState = next;
    if (!model) return;
    const clip = clipFor(next);
    if (!clip) return;
    // thinking and talking share a clip: re-assigning it would snap and
    // restart (there is nothing to crossfade against), so let it flow.
    if (model.animationName === clip && !model.paused) return;
    interruptReaction();
    model.animationName = clip;
    model.currentTime = 0;
    model.play({ repetitions: Number.POSITIVE_INFINITY });
  },

  getState(): PetState | null {
    return currentState;
  },

  /** A one-shot: a poke (`spamGuard`), a log celebrated, the sheet's greet.
   *  The line shows at once, never after the clip. A poke inside the lock
   *  only squashes; anything else always wins and starts fresh. */
  react({ onSettled, clip: clipKey = "reaction", spamGuard = false }: { onSettled?: () => void; clip?: ClipKey; spamGuard?: boolean } = {}): void {
    const now = performance.now();
    if (spamGuard && now < pokeDebounceUntil) {
      pokeBounce();
      return;
    }
    if (spamGuard) pokeDebounceUntil = now + TAP_DEBOUNCE_MS;
    interruptReaction();
    onSettled?.();
    if (!model || reducedMotion()) return;
    pokeBounce();
    const clip = clipFor(clipKey);
    if (!clip) return;
    const viewer = model;
    isAnimating = true;
    playOneShot(clip)
      .then((started) => {
        if (!started) return;
        const finished = () => {
          clearTimeout(reactionSafetyTimer);
          isAnimating = false;
          if (reactionFinished === finished) reactionFinished = null;
          // A reply that took over meanwhile keeps the model.
          if (currentState !== "talking" && currentState !== "thinking") PetController.setState("idle");
        };
        reactionFinished = finished;
        viewer.addEventListener("finished", finished, { once: true });
        // The clip's real length is known now: the poke lock covers all of
        // it, and the safety timer outlasts it rather than cutting it.
        const holdMs = reactionHoldMs(viewer.duration);
        if (spamGuard) pokeDebounceUntil = performance.now() + holdMs;
        reactionSafetyTimer = setTimeout(() => {
          if (reactionFinished !== finished) return;
          viewer.removeEventListener("finished", finished);
          finished();
        }, holdMs);
      })
      .catch(() => {
        clearTimeout(reactionSafetyTimer);
        isAnimating = false;
        reactionFinished = null;
      });
  },

  isAnimating(): boolean {
    return isAnimating;
  },

  /** Ollie says a line: the bubble, a talking beat, its own fade-out. */
  speak(text: string, { isError = false }: { isError?: boolean } = {}): void {
    showBubble(text, { error: isError, lifetimeMs: bubbleLifetimeFor(text) });
    PetController.setState("talking");
    clearTimeout(talkTimer);
    talkTimer = setTimeout(() => {
      // Unless the next exchange already moved on to thinking.
      if (currentState === "talking") PetController.setState("idle");
    }, TALKING_PULSE_MS);
  },

  /** The typing dots while a reply is on its way; always replaced. */
  showTyping(): void {
    showBubble("", { typing: true });
    PetController.setState("thinking");
  },

  hideTyping(): void {
    hideTyping();
  },

  /** A log celebrated: the line at once, the cheer in the background. Safe
   *  with the sheet closed: the line is there when it opens. */
  celebrate(text: string): void {
    PetController.react({ onSettled: () => showReactionBubble(text) });
  },

  /** The sheet opening: the head-turn and what he last saw logged. */
  greet(): void {
    PetController.react({ clip: "greet", onSettled: speakPoke });
  },

  dismissBubble(): void {
    dismissBubble();
  },

  /** Back to idle with no bubble, every timer cleared. */
  reset(): void {
    clearTimeout(talkTimer);
    interruptReaction();
    pokeDebounceUntil = 0;
    resetBubble();
    PetController.setState("idle");
  },

  /** What a poke says (petModel.ts's recall line), or nothing. */
  setPokeResponder(fn: (() => string | null) | null): void {
    pokeResponder = typeof fn === "function" ? fn : null;
  },
};

/** For tests: forget everything module-level. */
export function resetOllieForTests(): void {
  detachListeners?.();
  model = null;
  stage = null;
  ambient = null;
  availableAnimations = [];
  currentState = "idle";
  isAnimating = false;
  pokeDebounceUntil = 0;
  pokeResponder = null;
  releasedSrc = null;
  wantsModel = false;
  idleTeardownTimer = null;
}
