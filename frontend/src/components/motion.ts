// Small motions shared across screens (was js/ui.js).
import { getLocale } from "../i18n/runtime";

const counting = new WeakMap<HTMLElement, number>();

/** Counts a displayed number from its last value to the new one (calories
 *  left, macro grams, water) instead of snapping. */
export function animateNumber(id: string, to: number, formatter: (n: number) => string = (n) => Math.round(n).toLocaleString(getLocale())): void {
  const node = document.getElementById(id);
  if (!node) return;
  const from = node.dataset.rawValue !== undefined ? Number(node.dataset.rawValue) : 0;
  node.dataset.rawValue = String(to);
  const running = counting.get(node);
  if (running !== undefined) cancelAnimationFrame(running);
  if (Math.abs(to - from) < 0.5) {
    node.textContent = formatter(to);
    return;
  }
  const duration = 650;
  const start = performance.now();
  const change = to - from;
  const step = (now: number) => {
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - (1 - progress) ** 3; // ease-out cubic
    node.textContent = formatter(from + change * eased);
    if (progress < 1) counting.set(node, requestAnimationFrame(step));
    else {
      counting.delete(node);
      node.textContent = formatter(to);
    }
  };
  counting.set(node, requestAnimationFrame(step));
}

export interface RemovalOptions {
  /** "removing" for the compact .log-item lists, "exiting" for a journal card. */
  className?: string;
  /** A safety net (reduced motion, a transition that never fires), not the normal path. */
  timeoutMs?: number;
  /** Wait for this property's transitionend rather than the first one. */
  transitionProperty?: string | null;
  /** Start max-height from the row's real height, so the collapse moves on
   *  frame one in step with the fade (a journal card). */
  snapHeight?: boolean;
}

/** Plays a row's exit before it leaves, resolving with the row (or null if it
 *  was already gone) the moment its transition ends. */
export function animateItemRemoval(
  listId: string,
  itemId: string,
  { className = "removing", timeoutMs = 260, transitionProperty = null, snapHeight = false }: RemovalOptions = {},
): Promise<HTMLElement | null> {
  const list = document.getElementById(listId);
  const item = list ? ([...list.children] as HTMLElement[]).find((node) => node.dataset.id === itemId) : undefined;
  if (!item) return Promise.resolve(null);
  // A glide still in flight left inline styles that would override the class.
  item.style.transform = "";
  item.style.transition = "";
  if (snapHeight) {
    item.style.maxHeight = `${item.offsetHeight}px`;
    void item.offsetHeight; // commit it as the starting value before the class changes it
  }
  item.classList.add(className);
  // An inline height beats the class's 0, so it has to be the one to change:
  // left at its start, the row only faded and the list then jumped shut.
  if (snapHeight) item.style.maxHeight = "0px";
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      item.removeEventListener("transitionend", onTransitionEnd);
      clearTimeout(fallback);
      // Back to the class alone, so a row that is kept (a failed delete) can grow back.
      if (snapHeight) item.style.maxHeight = "";
      resolve(item);
    };
    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.target !== item) return;
      if (transitionProperty && e.propertyName !== transitionProperty) return;
      finish();
    };
    item.addEventListener("transitionend", onTransitionEnd);
    const fallback = setTimeout(finish, timeoutMs);
  });
}
