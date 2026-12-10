// The Journal's swipe (UPGRADE_PLAN.md Phase 3.8d): left opens a card's
// tray, all the way left (or a flick) deletes it. One set of listeners on the
// list; while the finger is down the card's position is this file's alone.
import { reveal } from "./journal";

/** The tray's two buttons (.journal-card-swipe-actions' width). */
const REVEAL_PX = 144;
/** Well past the tray, so opening it never deletes by accident. */
const COMMIT_PX = 235;
const COMMIT_VELOCITY = 0.6; // px/ms, leftwards
const DECIDE_PX = 6; // less than this says neither swipe nor scroll yet
const SETTLE = "transform 0.22s var(--ease)";

export interface Release {
  /** Where the card was let go (0 or less). */
  x: number;
  /** Leftwards px/ms over the whole drag. */
  velocity: number;
}
/** What a drag let go there does. A flick has to have gone somewhere: a
 *  shaky tap is fast too. */
export function swipeOutcome({ x, velocity }: Release): "delete" | "open" | "close" {
  const far = -x > REVEAL_PX / 2;
  if (-x > COMMIT_PX || (far && velocity > COMMIT_VELOCITY)) return "delete";
  return far ? "open" : "close";
}

export function place(content: HTMLElement, open: boolean): void {
  content.style.transition = SETTLE;
  content.style.transform = open ? `translateX(${-REVEAL_PX}px)` : "";
}

interface Swipe {
  isOpen(key: string): boolean;
  onDelete(key: string): void;
}
/** `dragged()`: the last touch moved a card, so the click it ends in (a
 *  mouse sends one) is not a tap. */
export function wireSwipe(list: HTMLElement, { isOpen, onDelete }: Swipe): { dragged: () => boolean; stop: () => void } {
  let drag: { pointerId: number; key: string; card: HTMLElement; content: HTMLElement; startX: number; startY: number; baseX: number; startTime: number; axis: "x" | "y" | null } | null = null;
  let dragged = false;

  const xAt = (e: PointerEvent) => (drag ? Math.min(0, Math.max(drag.baseX + e.clientX - drag.startX, -drag.card.offsetWidth)) : 0);

  const down = (e: PointerEvent) => {
    if (drag) return; // a second finger
    dragged = false;
    const target = e.target as Element;
    const card = target.closest<HTMLElement>(".journal-card");
    const content = card?.querySelector<HTMLElement>(".journal-card-content");
    const key = card?.dataset.id;
    if (!card || !content || !key || target.closest("button")) return;
    drag = { pointerId: e.pointerId, key, card, content, startX: e.clientX, startY: e.clientY, baseX: isOpen(key) ? -REVEAL_PX : 0, startTime: performance.now(), axis: null };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  const move = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.axis) {
      if (Math.abs(dx) < DECIDE_PX && Math.abs(dy) < DECIDE_PX) return;
      drag.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (drag.axis === "x") {
        dragged = true;
        drag.content.style.transition = "none";
      }
    }
    if (drag.axis === "x") drag.content.style.transform = `translateX(${xAt(e)}px)`;
  };

  const release = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    const last = drag;
    drag = null;
    return last?.axis === "x" ? last : null;
  };

  const up = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const x = xAt(e);
    const velocity = (drag.startX - e.clientX) / Math.max(performance.now() - drag.startTime, 1);
    const d = release();
    if (!d) return;
    const outcome = swipeOutcome({ x, velocity });
    if (outcome === "delete") {
      d.content.style.transition = SETTLE;
      d.content.style.transform = "translateX(-100%)";
      if (isOpen(d.key)) reveal(null);
      setTimeout(() => onDelete(d.key), 180);
      return;
    }
    place(d.content, outcome === "open");
    if (outcome === "open") reveal(d.key);
    else if (isOpen(d.key)) reveal(null);
  };

  // The system took the touch (it carries no position): back where it was.
  const cancel = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = release();
    if (d) place(d.content, isOpen(d.key));
  };

  list.addEventListener("pointerdown", down);
  return {
    dragged: () => dragged,
    stop: () => {
      release();
      list.removeEventListener("pointerdown", down);
    },
  };
}
