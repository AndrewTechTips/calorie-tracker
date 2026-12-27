// The bottom sheets: opening, stacking, drag-to-dismiss, closing them all
// (was js/ui.js). React sheets join through
// src/components/Sheet.tsx, which registers itself here.
import { enterDialog, keepTabInside } from "./dialogFocus";
import { lockAppScroll, releaseAppScroll, unlockAppScroll } from "../shell/scrollLock";

const el = (id: string) => document.getElementById(id);

// Static sheets that carry a .sheet-handle. This one list drives both the
// "is anything still open?" check that releases the page and drag-to-dismiss,
// so a static sheet left off it loses both. React sheets add themselves
// through registerSheet().
const SHEET_IDS: string[] = [
  "scan-sheet",
  "manual-sheet",
  "ai-coach-sheet",
  "routine-picker-sheet",
  "routine-editor-sheet",
  "plan-day-sheet",
  "routines-sheet",
  "cardio-sheet",
];

// The three whose shell is in index.html; the others are on Sheet.tsx, which
// has its own Escape and focus.
const STATIC_SHEETS = new Set(["scan-sheet", "manual-sheet", "ai-coach-sheet"]);
/** Where the focus was when each of them opened. */
const goBack = new Map<string, () => void>();

// Open sheets, in open order. The one underneath a newer sheet stops
// compositing its own backdrop blur while it is covered (see
// ".sheet-overlay.sheet-covered" in style.css).
let sheetStack: string[] = [];

function setSheetCovered(id: string, covered: boolean): void {
  el(id)?.classList.toggle("sheet-covered", covered);
}

const anyOpen = () => SHEET_IDS.some((sid) => el(sid)?.hidden === false);

const stillness = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** Marks a sheet as moving, for so long or until it is said again: see
 *  `.sheet select` in style.css. */
function moving(sheet: HTMLElement, forMs?: number): void {
  clearTimeout(stillness.get(sheet));
  sheet.setAttribute("data-moving", "");
  if (forMs !== undefined) {
    stillness.set(
      sheet,
      setTimeout(() => sheet.removeAttribute("data-moving"), forMs),
    );
  }
}

/** How long a sheet takes to come up (.sheet's animation, style.css). */
const COMING_UP_MS = 350;

export function openSheet(id: string): void {
  const overlay = el(id);
  if (!overlay) return;
  // A drag may have left inline styles on this sheet; start clean, or its
  // next entrance animation is silently overridden.
  const sheet = overlay.querySelector<HTMLElement>(".sheet");
  if (sheet) {
    sheet.style.transform = "";
    sheet.style.transition = "";
    sheet.style.animation = "";
    moving(sheet, COMING_UP_MS);
  }
  overlay.style.opacity = "";
  overlay.style.transition = "";
  overlay.hidden = false;
  // Every sheet shares one z-index, so the one opened last is moved to the
  // end of <body> to paint above the others. Only when it is not already
  // there: re-inserting a node is a real DOM mutation in the frame its
  // entrance animation starts.
  //
  // Never #ai-coach-sheet: it hosts <model-viewer>, and moving a connected
  // custom element disconnects and reconnects it, which tears down its
  // renderer and animation mixer mid-clip and leaves Ollie frozen until a
  // reload. It never stacks over another sheet and has its own z-index.
  if (id !== "ai-coach-sheet" && document.body.lastElementChild !== overlay) {
    document.body.appendChild(overlay);
  }
  const previousTop = sheetStack[sheetStack.length - 1];
  if (previousTop && previousTop !== id) setSheetCovered(previousTop, true);
  sheetStack = sheetStack.filter((sid) => sid !== id);
  sheetStack.push(id);
  lockAppScroll("sheets");
  // A React sheet does this itself (Sheet.tsx).
  if (sheet && STATIC_SHEETS.has(id)) goBack.set(id, enterDialog(sheet));
}

export function closeSheet(id: string): void {
  const overlay = el(id);
  if (overlay) overlay.hidden = true;
  goBack.get(id)?.();
  goBack.delete(id);
  setSheetCovered(id, false);
  sheetStack = sheetStack.filter((sid) => sid !== id);
  const newTop = sheetStack[sheetStack.length - 1];
  if (newTop) setSheetCovered(newTop, false);
  // A sheet missing from the DOM counts as closed: a cache-first service
  // worker can pair this script with markup from another deploy, and
  // throwing here would leave the page held for good.
  if (!anyOpen()) unlockAppScroll("sheets");
}

