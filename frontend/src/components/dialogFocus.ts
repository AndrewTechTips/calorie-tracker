// What a screen reader and a keyboard need from anything that covers the page:
// to be taken into it when it opens, kept in it, and taken back when it closes.
// (The other half is in its markup: role="dialog", aria-modal, a name.)
import { useEffect, useLayoutEffect, type RefObject } from "react";
import { watchLayer } from "../shell/backButton";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Where the focus was when each dialog opened. */
const cameFrom = new WeakMap<Element, Element | null>();
const shown = (el: Element) => el.checkVisibility?.() ?? true;

/** `from`, or if that has gone with the dialog it was in (the + menu closes as
 *  it opens the logger), what had opened that dialog. */
function stillThere(from: Element | null): HTMLElement | null {
  let at = from;
  while (at && !shown(at)) {
    const dialog: Element | null = at.closest('[role="dialog"]');
    at = dialog ? (cameFrom.get(dialog) ?? null) : null;
  }
  return at instanceof HTMLElement && at !== document.body ? at : null;
}

/** Into `dialog` (itself, so its name is read out), unless something in it
 *  already has the focus. Returns the way back. */
export function enterDialog(dialog: HTMLElement): () => void {
  const from = document.activeElement;
  if (!dialog.contains(from)) {
    cameFrom.set(dialog, from);
    dialog.focus({ preventScroll: true });
  }
  return () => {
    // Something else opened meanwhile and has the focus: leave it there.
    const at = document.activeElement;
    if (at && at !== document.body && !dialog.contains(at)) return;
    stillThere(from)?.focus({ preventScroll: true });
  };
}

/** Tab goes round inside `dialog`. What is hidden in it is not a stop. */
export function keepTabInside(dialog: HTMLElement, event: KeyboardEvent): void {
  if (event.key !== "Tab") return;
  const stops = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => shown(el) && !el.closest("[inert]"));
  const first = stops[0];
  const last = stops[stops.length - 1];
  const at = document.activeElement;
  if (!first || !last) {
    event.preventDefault();
    dialog.focus();
  } else if (event.shiftKey && (at === first || at === dialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && at === last) {
    event.preventDefault();
    first.focus();
  }
}

/** The full-screen views, in the order they opened. A sheet can be over them. */
const views: HTMLElement[] = [];

/** Is `over` drawn above `under`? A sheet is above every full screen, except
 *  one that opens over sheets (.over-sheets): there the later in the page
 *  wins. */
const follows = (under: Element, over: Element) => Boolean(under.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING);
const sheetOver = (view: Element) =>
  [...document.querySelectorAll(".sheet-overlay:not([hidden])")].some((sheet) => !view.classList.contains("over-sheets") || follows(view, sheet));

/** Is a full screen drawn over this open sheet? */
export const viewOver = (sheet: Element): boolean => views.some((view) => view.classList.contains("over-sheets") && follows(sheet, view));

/** A full-screen view (.fullscreen-view): all of the above, and Escape. */
export function useFullscreenDialog(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void): void {
  useLayoutEffect(() => {
    if (ref.current) watchLayer(ref.current);
  }, [ref]);
  useLayoutEffect(() => {
    const view = ref.current;
    if (!open || !view) return;
    const back = enterDialog(view);
    views.push(view);
    return () => {
      views.splice(views.indexOf(view), 1);
      back();
    };
  }, [ref, open]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const view = ref.current;
      if (!view || view !== views[views.length - 1] || sheetOver(view)) return;
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
      } else keepTabInside(view, event);
    };
    // Before a sheet's own listener: the Escape that closes a sheet must not
    // find it already gone and close the view under it too.
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [ref, open, close]);
}
