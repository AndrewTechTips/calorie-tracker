// Ollie on the home screen: when he reacts, how, and what he says for a
// moment instead of the status line. No React; the
// view is OllieSays.tsx.
//
// What happened comes from petModel.ts, which the 3D Ollie reacts to as well.
// Here it waits until there is someone to see it: a dish cooked in Recipes, or
// a food logged from a form, is answered once the home screen is in front.
import { getPet, type Reaction, subscribePet } from "../coach/petModel";
import { bubbleLifetimeFor } from "../coach/speechBubble";
import { translate } from "../i18n/runtime";
import { subscribeWake } from "../shell/rest";
import { isAppScrollLocked } from "../shell/scrollLock";
import { getView } from "../shell/views";
import { type Day, getDay, subscribeDay } from "./day";
import { getWater, subscribeWater } from "./water";

export type Beat = "eat" | "drink" | "hop" | "cheer" | "dip";
export interface Saying {
  id: number;
  beat: Beat;
  /** What to say, the longest first; none is right, and then the status line
   *  stays. The view says the first that fits the room there is. */
  lines: readonly string[];
}

/** After a screen has faded in, or a sheet has gone. */
const SETTLE_MS = 350;
/** Later than this it would answer something long forgotten. */
const STALE_MS = 5 * 60_000;

// ---------------------------------------------------------------------- goals
export type Goal = "protein" | "water";
interface Water {
  total_ml: number;
  target_ml: number;
}
export function goalsMet({ targets, logs }: Pick<Day, "targets" | "logs">, water: Water): Set<Goal> {
  const met = new Set<Goal>();
  const protein = logs.reduce((sum, log) => sum + (log.protein || 0), 0);
  if (targets && targets.daily_protein > 0 && protein >= targets.daily_protein) met.add("protein");
  if (water.target_ml > 0 && water.total_ml >= water.target_ml) met.add("water");
  return met;
}

const BEATS: Record<Reaction["kind"], Beat> = { feed: "eat", hydrate: "drink", workout: "hop", gift: "cheer" };

/** `fresh`: the goals this very thing met. */
export function answerTo({ id, kind, undo, line, short }: Reaction, fresh: ReadonlySet<Goal>): Saying {
  if (undo) return { id, beat: "dip", lines: short ? [line, short] : [line] };
  // The status line itself says that the protein is there, and what is left.
  if (kind === "feed" && fresh.has("protein")) return { id, beat: "cheer", lines: [] };
  if (kind === "hydrate" && fresh.has("water")) return { id, beat: "cheer", lines: [translate("aiCoach.petWaterGoalLine")] };
  return { id, beat: BEATS[kind], lines: short ? [line, short] : [line] };
}

// ------------------------------------------------------------------ the store
let saying: Saying | null = null;
let answered = 0;
let met: ReadonlySet<Goal> = new Set();
let silence: ReturnType<typeof setTimeout> | undefined;
let settle: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const getSaying = () => saying;
export function subscribeSaying(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function say(next: Saying | null): void {
  if (saying === next) return;
  saying = next;
  clearTimeout(silence);
  if (next?.lines[0]) silence = setTimeout(() => say(null), bubbleLifetimeFor(next.lines[0]));
  for (const fn of listeners) fn();
}

/** The line shown does not fit: the next one, or the status line again. */
export function sayShorter(): void {
  if (saying) say({ ...saying, lines: saying.lines.slice(1) });
}

const waiting = (): Reaction | null => {
  const { reaction } = getPet();
  return reaction && reaction.id !== answered ? reaction : null;
};
/** The home screen is what somebody is looking at. */
export const seen = () => getView() === "dashboard" && !isAppScrollLocked() && !document.hidden;

function answer(): void {
  const reaction = waiting();
  if (!reaction || !seen()) return;
  answered = reaction.id;
  const now = goalsMet(getDay(), getWater());
  const fresh = new Set([...now].filter((goal) => !met.has(goal)));
  met = now;
  if (Date.now() - reaction.at < STALE_MS) say(answerTo(reaction, fresh));
}

/** The numbers moved. If that was the user's doing, what they did is announced
 *  right after: a goal met is only noted here when nothing was. */
function noteGoals(): void {
  queueMicrotask(() => {
    if (!waiting()) met = goalsMet(getDay(), getWater());
  });
}

export function initOllie(): void {
  subscribePet(() => {
    const { reaction } = getPet();
    // Taken back (a meal the server refused), heard in his own sheet, or
    // signed out.
    if (!reaction || (saying && reaction.id !== saying.id)) say(null);
    if (waiting()) queueMicrotask(answer);
  });
  subscribeDay(noteGoals);
  subscribeWater(noteGoals);
  subscribeWake(() => {
    clearTimeout(settle);
    settle = setTimeout(answer, SETTLE_MS);
  });
}
