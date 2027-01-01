// Ollie, alive (his sheet only; loaded with it): what a touch does, by where
// it lands on him, his eyes on the finger, and what he does with himself when
// nobody asks him anything. ollie3d.ts plays the clips; this decides which.
//
// OllieStage.tsx calls bringToLife() once his elements are in the document.
import { vibrate } from "../lib/haptics";
import { chunkT } from "../i18n";
import { HEAD_TOP } from "./framing";
import { recordOllieTap } from "./ollieTaps";
import { type Clip, type ModelViewerElement, PetController, reducedMotion, sceneOf } from "./ollie3d";
import { bubbleLifetimeFor, getBubble, showBubble } from "./speechBubble";
import { getWardrobe, lookOf, type ThingId, thing } from "./wardrobe";

// ----------------------------------------------------------- where it landed
export type Spot = "head" | "face" | "belly" | "wingL" | "wingR" | "air";
/** In metres, from between his feet; x grows to the viewer's right. */
export interface Point {
  x: number;
  y: number;
}

/** His measures are ollie.glb's (design/ollie/), a finger's width generous.
 *  `held`: how far up what he has in his left wing goes. */
export function spotAt({ x, y }: Point, { hat = 0, held = 0 } = {}): Spot {
  if (Math.abs(x) < 0.42 && y > 1.04 && y < HEAD_TOP + 0.08 + hat) return "head";
  if (Math.abs(x) < 0.38 && y > 0.68 && y <= 1.04) return "face";
  if (Math.abs(x) <= 0.3 && y > 0.02 && y <= 0.68) return "belly";
  if (held && x < -0.3 && x > -1 && y > 0.05 && y < held) return "wingL";
  if (Math.abs(x) < 0.6 && y > 0.05 && y < 0.74) return x < 0 ? "wingL" : "wingR";
  return "air";
}

/** What he does with the thing in his left wing, and how high it reaches. */
const HELD: Partial<Record<ThingId, { clip: Clip; line: "teddy" | "dumbbell" | "balloon" | "carrot"; top: number }>> = {
  teddy: { clip: "hug", line: "teddy", top: 0.72 },
  dumbbell: { clip: "lift", line: "dumbbell", top: 0.6 },
  balloon: { clip: "tug", line: "balloon", top: 1.4 },
  carrot: { clip: "hug", line: "carrot", top: 0.66 },
};
const inHand = () => {
  const { hand } = lookOf(getWardrobe());
  return hand ? HELD[hand] : undefined;
};

/** Where on him (or beside him) a point of the screen is. */
function pointOn(viewer: ModelViewerElement, clientX: number, clientY: number): Point | null {
  const box = viewer.getBoundingClientRect();
  if (!box.height) return null;
  const metres = (2 * viewer.getCameraOrbit().radius * Math.tan((viewer.getFieldOfView() * Math.PI) / 360)) / box.height;
  const target = viewer.getCameraTarget();
  return { x: target.x + (clientX - box.left - box.width / 2) * metres, y: target.y - (clientY - box.top - box.height / 2) * metres };
}

// ---------------------------------------------------- left to his own devices
const FIRST_MS = 7000;
const QUIET_MS = 9000;
const UP_TO_MS = 8000;
/** After a touch, or while he is busy. */
const LATER_MS = 5000;

/** What he does next with himself; never the same twice running. */
export function pastime({ tired, held, hour, last }: { tired: boolean; held?: Clip; hour: number; last?: Clip }, random = Math.random()): Clip {
  const sleepy = tired || hour >= 22 || hour < 6;
  const all: Clip[] = tired ? ["yawn", "yawn", "fluff"] : ["fluff", "peer", "fluff", "peer", "yawn", "spin"];
  if (sleepy && !tired) all.push("yawn", "yawn", "yawn");
  if (held && !tired) all.push(held, held, held);
  const some = all.filter((clip) => clip !== last);
  return some[Math.min(some.length - 1, Math.floor(random * some.length))] ?? "fluff";
}

// ------------------------------------------------------------------ his gaze
const HEAD_AT = 0.95;
/** How near the glass your finger is, to him. The nearer, the more he turns. */
const FINGER_AT = 1.3;
const clamp = (v: number, by: number) => Math.max(-by, Math.min(by, v));
/** Radians, for his head; his eyes go half as far again. */
export function gazeTo({ x, y }: Point): { yaw: number; pitch: number } {
  return { yaw: clamp(Math.atan2(x, FINGER_AT), 0.42), pitch: clamp(Math.atan2(HEAD_AT - y, FINGER_AT), 0.3) };
}
const AHEAD = { yaw: 0, pitch: 0 };
/** At what you are writing to him. */
const DOWN = { yaw: 0, pitch: 0.24 };
const LOOK_BACK_MS = 1100;

interface Turning {
  name: string;
  rotation?: { set(x: number, y: number, z: number): void };
}