// Drag the handle down: past the distance, or on a fast enough flick, the
// sheet closes; otherwise it springs back. Only the handle starts a drag, so
// it never takes over a list scrolling inside the sheet.
const DRAG_CLOSE_THRESHOLD_PX = 90;
const DRAG_CLOSE_VELOCITY_PX_MS = 0.5;
const DRAG_SETTLE_MS = 280;
const wired = new WeakSet<HTMLElement>();

export function initSheetDragToDismiss(): void {
  SHEET_IDS.forEach(wireSheetDrag);
}

/** Escape closes the top sheet, Tab stays in it. Once, at boot: ahead of every listener a
 *  sheet adds later, or the one underneath would find itself on top while the
 *  same key press is still being handled, and close too. */
export function initSheetEscape(): void {
  document.addEventListener("keydown", (event) => {
    const top = sheetStack[sheetStack.length - 1];
    if (event.isComposing || !top || !STATIC_SHEETS.has(top)) return;
    // Something of Ollie's own is open over him, with its own keys.
    const over = [...document.querySelectorAll<HTMLElement>(`#${top} [role="dialog"] [role="dialog"]`)].find((node) => node.getClientRects().length > 0);
    const sheet = over ?? el(top)?.querySelector<HTMLElement>(".sheet");
    if (sheet) keepTabInside(sheet, event);
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeSheet(top);
  });
}

/** A React sheet (src/components/Sheet.tsx) is not in the DOM at boot.
 *  Registering it makes closeAllSheets() and the "anything open?" check count
 *  it, and gives it drag-to-dismiss. */
export function registerSheet(id: string): void {
  if (!SHEET_IDS.includes(id)) SHEET_IDS.push(id);
  wireSheetDrag(id);
}

export function unregisterSheet(id: string): void {
  const index = SHEET_IDS.indexOf(id);
  if (index !== -1) SHEET_IDS.splice(index, 1);
  sheetStack = sheetStack.filter((sid) => sid !== id);
  if (!anyOpen()) unlockAppScroll("sheets");
}

function wireSheetDrag(id: string): void {
  const overlay = el(id);
  const sheet = overlay?.querySelector<HTMLElement>(".sheet");
  const handle = overlay?.querySelector<HTMLElement>(".sheet-handle");
  if (!overlay || !sheet || !handle || wired.has(handle)) return;
  wired.add(handle);

  let startY = 0;
  let startTime = 0;
  let dragging = false;
  // Applied once per frame: a phone samples touches faster than it paints,
  // and every write restyles a full-screen overlay with a backdrop blur.
  let dragFrameId: number | null = null;
  let latestDeltaY = 0;

  const applyDragFrame = () => {
    dragFrameId = null;
    sheet.style.transform = `translateY(${latestDeltaY}px)`;
    overlay.style.opacity = String(Math.max(1 - latestDeltaY / 400, 0.4));
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    latestDeltaY = Math.max(0, e.clientY - startY);
    if (dragFrameId == null) dragFrameId = requestAnimationFrame(applyDragFrame);
  };

  const endDrag = (committed: boolean) => {
    // Flush the frame still pending, so the settle starts where the finger
    // actually let go.
    if (dragFrameId != null) {
      cancelAnimationFrame(dragFrameId);
      applyDragFrame();
    }
    sheet.style.transition = `transform ${DRAG_SETTLE_MS}ms var(--ease)`;
    overlay.style.transition = `opacity ${DRAG_SETTLE_MS}ms var(--ease)`;
    if (committed) {
      sheet.style.transform = "translateY(100%)";
      overlay.style.opacity = "0";
      setTimeout(() => closeSheet(id), DRAG_SETTLE_MS);
    } else {
      sheet.style.transform = "translateY(0)";
      overlay.style.opacity = "1";
    }
    moving(sheet, DRAG_SETTLE_MS);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    const deltaY = Math.max(0, e.clientY - startY);
    const velocity = deltaY / Math.max(performance.now() - startTime, 1);
    endDrag(deltaY > DRAG_CLOSE_THRESHOLD_PX || velocity > DRAG_CLOSE_VELOCITY_PX_MS);
  };

  handle.addEventListener("pointerdown", (e) => {
    dragging = true;
    moving(sheet);
    startY = e.clientY;
    startTime = performance.now();
    handle.setPointerCapture?.(e.pointerId);
    latestDeltaY = 0;
    sheet.style.animation = "none";
    sheet.style.transition = "none";
    overlay.style.transition = "none";
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  });
}

/** Sign-out (and, defensively, sign-in): nothing left open from one session
 *  may show over the sign-in screen or the next account. */
export function closeAllSheets(): void {
  for (const id of SHEET_IDS) {
    const node = el(id);
    if (!node) continue; // markup from another deploy: skip, never stop
    node.hidden = true;
    setSheetCovered(id, false);
  }
  sheetStack = [];
  releaseAppScroll();
}
