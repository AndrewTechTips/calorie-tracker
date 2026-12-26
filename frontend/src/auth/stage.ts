// The sign-in screen's staging: the opening, the lamp's own pull, and Ollie's
// reactions. What moves on these elements (their state classes, data-mood,
// the bubble) is this module's alone: never render it from React. Every call
// is a no-op while the screen is not mounted.
import { type CoreKey, t } from "../i18n";

// Per device, not per account: whether this phone has seen the long opening.
const INTRO_SEEN_KEY = "ironlog_auth_intro_seen";
const BUBBLE_MS_PER_CHAR = 55;
const BUBBLE_MIN_MS = 2200;
const BUBBLE_MAX_MS = 5200;
const FIELD = "input, select, textarea";

let root: HTMLElement | null = null;
const part = <E extends Element = HTMLElement>(selector: string): E | null => root?.querySelector<E>(selector) ?? null;
const ollie = () => part(".auth-ollie");
const lamp = () => part(".lamp-toggle");

const reduceMotion = (): boolean => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

// Ollie's lines, all sayable: plain text, no placeholders.
type Line = Extract<CoreKey, `auth.ollie${string}`>;
const line = t as (key: Line) => string;

// --- The bubble. Every line goes through here, so one is never hidden by the
// timer of the one before it.
let bubbleTimer = 0;

export function say(key: Line, { hold = true } = {}): void {
  const bubble = part(".auth-ollie-bubble");
  const words = bubble?.querySelector("span");
  if (!bubble || !words) return;
  clearTimeout(bubbleTimer);
  words.textContent = line(key);
  bubble.hidden = false;
  // A frame later: a transition cannot start from display:none.
  requestAnimationFrame(() => bubble.classList.add("is-visible"));
  if (!hold) return;
  bubbleTimer = window.setTimeout(hush, Math.min(BUBBLE_MAX_MS, Math.max(BUBBLE_MIN_MS, words.textContent.length * BUBBLE_MS_PER_CHAR)));
}

function hush(): void {
  const bubble = part(".auth-ollie-bubble");
  if (!bubble) return;
  clearTimeout(bubbleTimer);
  bubble.classList.remove("is-visible");
  bubbleTimer = window.setTimeout(() => {
    bubble.hidden = true;
  }, 300); // its fade
}

// --- Mood and one-shot reactions
export function setMood(mood: string): void {
  const el = ollie();
  if (el) el.dataset.mood = mood;
}

let reacting = false;
/** One hop. Not restarted by a second call, so hammering the tabs is one hop. */
export function react(): void {
  const el = ollie();
  if (!el || reduceMotion() || reacting) return;
  reacting = true;
  el.classList.add("is-reacting");
  const done = () => {
    el.classList.remove("is-reacting");
    reacting = false;
  };
  part(".auth-ollie-svg")?.addEventListener("animationend", done, { once: true });
  window.setTimeout(done, 900); // animationend never comes to a hidden tab
}

/** Wings over the eyes while a password field is in use. */
export function hideEyes(hiding: boolean): void {
  ollie()?.classList.toggle("is-hiding", hiding);
  if (hiding) say("auth.olliePassword");
  else hush();
}

export function celebrate(): void {
  setMood("happy");
  react();
  say("auth.ollieSuccess", { hold: false });
}

/** He leaves the frame with the card. */
export function leave(): void {
  if (!reduceMotion()) ollie()?.classList.add("is-leaving");
}

export function reset(): void {
  ollie()?.classList.remove("is-leaving", "is-hiding", "is-reacting");
  reacting = false;
  setMood("content");
  hush();
}

// --- The opening
let introTimers: number[] = [];
let introDone = false;
/** Poked before he had said hello. */
let answered = false;

const after = (ms: number, fn: () => void) => introTimers.push(window.setTimeout(fn, ms));
function clearIntro(): void {
  introTimers.forEach(clearTimeout);
  introTimers = [];
}

