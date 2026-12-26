// What breaks in someone's app is written in the server's log, or nobody would
// know: what the browser said, where in the code, on which screen, in which
// browser. Not who, and nothing they typed: a message that quotes something is
// sent without the quote. A request that failed is not a fault of the app, and
// is not reported.
import { api } from "../api/api";
import { currentAccount } from "../data/accountStorage";
import { getView } from "../shell/views";

/** In one visit: the same fault again, or a flood of them, says nothing new. */
const MOST = 5;
const reported = new Set<string>();

/** "'log' is undefined" keeps the name; "sarmale cu smantana" does not stay. */
const withoutQuotes = (text: string) => text.replace(/(["'`]).*?\1/gs, (quoted) => (/^'[\w$.]{1,40}'$/.test(quoted) ? quoted : "'…'"));
/** An address can carry what was shared with the app, or a sign-in. */
const withoutAddresses = (text: string) => text.replace(/\b(?:https?|blob|data):[^\s)]*/g, (url) => url.split(/[?#]/)[0]?.match(/[^/]*$/)?.[0] ?? "");

const NO_CONNECTION = /^(Failed to fetch|Load failed|NetworkError.*)$/;

/** The fault as it is sent, or null when it is not this app's. `awaited`: from
 *  a promise nobody waited for. */
export function describeFault(fault: unknown, awaited = false): { message: string; stack: string } | null {
  if (!(fault instanceof Error) || "status" in fault || NO_CONNECTION.test(fault.message)) return null;
  // Cancelled, or not allowed by the user.
  if (fault.name === "AbortError" || fault.name === "NotAllowedError") return null;
  // What the app itself throws has words for the screen, such as a request
  // without an answer; a fault in the code has a name of its own.
  if (awaited && fault.name === "Error") return null;
  const stack = fault.stack ?? "";
  if (/(?:chrome|moz|safari-web)-extension:/.test(stack)) return null;
  const message = withoutAddresses(withoutQuotes(`${fault.name}: ${fault.message}`)).slice(0, 300);
  // Some browsers begin the stack with the message, quotes and all.
  const frames = stack.split("\n").filter((line) => /^\s*at |@/.test(line));
  return { message, stack: withoutAddresses(frames.map((line) => line.trim()).join("\n")).slice(0, 1500) };
}

function report(fault: unknown, awaited?: boolean): void {
  // Before the sign-in there is no one the server would listen to.
  if (!navigator.onLine || !currentAccount() || reported.size >= MOST) return;
  const said = describeFault(fault, awaited);
  if (!said) return;
  const key = said.message + said.stack.split("\n")[0];
  if (reported.has(key)) return;
  reported.add(key);
  const sheet = document.querySelector(".sheet-overlay:not([hidden])")?.id;
  api
    .reportFault({
      ...said,
      screen: [getView(), sheet].filter(Boolean).join(" > ").slice(0, 40),
      build: (import.meta.url.split(/[?#]/)[0]?.split("/").pop() ?? "").slice(0, 40),
      browser: navigator.userAgent.slice(0, 200),
    })
    .catch(() => {}); // a report that fails is not reported
}

export function initErrorReports(): void {
  window.addEventListener("error", (event) => report(event.error));
  window.addEventListener("unhandledrejection", (event) => report(event.reason, true));
}
