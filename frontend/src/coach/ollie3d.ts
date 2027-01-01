// The 3D Ollie: the <model-viewer> rendering ollie.glb (built by design/ollie/), his
// animation state machine, the camera snap-back and the idle teardown. What a touch
// does, his gaze and his pastimes are life.ts's. No React import: the chat
// (chatStore.ts), the pet (petModel.ts) and the coach sheet (coachSheet.ts) call it
// at any time, and OllieStage.tsx hands it the elements once they are rendered
// (`attach`). Until then every animation call is a no-op and the bubble, which is a
// store (speechBubble.ts), already works.
//
// What Ollie SAYS when poked is petModel.ts's (setPokeResponder): this file
// knows the mechanics, not the meaning.
import { frameOllie, HEAD_TOP, roomOn } from "./framing";
import { type BubbleGo, bubbleLifetimeFor, dismissBubble, getBubble, hideTyping, REACTION_BUBBLE_MIN_MS, resetBubble, showBubble, subscribeBubble } from "./speechBubble";
import { getWardrobe, type Look, lookOf, PLACES, subscribeWardrobe, THINGS, thing } from "./wardrobe";

/** The model-viewer API this file uses (the element is a CDN web component,
 *  loaded on demand by modelViewerLoader.ts). */
export interface ModelViewerElement extends HTMLElement {
  loaded?: boolean;
  availableAnimations?: string[];
  animationName?: string;
  currentTime: number;
  paused?: boolean;
  duration?: number;
  cameraOrbit: string;
  cameraTarget: string;
  getFieldOfView(): number;
  getCameraOrbit(): { radius: number };
  getCameraTarget(): { x: number; y: number };
  updateHotspot(config: { name: string; position?: string }): void;
  jumpCameraToGoal(): void;
  updateComplete: Promise<unknown>;
  play(options?: { repetitions?: number }): void;
}

export type PetState = "idle" | "thinking" | "talking";
/** The movements ollie.glb has, by name. What each is for: design/ollie/README.md. */
export const CLIPS = ["idle", "tired", "thinking", "talking", "wave", "react", "celebrate", "flex", "eat", "drink", "cuddle", "tickle", "fiveL", "fiveR", "hug", "lift", "tug", "yawn", "fluff", "peer", "spin"] as const;
export type Clip = (typeof CLIPS)[number];

const VALID_STATES: PetState[] = ["idle", "thinking", "talking"];

/** Talking is a beat when a reply lands, never a lingering mode: the clip
 *  once through. */
export const TALKING_PULSE_MS = 4000;
/** The floor of the poke lock: past a double-fired pointerdown, under the
 *  gap between two deliberate taps. Once the clip runs, the lock widens to
 *  its real length, so a spam-tapping finger cannot restart the flex from
 *  frame zero (it did, nine times, before it had played once). Every
 *  rejected tap still gets the squash, so the input always registers. */
export const TAP_DEBOUNCE_MS = 620;
/** A bound on waiting for model-viewer's updateComplete (see playOneShot). */
const PLAY_SAFETY_TIMEOUT_MS = 120;
/** The sheet closed this long releases the model's geometry and clips:
 *  longer than any "closed it by accident" gap, inside one sitting. A
 *  teardown and remount re-parses the GLB, so not on every close. */
export const MODEL_IDLE_TEARDOWN_MS = 75000;
/** A one-shot is held for its own clip length plus a margin, clamped, then
 *  forced back to idle if 'finished' never arrived (a superseded clip, a
 *  torn-down element). */
export const REACTION_HOLD_MARGIN_MS = 140;
export const REACTION_HOLD_MIN_MS = 700;
export const REACTION_HOLD_MAX_MS = 7000;
export const REACTION_HOLD_FALLBACK_MS = 2200;
/** How far the user may turn him. The distance is not theirs to change
 *  (disable-zoom); it is framing.ts's, and these must only leave it free. */
