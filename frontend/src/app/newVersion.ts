// An app left open while a new version is published runs the one before, and
// the parts of it that were not downloaded yet are no longer on the server:
// some screens would not open. So it asks which version is out, and starts
// over on it when nobody would notice, and nothing would be lost.
import { requestsUnderWay } from "../api/api";
import { isAppScrollLocked } from "../shell/scrollLock";

const HOUR = 60 * 60 * 1000;
/** Coming and going between two apps asks once. */
const ASK_AGAIN_MS = 60_000;
/** Away this long: what was being sent has arrived. */
const AWAY_MS = 10_000;
/** Nobody at a screen left on. */
const IDLE_MS = 5 * 60_000;
const KEY = "ironlog_started_over";

/** What names the version: the first script of the page, called after what is
 *  in it and in everything it loads. None in development. */
export const versionIn = (html: string): string | null => html.match(/\/assets\/(start-[\w-]+\.js)"/)?.[1] ?? null;
const mine = () => versionIn(document.querySelector('script[src*="/assets/start-"]')?.outerHTML ?? "");

let newer: string | null = null;
let askedAt = Number.NEGATIVE_INFINITY;
let touchedAt = Number.NEGATIVE_INFINITY;

async function ask(): Promise<void> {
  if (performance.now() - askedAt < ASK_AGAIN_MS) return;
  askedAt = performance.now();
  try {
    const answer = await fetch(new URL(".", location.href), { cache: "no-store" });
    const out = answer.ok ? versionIn(await answer.text()) : null;
    if (out) newer = out === mine() ? null : out;
  } catch {
    // offline: the next time
  }
}

const onScreen = (node: Element) => node.getClientRects().length > 0;
/** Nothing open, typed, offered or still being sent. A password field is
 *  someone signing in, or choosing a new one from the link in an email, which
 *  works only once. */
function nothingToLose(): boolean {
  if (isAppScrollLocked() || requestsUnderWay()) return false;
  if ([...document.querySelectorAll('[role="dialog"], .ob-host > *, #toast-action, input[type="password"]')].some(onScreen)) return false;
  const typed = [...document.querySelectorAll<HTMLInputElement>("input:not([type=checkbox], [type=radio], [type=range], [type=file]), textarea")];
  return !typed.some((field) => field.value !== "" && onScreen(field));
}

function startOver(): void {
  if (!newer || !nothingToLose()) return;
  try {
    // Once for each version: if it is still the old page that comes, it stays.
    if (sessionStorage.getItem(KEY) === newer) return;
    sessionStorage.setItem(KEY, newer);
  } catch {
    return;
  }
  location.reload();
}

export function initNewVersion(): void {
  if (!mine()) return;
  const touched = () => {
    touchedAt = performance.now();
  };
  for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, touched, { capture: true, passive: true });

  /** Unless they have begun to do something meanwhile. */
  const ifUntouched = async () => {
    const since = performance.now();
    await ask();
    if (!document.hidden && touchedAt < since) startOver();
  };
  let away: ReturnType<typeof setTimeout> | undefined;
  document.addEventListener("visibilitychange", () => {
    clearTimeout(away);
    if (!document.hidden) void ifUntouched();
    else if (newer) away = setTimeout(() => document.hidden && startOver(), AWAY_MS);
  });
  setInterval(async () => {
    await ask();
    if (performance.now() - touchedAt > IDLE_MS) startOver();
  }, HOUR);
  // A part of the app could not be downloaded.
  window.addEventListener("vite:preloadError", () => {
    askedAt = Number.NEGATIVE_INFINITY;
    void ask().then(startOver);
  });

  // With no worker yet (sw.js asks for the page afresh), the browser may have
  // opened its own copy. Not when the address said where to go, or brought a
  // sign-in: it has been read already.
  const [opened] = performance.getEntriesByType("navigation");
  if (opened && !/[?#]./.test(opened.name) && !navigator.serviceWorker?.controller) void ifUntouched();
}
