// Ollie on the home screen between one thing he reacts to (ollie.ts) and the
// next: his eyes go where you touch, and now and then he does some small thing
// by himself. Loaded once everything else is (src/app/load.ts).
//
// Something moving makes the phone draw the screen again, so each of these is
// about a second long, with nothing at all in between, and he stops doing them
// when the screen has been left alone for a while.
import { subscribeWake } from "../shell/rest";
import { getSaying, seen } from "./ollie";

export type Little = "blink" | "glance" | "tilt" | "wave" | "stretch" | "sigh";

/** After his two breaths and his blinks (style.css). */
const FIRST_MS = 10_000;
const NEXT_MS = 8000;
const UP_TO_MS = 8000;
/** Nobody has touched anything for this long: he keeps still. */
export const ALONE_MS = 75_000;
const LOOK_MS = 1300;

/** What he does next: nothing twice running, and nothing with eyes that are
 *  shut. Asleep, he only sighs. */
export function littleThing(face: string | undefined, last: Little | null, random = Math.random()): Little {
  if (face === "asleep") return "sigh";
  const all: Little[] = face === "happy" ? ["tilt", "wave", "stretch"] : ["blink", "glance", "tilt", "glance", "wave", "stretch"];
  const others = all.filter((one) => one !== last);
  return others[Math.floor(random * others.length)] as Little;
}

/** How far his pupils go, in the drawing's units, to look from `from` to `to`:
 *  they stay in the white. */
export function pupilsTowards(from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number } {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const far = Math.hypot(x, y);
  if (!far) return { x: 0, y: 0 };
  const much = Math.min(1, far / 90);
  return { x: (x / far) * much * (x < 0 ? 6 : 3.4), y: (y / far) * much * (y < 0 ? 6 : 3.6) };
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const him = () => document.getElementById("ollie-home");
const EASE = "cubic-bezier(0.3, 0.8, 0.4, 1)";
const turned = (...degrees: number[]) => degrees.map((by) => ({ transform: `rotate(${by}deg)` }));

let back: ReturnType<typeof setTimeout> | undefined;
/** A look, and back again: moving only as they set off and as they return. */
function look({ x, y }: { x: number; y: number }, ms = LOOK_MS): void {
  const pupils = him()?.querySelector<SVGElement>(".oh-pupils");
  if (!pupils) return;
  clearTimeout(back);
  pupils.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  back = setTimeout(() => {
    pupils.style.transform = "";
  }, ms);
}

function doLittle(what: Little, node: HTMLElement): void {
  const on = (part: string) => node.querySelector(part);
  switch (what) {
    case "blink":
      on(".oh-eyes-open")?.animate([{ transform: "none" }, { transform: "scaleY(0.1)" }, { transform: "none" }], { duration: 180, iterations: 2, easing: "ease-in-out" });
      break;
    case "glance": {
      const side = Math.random() < 0.5 ? { x: -6, y: -1 } : { x: 3.4, y: -1 };
      look(side, 900);
      break;
    }
    case "tilt":
      node.animate(turned(0, -7, -7, 0), { duration: 1300, easing: EASE });
      break;
    case "wave":
      // The other wing may be holding something.
      on(".oh-wing-r")?.animate(turned(0, -96, -70, -96, -70, 0), { duration: 1200, easing: "ease-in-out" });
      break;
    case "stretch":
      node.animate([{ transform: "none" }, { transform: "scale(1.05, 0.94)" }, { transform: "scale(0.96, 1.07)" }, { transform: "none" }], { duration: 900, easing: "ease-in-out" });
      break;
    case "sigh":
      node.animate([{ transform: "none" }, { transform: "scale(1.02, 1.05)" }, { transform: "none" }], { duration: 2400, easing: "ease-in-out" });
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
let touchedAt = 0;
let last: Little | null = null;

function plan(ms: number): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    // Not in sight, or left alone: until the next touch, or the screen is back.
    if (!seen() || performance.now() - touchedAt > ALONE_MS || reducedMotion()) return;
    const node = him();
    const face = document.getElementById("status-banner")?.dataset.face;
    // He is speaking or eating: that comes first.
    if (node && !getSaying() && !/\bis-/.test(node.className) && node.getBoundingClientRect().bottom > 0) {
      last = littleThing(face, last);
      doLittle(last, node);
    }
    plan(NEXT_MS + Math.random() * UP_TO_MS);
  }, ms);
}

let begun = false;
export function enliven(): void {
  if (begun) return;
  begun = true;
  const start = () => {
    touchedAt = performance.now();
    plan(FIRST_MS);
  };
  subscribeWake(start);
  document.addEventListener(
    "pointerdown",
    ({ clientX, clientY }) => {
      if (!seen() || reducedMotion()) return;
      const alone = performance.now() - touchedAt > ALONE_MS;
      touchedAt = performance.now();
      if (alone) plan(FIRST_MS);
      const box = him()?.getBoundingClientRect();
      if (!box || box.bottom < 0) return;
      look(pupilsTowards({ x: box.left + box.width / 2, y: box.top + box.height * 0.36 }, { x: clientX, y: clientY }));
    },
    { capture: true, passive: true },
  );
  start();
}