export const CAMERA_MIN = "-25deg 75deg 1m";
export const CAMERA_MAX = "25deg 85deg 30m";
const orbitAt = (distance: number) => `0deg 80deg ${distance.toFixed(3)}m`;
/** After the viewer has taken in a new size itself (it waits a moment too). */
const REFRAME_MS = 150;
/** Once the user lets go of him he turns back: a pet faces you, it is not a
 *  spinning product viewer. */
const CAMERA_SNAP_BACK_DELAY_MS = 650;

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** sounds.ts, once his sheet is loaded: this file comes with the first screen,
 *  his sounds do not. */
let sing: (clip: Clip) => void = () => {};
export const setVoice = (voice: typeof sing): void => {
  sing = voice;
};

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
}

let model: ModelViewerElement | null = null;
let stage: HTMLElement | null = null;
let detachListeners: (() => void) | null = null;
let availableAnimations: string[] = [];
let currentState: PetState | null = "idle";
let isAnimating = false;
/** Stroked: this clip goes on until he is let go of. */
let isHeld = false;
/** The one-shot in flight is his hello: what he is asked to do meanwhile
 *  (his opening line comes in the same instant) waits for its end. */
let isGreeting = false;
/** A hello asked for before the model was there to give it. */
let owedGreeting: Clip | null = null;
/** A bad day: he rests sleepy. */
let isTired = false;
let pokeDebounceUntil = 0;
let pokedAt = Number.NEGATIVE_INFINITY;
/** Given what he would say to that touch, if anything. */
type PokeResponder = (line?: string | null) => string | null;
let pokeResponder: PokeResponder | null = null;
let talkTimer: ReturnType<typeof setTimeout> | undefined;
let reactionFinished: (() => void) | null = null;
let reactionSafetyTimer: ReturnType<typeof setTimeout> | undefined;
let cameraTimer: ReturnType<typeof setTimeout> | undefined;
let idleTeardownTimer: ReturnType<typeof setTimeout> | null = null;
/** Straight at him, from as far as the screen asks for. */
let facing = orbitAt(4);
/** Non-null: the model is released and this is the path to put back. */
let releasedSrc: string | null = null;
/** The sheet asked for the model before the stage was rendered. */
let wantsModel = false;
/** An opening that waits before it loads him. */
let remountTimer: ReturnType<typeof setTimeout> | null = null;

const has = (clip: Clip) => availableAnimations.includes(clip);
const clipOf = (state: PetState): Clip => (state === "idle" && isTired ? "tired" : state);

// ------------------------------------------------------------- what he wears
/** Each thing is a node of ollie.glb, wear_<id> (one hung on two joints has
 *  another, wear_<id>_1), and there it is a speck: if model-viewer ever hides
 *  its scene from us, he simply has nothing on. */
const WORN = /^wear_([a-z]+)/;
const SPECK = 1e-4;
const POP_MS = 320;
interface SceneNode {
  name: string;
  visible: boolean;
  scale: { setScalar(value: number): void };
}
interface Scene {
  traverse(fn: (node: SceneNode) => void): void;
  queueRender?(): void;
}
const hatOf = ({ head }: Look): number => (head && thing(head).height) || 0;
const TALLEST_HAT = Math.max(...THINGS.map(({ height = 0 }) => height));
export const sceneOf = (viewer: ModelViewerElement): Scene | undefined => {
  const key = Object.getOwnPropertySymbols(viewer).find((symbol) => symbol.description === "scene");
  return key && (viewer as unknown as Record<symbol, Scene>)[key];
};
let dressedIn: Look = {};
let popping = 0;

/** Puts on him what is worn now, or held up to him. What was not there a
 *  moment ago pops on, unless he only just came (`still`). */
