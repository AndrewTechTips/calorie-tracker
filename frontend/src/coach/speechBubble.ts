// Ollie's speech bubble. A store with no React import: the controller, the chat
// and the pet write to it at any time, even before the coach sheet's island has
// rendered, and OllieStage.tsx draws it inside the 3D model's hotspot.
//
// One bubble, only the latest line. It owns its own lifetime: every line
// schedules its own fade-out, and a new line cancels whatever fade or timer
// the previous one left running (the old "stuck and overlapping bubbles"
// bug was a stale timer hiding a fresh line).

/** A line stays up for a reading-speed estimate, within these bounds, so a
 *  short "OK!" does not linger and a long reply is not yanked away. */
export const BUBBLE_AUTO_HIDE_FLOOR_MS = 3800;
export const BUBBLE_AUTO_HIDE_CEIL_MS = 9000;
export const BUBBLE_MS_PER_CHAR = 55;
/** A reaction (a log celebrated, a poke) is a bigger, rarer beat. */
export const REACTION_BUBBLE_MIN_MS = 5500;
/** Longer than the 0.28 s fade-out: hides the bubble if animationend never
 *  comes (the sheet closed mid-fade, so nothing animates). */
export const BUBBLE_OUT_FALLBACK_MS = 600;

export function bubbleLifetimeFor(text: string): number {
  return Math.min(BUBBLE_AUTO_HIDE_CEIL_MS, Math.max(BUBBLE_AUTO_HIDE_FLOOR_MS, (text || "").length * BUBBLE_MS_PER_CHAR));
}

export type BubblePhase = "hidden" | "shown" | "out";

export interface BubbleGo {
  label: string;
  act: () => void;
}

export interface BubbleState {
  phase: BubblePhase;
  text: string;
  typing: boolean;
  error: boolean;
  /** A button under the line. */
  go: BubbleGo | null;
  /** Bumped by every new line: the bubble remounts, so its pop replays. */
  key: number;
}

const initial: BubbleState = { phase: "hidden", text: "", typing: false, error: false, go: null, key: 0 };
let state = initial;
const listeners = new Set<() => void>();
function set(next: BubbleState) {
  state = next;
  for (const fn of listeners) fn();
}
export function subscribeBubble(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function getBubble(): BubbleState {
  return state;
}

let hideTimer: ReturnType<typeof setTimeout> | undefined;
let outTimer: ReturnType<typeof setTimeout> | undefined;
function clearTimers() {
  clearTimeout(hideTimer);
  clearTimeout(outTimer);
}

/** A line, or the typing dots. `lifetimeMs` schedules its own fade-out;
 *  null keeps it up until something replaces it (the typing dots always
 *  are). Typing keeps the last line's text, hidden, as the old DOM did. */
export function showBubble(text: string, { typing = false, error = false, lifetimeMs = null as number | null, go = null as BubbleGo | null } = {}): void {
  clearTimers();
  set({ phase: "shown", text: typing ? state.text : text, typing, error, go, key: state.key + 1 });
  if (lifetimeMs !== null) hideTimer = setTimeout(dismissBubble, lifetimeMs);
}

/** The typing dots off, the bubble left as it is (a line follows at once). */
export function hideTyping(): void {
  if (state.typing) set({ ...state, typing: false });
}

/** Fades the current line out (the auto-hide, or a tap on the bubble). */
export function dismissBubble(): void {
  clearTimers();
  if (state.phase !== "shown") return;
  const key = state.key;
  set({ ...state, phase: "out" });
  outTimer = setTimeout(() => bubbleFadedOut(key), BUBBLE_OUT_FALLBACK_MS);
}

/** The fade-out ended (animationend, or its fallback). A newer line since
 *  then is left alone. */
export function bubbleFadedOut(key: number): void {
  if (state.key !== key || state.phase !== "out") return;
  clearTimeout(outTimer);
  set({ ...state, phase: "hidden" });
}

/** Hidden at once, no fade, every timer cancelled. `forget` also drops the
 *  last line's text (sign-out: it was the last account's). */
export function resetBubble({ forget = false } = {}): void {
  clearTimers();
  set({ ...state, phase: "hidden", typing: false, error: false, go: null, text: forget ? "" : state.text });
}