// ------------------------------------------------------------------- touched
/** Stroked for less than this, he still enjoys it this long. */
const CUDDLE_MS = 1800;
const HEART_EVERY_MS = 420;
const HEART = "M12 21C5 16 1.5 12.3 1.5 8.2A5.5 5.5 0 0 1 12 5.8a5.5 5.5 0 0 1 10.5 2.4C22.5 12.3 19 16 12 21z";
/** His face poked: a trick a time, in this order. */
const TRICKS: Clip[] = ["flex", "peer", "spin"];
/** The backdrop's drift toward the pointer: a depth cue, kept small. */
const PARALLAX_MAX_PX = 14;
type Words = Awaited<ReturnType<typeof chunkT<"progress">>>;

export function bringToLife(viewer: ModelViewerElement, stage: HTMLElement, backdrop: HTMLElement | null = null): () => void {
  const cleanups: (() => void)[] = [];
  const on = (target: EventTarget, type: string, fn: (event: never) => void, options?: AddEventListenerOptions) => {
    target.addEventListener(type, fn as EventListener, options);
    cleanups.push(() => target.removeEventListener(type, fn as EventListener, options));
  };
  let say: Words | null = null;
  chunkT("progress").then(
    (t) => {
      say = t;
    },
    () => {}, // offline: he reacts, without a word
  );

  // Turned by the app alone, no clip has these joints (make_ollie.py).
  let joints: Turning[] | null = null;
  let look = AHEAD;
  const now = { yaw: 0, pitch: 0 };
  let turning = 0;
  let lookBack: ReturnType<typeof setTimeout> | undefined;
  on(viewer, "load", () => {
    joints = null;
    Object.assign(now, AHEAD);
  });
  const turn = () => {
    if (turning || reducedMotion()) return;
    let before = performance.now();
    const step = (time: number) => {
      turning = 0;
      const scene = viewer.loaded ? sceneOf(viewer) : undefined;
      if (!scene) return;
      if (!joints) {
        const found: Turning[] = [];
        scene.traverse((node) => /^(gaze|peek[LR])$/.test(node.name) && found.push(node as unknown as Turning));
        joints = found;
      }
      const k = 1 - Math.exp(-Math.min(64, Math.max(0, time - before)) / 130);
      before = time;
      now.yaw += (look.yaw - now.yaw) * k;
      now.pitch += (look.pitch - now.pitch) * k;
      const there = Math.abs(look.yaw - now.yaw) + Math.abs(look.pitch - now.pitch) < 0.004;
      if (there) Object.assign(now, look);
      for (const { name, rotation } of joints) {
        const by = name === "gaze" ? 1 : 0.5;
        rotation?.set(now.pitch * by, now.yaw * by, 0);
      }
      scene.queueRender?.();
      if (!there) turning = requestAnimationFrame(step);
    };
    turning = requestAnimationFrame(step);
  };
  const lookAt = (where: typeof AHEAD) => {
    clearTimeout(lookBack);
    look = where;
    turn();
  };
  const rest = () => (writing() ? DOWN : AHEAD);
  const lookAway = (ms = LOOK_BACK_MS) => {
    clearTimeout(lookBack);
    lookBack = setTimeout(() => lookAt(rest()), ms);
  };
  const dock = document.getElementById("ollie-dock-root");
  const writing = () => document.activeElement?.id === "ai-coach-chat-input";
  if (dock) {
    on(dock, "focusin", () => writing() && lookAt(DOWN));
    on(dock, "focusout", () => lookAway(0));
  }

  let lastSpot: Spot = "air";
  let trick = 0;
  let turns = 0; // of the lines he has for a touch
  let touchedAt = Number.NEGATIVE_INFINITY;
  let cuddling: number | null = null; // since when
  let hearts: ReturnType<typeof setInterval> | undefined;
  let letGo: ReturnType<typeof setTimeout> | undefined;
  let finger: Point | null = null; // on the stage, in pixels
  let down: number | null = null;

  /** One of the two or three things he says to it, in turn. */
  const lineFor = (spot: "head" | "belly" | "wing" | "teddy" | "dumbbell" | "balloon" | "carrot") => say?.(`touch.${spot}${(turns++ % 2) + 1}` as "touch.head1") ?? null;

  const heart = () => {
    if (!PetController.isHeld() || !finger) return stopHearts();
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "ollie-love");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", HEART);
    svg.append(path);
    const size = 13 + Math.random() * 10;
    Object.assign(svg.style, { width: `${size}px`, height: `${size}px`, left: `${finger.x - size / 2 + (Math.random() - 0.5) * 46}px`, top: `${finger.y - 26}px` });
    svg.style.setProperty("--drift", `${(Math.random() - 0.5) * 40}px`);
    svg.addEventListener("animationend", () => svg.remove());
    stage.append(svg);
  };
  const stopHearts = () => {
    clearInterval(hearts);
    hearts = undefined;
  };

  /** Stroked: for as long as it lasts, and a little longer. */
  const cuddle = () => {
    cuddling = performance.now();
    clearTimeout(letGo);
    if (getBubble().phase === "hidden") {
      const line = lineFor("head");
      if (line) showBubble(line, { lifetimeMs: bubbleLifetimeFor(line) });
    }
    if (PetController.isHeld()) return;
    if (!PetController.hold("cuddle")) return;
    stopHearts();
    heart();
    hearts = setInterval(heart, HEART_EVERY_MS);
  };
  const endCuddle = () => {
    if (cuddling === null) return;
    const since = cuddling;
    clearTimeout(letGo);
    letGo = setTimeout(
      () => {
        cuddling = null;
        stopHearts();
        PetController.release();
      },
      Math.max(0, CUDDLE_MS - (performance.now() - since)),
    );
  };

  const follow = (event: PointerEvent) => {
    const box = stage.getBoundingClientRect();
    finger = { x: event.clientX - box.left, y: event.clientY - box.top };
    const point = pointOn(viewer, event.clientX, event.clientY);
    if (point) lookAt(gazeTo(point));
    return point;
  };

  // pointerdown, not click: he reacts the instant he is touched. On the way
  // down to model-viewer, so that stroking his head does not also turn him.
  on(
    viewer,
    "pointerdown",
    (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest?.(".ollie-speech-bubble") || (event.button ?? 0) > 0 || down !== null) return;
      const { head } = lookOf(getWardrobe());
      const held = inHand();
      const point = viewer.loaded ? follow(event) : null;
      const spot = point ? spotAt(point, { hat: (head && thing(head).height) || 0, held: held?.top }) : "face";
      down = event.pointerId ?? 0;
      touchedAt = performance.now();
      if (spot === "air") return; // he only looks
      recordOllieTap();
      vibrate(8);
      if (getBubble().typing) return; // thinking about your question
      if (spot === "head") {
        event.stopPropagation();
        cuddle();
      } else {
        const play = spot === "wingL" && held ? held : undefined;
        const clip: Clip = play?.clip ?? (spot === "belly" ? "tickle" : spot === "face" ? (TRICKS[trick % TRICKS.length] as Clip) : (`five${spot === "wingL" ? "L" : "R"}` as Clip));
        const line = spot === "face" ? null : lineFor(play?.line ?? (spot === "belly" ? "belly" : "wing"));
        const taken = PetController.poke({ clip, line, elsewhere: spot !== lastSpot });
        if (taken && spot === "face") trick++;
      }
      lastSpot = spot;
    },
    { capture: true },
  );
  const lifted = (event: PointerEvent) => {
    if (down === null || (event.pointerId ?? 0) !== down) return;
    down = null;
    endCuddle();
    lookAway();
  };
  on(window, "pointerup", lifted);
  on(window, "pointercancel", lifted);
  on(window, "pointermove", (event: PointerEvent) => {
    if (down !== null ? event.pointerId === down : event.pointerType === "mouse" && stage.contains(event.target as Node)) follow(event);
  });
  // The grove drifts towards the pointer. Not on touch: there it is noise
  // during a drag, and the frame budget is tightest.
  if (backdrop && !reducedMotion() && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    let drifting = 0;
    on(stage, "pointermove", ({ clientX, clientY }: PointerEvent) => {
      cancelAnimationFrame(drifting);
      drifting = requestAnimationFrame(() => {
        const box = stage.getBoundingClientRect();
        if (!box.width || !box.height) return;
        const by = (at: number, size: number) => (at / size - 0.5) * PARALLAX_MAX_PX;
        backdrop.style.transform = `translate3d(${by(clientX - box.left, box.width)}px, ${by(clientY - box.top, box.height)}px, 0)`;
      });
    });
  }
  on(stage, "pointerleave", (event: PointerEvent) => event.pointerType === "mouse" && down === null && lookAway(300));
  on(document, "visibilitychange", () => {
    down = null;
    cuddling = null;
    stopHearts();
  });

  // Only while his screen is open.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: Clip | undefined;
  const wait = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(amuse, ms);
  };
  const amuse = () => {
    const busy = down !== null || performance.now() - touchedAt < LATER_MS || document.hidden;
    if (busy || !PetController.isResting() || getBubble().phase !== "hidden" || getWardrobe().open || writing()) return wait(LATER_MS);
    last = pastime({ tired: PetController.isTired(), held: inHand()?.clip, hour: new Date().getHours(), last });
    PetController.react({ clip: last, quiet: true });
    wait(QUIET_MS + Math.random() * UP_TO_MS);
  };
  if (typeof ResizeObserver !== "undefined" && !reducedMotion()) {
    let open = false;
    const sizes = new ResizeObserver(() => {
      if (stage.offsetHeight > 0 === open) return;
      open = !open;
      if (open) wait(FIRST_MS);
      else clearTimeout(timer);
    });
    sizes.observe(stage);
    cleanups.push(() => sizes.disconnect());
  }

  return () => {
    for (const fn of cleanups) fn();
    for (const pending of [timer, lookBack, letGo]) clearTimeout(pending);
    stopHearts();
    cancelAnimationFrame(turning);
  };
}