function dress(still = false) {
  if (!model?.loaded) return;
  const scene = sceneOf(model);
  if (!scene) return;
  const look = lookOf(getWardrobe());
  const before = Object.values(dressedIn);
  const on = new Set(Object.values(look).filter(Boolean));
  const arriving: SceneNode[] = [];
  scene.traverse((node) => {
    const id = WORN.exec(node.name)?.[1];
    if (!id) return;
    const wearing = on.has(id as never);
    node.visible = wearing;
    node.scale.setScalar(wearing ? 1 : SPECK);
    if (wearing && !still && !before.includes(id as never)) arriving.push(node);
  });
  const hat = hatOf(look);
  if (still || hat !== hatOf(dressedIn)) {
    model.updateHotspot({ name: "hotspot-speech", position: `0 ${(HEAD_TOP + hat).toFixed(2)} 0.2` });
    if (!still) frame(false);
  }
  dressedIn = look;
  cancelAnimationFrame(popping);
  if (arriving.length && !reducedMotion()) {
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, now - start) / POP_MS);
      // Past its size and back to it.
      const back = t - 1;
      const size = 1 + 2.7 * back ** 3 + 1.7 * back ** 2;
      for (const node of arriving) node.scale.setScalar(Math.max(SPECK, size));
      scene.queueRender?.();
      if (t < 1) popping = requestAnimationFrame(step);
    };
    step(start);
  }
  scene.queueRender?.();
}

/** Puts the camera where he fits (framing.ts); at once, or gliding there. */
function frame(jump: boolean) {
  if (!model?.loaded || !stage) return;
  const room = roomOn(stage);
  if (!room) return;
  const hat = room.dressing ? TALLEST_HAT : hatOf(lookOf(getWardrobe()));
  const { distance, targetX, targetY, feet } = frameOllie({ ...room, hat }, model.getFieldOfView());
  // The ground comes along (Grove.tsx).
  const grove = document.getElementById("ollie-ambient-bg")?.style;
  grove?.setProperty("--floor", `${Math.round(feet)}px`);
  grove?.setProperty("--dock", `${Math.round(room.bottom)}px`);
  facing = orbitAt(distance);
  model.cameraTarget = `${targetX.toFixed(3)}m ${targetY.toFixed(3)}m 0m`;
  model.cameraOrbit = facing;
  if (jump) void model.updateComplete.then(() => model?.jumpCameraToGoal());
}

function onLoad() {
  if (!model) return;
  availableAnimations = model.availableAnimations || [];
  dress(true);
  frame(true);
  const hello = owedGreeting;
  owedGreeting = null;
  // Not simply idle: he may have been asked something while he was loading.
  // After his hello, though, not before it: he would come out of it half-way.
  if (hello) PetController.react({ clip: hello, greeting: true });
  else PetController.setState(currentState ?? "idle");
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
  isGreeting = false;
  isHeld = false;
}

