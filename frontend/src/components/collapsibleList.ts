// "Show more / show less" lists (was js/ui.js; UPGRADE_PLAN.md Phase 3.9c):
// the Progress tab's weight, measurement and history lists show their first
// few rows, with a toggle under them for the rest. The list's max-height is
// its real resting state; the toggle animates on top of that with a FLIP
// (transform and clip-path only, both on the compositor). At rest, folded, the
// rest of the rows are not laid out at all (`.tucked`).
import { t } from "../i18n/runtime";

const el = (id: string) => document.getElementById(id);
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Rows a collapsed list shows. style.css's `.tucked` counts them too. */
const COLLAPSED_COUNT = 3;

function itemsOf(list: HTMLElement): HTMLElement[] {
  return ([...list.children] as HTMLElement[]).filter((n) => n.tagName === "LI" && !n.classList.contains("empty-state"));
}

// offsetHeight, not getBoundingClientRect(): a row still playing its
// entrance (a transform) would measure shrunk and offset, and the collapsed
// list came out too short. Layout boxes ignore transforms. The gap is read
// from the list's own CSS (flex column or grid alike).
function collapsedHeight(list: HTMLElement, items: HTMLElement[], count: number): number {
  const gap = Number.parseFloat(getComputedStyle(list).rowGap) || 0;
  let height = 0;
  for (let i = 0; i < count; i++) {
    if (i > 0) height += gap;
    height += items[i]?.offsetHeight ?? 0;
  }
  return Math.ceil(height);
}

/** Sets the list's resting height and the toggle's label for the rows it has
 *  now. Cheap and idempotent: call it after every render of the list. */
export function updateCollapsibleList(listId: string, toggleId: string): void {
  const list = el(listId);
  const toggle = el(toggleId);
  if (!list || !toggle) return;
  const items = itemsOf(list);
  if (items.length <= COLLAPSED_COUNT) {
    toggle.hidden = true;
    list.classList.remove("collapsible", "expanded", "tucked");
    list.style.maxHeight = "";
    return;
  }
  toggle.hidden = false;
  list.classList.add("collapsible");
  const expanded = list.classList.contains("expanded");
  // Folding up: the rows stay until they are out of sight (beginListFlip).
  list.classList.toggle("tucked", !expanded && !flipping.has(listId));
  list.style.maxHeight = expanded ? `${list.scrollHeight}px` : `${collapsedHeight(list, items, COLLAPSED_COUNT)}px`;
  toggle.setAttribute("aria-expanded", String(expanded));
  const label = toggle.querySelector(".list-collapse-toggle-label");
  if (label) label.textContent = expanded ? t("common.showLess") : t("common.showMoreCount", { count: items.length - COLLAPSED_COUNT });
}

const FLIP_MS = 450;
// One finisher per list mid-flip. A new tap settles the others first: two
// lists in one tab can share movers and would fight over their transform.
const flipping = new Map<string, () => void>();

function beginListFlip(list: HTMLElement, toggle: HTMLElement, expanding: boolean): void {
  for (const finish of [...flipping.values()]) finish();
  const card = list.closest<HTMLElement>(".progress-card");
  const firstHeight = list.getBoundingClientRect().height;
  const firstMaxHeight = list.style.maxHeight;

  updateCollapsibleList(list.id, toggle.id); // the one real layout jump
  if (reducedMotion()) return;

  const delta = list.getBoundingClientRect().height - firstHeight;
  if (Math.abs(delta) < 1) return;
  const finalMaxHeight = list.style.maxHeight;
  // Collapsing keeps the old height open for the duration: clip-path needs
  // room to hide the rows in, and the card's own clip follows it, or its
  // frame stays drawn at the old size.
  if (!expanding) {
    list.classList.remove("tucked");
    list.style.maxHeight = firstMaxHeight || `${firstHeight}px`;
  }
  const cardClip = !expanding && card ? (px: number) => `inset(0px 0px ${px}px 0px round var(--radius-lg))` : null;
  if (cardClip && card) card.classList.add("is-toggling");

  // Everything after the list, up to its view, moves with it.
  const root = list.closest(".view") || document.body;
  const movers: HTMLElement[] = [];
  for (let node: HTMLElement | null = list; node && node !== root; node = node.parentElement) {
    for (let sib = node.nextElementSibling as HTMLElement | null; sib; sib = sib.nextElementSibling as HTMLElement | null) movers.push(sib);
  }
  const clipAmount = Math.abs(delta);
  for (const m of movers) {
    m.classList.add("progress-flip-moving");
    m.style.transition = "none";
    m.style.transform = expanding ? `translateY(${-delta}px)` : "";
  }
  list.style.transition = "none";
  list.style.willChange = "clip-path";
  list.style.clipPath = expanding ? `inset(0px 0px ${clipAmount}px 0px)` : "inset(0px 0px 0px 0px)";
  if (cardClip && card) {
    card.style.transition = "none";
    card.style.clipPath = cardClip(0);
  }
  void list.offsetHeight; // commit the starting frame before the transitions go on

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    list.removeEventListener("transitionend", onTransitionEnd);
    list.style.maxHeight = finalMaxHeight;
    list.classList.toggle("tucked", !expanding);
    for (const m of movers) {
      m.style.transition = "";
      m.style.transform = "";
      m.classList.remove("progress-flip-moving");
    }
    list.style.transition = "";
    list.style.clipPath = "";
    list.style.willChange = "";
    if (cardClip && card) {
      card.style.transition = "";
      card.style.clipPath = "";
      card.classList.remove("is-toggling");
    }
    flipping.delete(list.id);
  };
  const onTransitionEnd = (e: TransitionEvent) => {
    if (e.target === list && e.propertyName === "clip-path") finish();
  };
  list.addEventListener("transitionend", onTransitionEnd);
  requestAnimationFrame(() => {
    for (const m of movers) {
      m.style.transition = `transform ${FLIP_MS}ms var(--ease)`;
      m.style.transform = expanding ? "" : `translateY(${delta}px)`;
    }
    list.style.transition = `clip-path ${FLIP_MS}ms var(--ease)`;
    list.style.clipPath = expanding ? "inset(0px 0px 0px 0px)" : `inset(0px 0px ${clipAmount}px 0px)`;
    if (cardClip && card) {
      card.style.transition = `clip-path ${FLIP_MS}ms var(--ease)`;
      card.style.clipPath = cardClip(clipAmount);
    }
  });
  setTimeout(finish, FLIP_MS + 150);
  flipping.set(list.id, finish);
}

// A hidden tab can leave a flip stuck mid-transform: settle them all when it goes.
let failsafeArmed = false;
function armFailsafe(): void {
  if (failsafeArmed) return;
  failsafeArmed = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") for (const finish of [...flipping.values()]) finish();
  });
}

/** Wires one list's toggle; returns the way to undo it (a React toggle can
 *  unmount, and mounts twice in development). */
export function wireCollapsibleListToggle(listId: string, toggleId: string): () => void {
  armFailsafe();
  const toggle = el(toggleId);
  if (!toggle) return () => {};
  const onClick = () => {
    const list = el(listId);
    const button = el(toggleId);
    if (!list || !button) return;
    const expanding = !list.classList.contains("expanded");
    list.classList.toggle("expanded");
    beginListFlip(list, button, expanding);
    if (!expanding) list.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  toggle.addEventListener("click", onClick);
  return () => toggle.removeEventListener("click", onClick);
}