/** Every animation in the opening ends on the element's own resting state, so
 *  ending it early is just cancelling it. */
export function finishIntro(): void {
  if (introDone || !root) return;
  introDone = true;
  clearIntro();
  root.classList.add("intro-done");
  lamp()?.classList.remove("lamp-flare", "pulling");
}

function seenBefore(): boolean {
  try {
    const seen = Boolean(localStorage.getItem(INTRO_SEEN_KEY));
    localStorage.setItem(INTRO_SEEN_KEY, "1");
    return seen;
  } catch {
    return false;
  }
}

/** The long opening the first time on a device, the same at a quarter of the
 *  length after that. */
export function playIntro(): void {
  if (!root) return;
  const seen = seenBefore();
  const hello: Line = seen ? "auth.ollieWelcomeBack" : "auth.ollieWelcome";
  introDone = false;
  answered = false;
  clearIntro();
  root.classList.remove("intro-done");
  reset();

  if (reduceMotion()) {
    setMood("awake"); // nothing below will wake him
    say(hello);
    introDone = true;
    return;
  }
  root.classList.toggle("is-fast", seen);
  root.classList.add("has-intro");

  const beat = seen ? 170 : 620;
  // The lamp shows what it does by doing it. It does not touch the theme.
  after(beat * 0.55, () => {
    pullLamp();
    lamp()?.classList.add("lamp-flare");
    after(beat * 1.5, () => lamp()?.classList.remove("lamp-flare", "pulling"));
  });
  // He rises with his eyes shut, then opens them ("awake" matches none of the
  // moods in style.css, which is what leaves the open eyes showing).
  after(beat * 1.45, () => setMood("awake"));
  after(beat * 2, () => {
    // Not over his line about a password that is already being typed, nor over
    // his answer to a poke.
    if (!answered && !ollie()?.classList.contains("is-hiding")) say(hello);
  });
  after(beat * 2.6, finishIntro);
}

/** Swings the lamp, again from the start if it is already swinging. */
export function pullLamp(): void {
  const el = lamp();
  if (!el) return;
  el.classList.remove("pulling");
  void el.offsetWidth;
  el.classList.add("pulling");
}

// --- Wiring
const POKE_LINES = ["auth.olliePoke", "auth.olliePoke2", "auth.olliePoke3"] as const;

export function attachStage(section: HTMLElement): void {
  root = section;
  const on = { capture: true, passive: true };
  // On the click, not the press: ending the opening moves what is still
  // sliding in, and the button would leave from under the finger mid-press.
  section.addEventListener("click", finishIntro, on);
  section.addEventListener("keydown", finishIntro, on);

  // Poking him: never the same line twice running, and after a while he
  // stops answering.
  let last: Line | null = null;
  let pokes = 0;
  let lastAt = 0;
  part(".auth-ollie-svg")?.addEventListener("pointerdown", () => {
    react();
    answered = true;
    const now = Date.now();
    pokes = now - lastAt > 6000 ? 1 : pokes + 1;
    lastAt = now;
    if (pokes > 6) return;
    if (pokes > 3) {
      say("auth.olliePokeSpam");
      return;
    }
    const pool = POKE_LINES.filter((key) => key !== last);
    const next = pool[Math.floor(Math.random() * pool.length)] ?? POKE_LINES[0];
    last = next;
    say(next);
  });

  // The field in use stays above the keyboard, and Ollie makes room for it
  // (data-focused): a full-size owl would push the button under.
  section.addEventListener("focusin", (e) => {
    const field = e.target as HTMLElement;
    if (!field.matches(FIELD)) return;
    section.dataset.focused = "1";
    field.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  section.addEventListener("focusout", () => {
    // Not while moving between two fields.
    window.setTimeout(() => {
      const now = document.activeElement;
      if (!now || !section.contains(now) || !now.matches(FIELD)) delete section.dataset.focused;
    }, 60);
  });
}