function loop(clip: Clip) {
  if (!model) return;
  interruptReaction();
  model.animationName = clip;
  model.currentTime = 0;
  model.play({ repetitions: Number.POSITIVE_INFINITY });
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
async function playOneShot(clip: Clip): Promise<boolean> {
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

function speakPoke(line?: string | null) {
  showReactionBubble(pokeResponder ? pokeResponder(line) : null);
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

function dropRemount(): void {
  if (remountTimer) clearTimeout(remountTimer);
  remountTimer = null;
}

export const PetController = {
  /** OllieStage.tsx, once its elements are in the document. Returns the
   *  detach (the island never unmounts, but StrictMode runs it twice). */
  attach(elements: OllieElements): () => void {
    detachListeners?.();
    model = elements.model;
    stage = elements.stage;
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

    // Backgrounding the app pauses model-viewer's render loop, so a one-shot
    // in flight never fires 'finished'. Reset on the way out (and again on
    // the way back in, harmlessly).
    on(document, "visibilitychange", () => PetController.reset());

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
          viewer.cameraOrbit = facing;
        }, CAMERA_SNAP_BACK_DELAY_MS);
      });
    });

    // The screen turned, the keyboard up, the sheet opened, a longer question
    // typed, his wardrobe there or gone: he moves over.
    if (typeof ResizeObserver !== "undefined") {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let wasOpen = false;
      let mustJump = false;
      const later = (jump: boolean) => {
        clearTimeout(timer);
        mustJump ||= jump; // his first line comes while the sheet's opening waits
        timer = setTimeout(() => {
          frame(mustJump);
          mustJump = false;
        }, REFRAME_MS);
      };
      const sizes = new ResizeObserver(() => {
        const open = stageEl.offsetHeight > 0;
        const opened = open && !wasOpen;
        wasOpen = open;
        if (open) later(opened);
      });
      const byId = (id: string) => document.getElementById(id);
      for (const node of [stageEl, byId("ollie-pet-hud"), byId("ai-coach-suggestions")?.parentElement, byId("ollie-wardrobe")]) if (node) sizes.observe(node);
      // And down a little for a long answer (never jumping: he is in sight).
      cleanups.push(
        subscribeBubble(() => {
          const { phase } = getBubble();
          // While he is dressed, back up again when it is gone: all of him.
          const { open } = getWardrobe();
          if (!wasOpen || !(phase === "shown" || (phase === "hidden" && open))) return;
          // With the line it is about, not after it: its first words would be
          // behind the hearts for a moment. Once it is on the page, that is.
          if (phase === "shown") requestAnimationFrame(() => frame(mustJump));
          else later(false);
        }),
      );
      cleanups.push(() => {
        clearTimeout(timer);
        sizes.disconnect();
      });
    }

    cleanups.push(
      subscribeWardrobe(() => {
        const look = lookOf(getWardrobe());
        if (PLACES.some((place) => (look[place] ?? null) !== (dressedIn[place] ?? null))) dress();
      }),
    );

    if (wantsModel && !remountTimer) PetController.remount();

    const detach = () => {
      live = false;
      for (const fn of cleanups) fn();
      if (detachListeners === detach) detachListeners = null;
      if (model === viewer) {
        interruptReaction();
        model = null;
        stage = null;
      }
    };
    detachListeners = detach;
    return detach;
  },

  /** Every open of the sheet: cancels an armed teardown, and loads the model
   *  if it is released (or remembers to, if the stage is not rendered yet).
   *  `after`: how long to wait first. Reading the model holds the page up for
   *  a moment, which is seen if the sheet is still coming up. */
  remount(after = 0): void {
    PetController.cancelIdleTeardown();
    dropRemount();
    wantsModel = true;
    if (after && (!model || releasedSrc)) {
      remountTimer = setTimeout(() => PetController.remount(), after);
      return;
    }
    if (!model) return;
    wantsModel = false;
    if (!releasedSrc) return;
    const src = releasedSrc;
    releasedSrc = null;
    model.setAttribute("src", src);
  },

  /** Every close: releases the model after MODEL_IDLE_TEARDOWN_MS unless
   *  the sheet is reopened first. The WebGL context itself stays (it is
   *  model-viewer's shared singleton); the scene and its clips go. */
  scheduleIdleTeardown(): void {
    wantsModel = false;
    dropRemount();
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
    if (!model || isGreeting || isHeld) return;
    const clip = clipOf(next);
    if (!has(clip)) return;
    // Already playing: assigning it again would snap back to its start.
    if (model.animationName === clip && !model.paused) return;
    loop(clip);
  },

  /** Goes on with `clip` until release(): what he is asked to do meanwhile
   *  waits. False where nothing moves. */
  hold(clip: Clip): boolean {
    if (!model || reducedMotion() || !has(clip)) return false;
    loop(clip);
    sing(clip);
    isHeld = true;
    return true;
  },
  release(): void {
    if (!isHeld) return;
    isHeld = false;
    PetController.setState(currentState ?? "idle");
  },
  isHeld(): boolean {
    return isHeld;
  },

  getState(): PetState | null {
    return currentState;
  },

  /** How he rests: as ever, or sleepy (OllieStage.tsx, from his mood). */
  setTired(tired: boolean): void {
    if (tired === isTired) return;
    isTired = tired;
    if (currentState === "idle" && !isAnimating) PetController.setState("idle");
  },

  /** Touched. Inside the lock of the last one it only squashes him, unless it
   *  is `elsewhere` on him. Whether he did it. */
  poke({ clip, line, elsewhere = false }: { clip: Clip; line?: string | null; elsewhere?: boolean }): boolean {
    const now = performance.now();
    if (now < (elsewhere ? pokedAt + TAP_DEBOUNCE_MS : pokeDebounceUntil)) {
      pokeBounce();
      return false;
    }
    pokedAt = now;
    pokeDebounceUntil = now + TAP_DEBOUNCE_MS;
    PetController.react({ clip, spamGuard: true, onSettled: () => speakPoke(line) });
    return true;
  },

  /** A one-shot: a poke (`spamGuard`), a log celebrated, his hello
   *  (`greeting`), something he does by himself (`quiet`). The line shows at
   *  once, never after the clip. It always wins over what he was doing. */
  react({ onSettled, clip, spamGuard = false, greeting = false, quiet = false }: { onSettled?: () => void; clip: Clip; spamGuard?: boolean; greeting?: boolean; quiet?: boolean }): void {
    interruptReaction();
    onSettled?.();
    // A hello still waiting for him to load is heard when he gives it.
    if (!quiet && !(greeting && !availableAnimations.length && !reducedMotion())) sing(clip);
    if (reducedMotion()) return;
    if (greeting && !availableAnimations.length) owedGreeting = clip;
    if (!model) return;
    if (!greeting && !quiet) pokeBounce();
    if (!has(clip)) return;
    const viewer = model;
    isAnimating = true;
    isGreeting = greeting;
    playOneShot(clip)
      .then((started) => {
        // Taken over by something else, which has its own flags by now.
        if (!started) return;
        const finished = () => {
          clearTimeout(reactionSafetyTimer);
          isAnimating = false;
          isGreeting = false;
          if (reactionFinished === finished) reactionFinished = null;
          // What he was asked to do meanwhile, if anything.
          PetController.setState(currentState ?? "idle");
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
        isGreeting = false;
        reactionFinished = null;
      });
  },

  isAnimating(): boolean {
    return isAnimating;
  },
  /** There, and nobody has asked him anything. */
  isResting(): boolean {
    return !!model?.loaded && !releasedSrc && currentState === "idle" && !isAnimating && !isHeld;
  },
  isTired(): boolean {
    return isTired;
  },

  /** Ollie says a line: the bubble, a talking beat, its own fade-out. */
  /** `stays`: until something else is said, or a tap. So does a line with a
   *  button, which nobody should have to race for. */
  speak(text: string, { isError = false, stays = false, go = null }: { isError?: boolean; stays?: boolean; go?: BubbleGo | null } = {}): void {
    showBubble(text, { error: isError, go, lifetimeMs: stays || go ? null : bubbleLifetimeFor(text) });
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

  /** A log answered: the line at once, the movement in the background. Safe
   *  with the sheet closed: the line is there when it opens. */
  answer(text: string, clip: Clip): void {
    PetController.react({ clip, onSettled: () => showReactionBubble(text) });
  },

  /** The sheet opening: a wave, or what goes with what was just logged, and
   *  what he remembers of it (or `line`). */
  greet(clip: Clip = "wave", line?: string): void {
    PetController.react({ clip, greeting: true, onSettled: line ? () => showReactionBubble(line) : () => speakPoke() });
  },

  dismissBubble(): void {
    dismissBubble();
  },

  /** Back to idle with no bubble, every timer cleared. */
  reset(): void {
    clearTimeout(talkTimer);
    interruptReaction();
    owedGreeting = null;
    pokeDebounceUntil = pokedAt = Number.NEGATIVE_INFINITY;
    resetBubble();
    PetController.setState("idle");
  },

  /** What a poke says (petModel.ts's recall line), or nothing. */
  setPokeResponder(fn: PokeResponder | null): void {
    pokeResponder = typeof fn === "function" ? fn : null;
  },
};
