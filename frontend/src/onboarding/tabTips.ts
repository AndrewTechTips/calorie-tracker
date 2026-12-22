// One tip the first time each of Progress, Discover and Train is opened
// (UPGRADE_PLAN.md Phase 2.6b). Replaces the old guided tutorial: instead of
// a tour up front, each tab explains itself once, when the user gets there.
//
// Plain DOM, not a React island: this sits on a tab switch, and a tip should
// not cost the React runtime to an account that has not loaded it.
// src/app/firstRun.ts loads this module only when tipPending() says a tip is due.
import { chunkT } from "../i18n";
import { markTipSeen, type TipView } from "./firstStepsModel";
import "./tabTips.css";

const AUTO_HIDE_MS = 12000;

let current: { root: HTMLElement; view: TipView; timer: number; cleanup: () => void } | null = null;

const KEYS = {
  progress: ["onboarding.tipProgressTitle", "onboarding.tipProgressBody"],
  discover: ["onboarding.tipDiscoverTitle", "onboarding.tipDiscoverBody"],
  train: ["onboarding.tipTrainTitle", "onboarding.tipTrainBody"],
} as const;

function reducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Removes the tip on screen, if any. */
export function hideTabTip(): void {
  if (!current) return;
  const { root, timer, cleanup } = current;
  current = null;
  window.clearTimeout(timer);
  cleanup();
  root.classList.add("is-leaving");
  window.setTimeout(() => root.remove(), reducedMotion() ? 0 : 260);
}

/** Shows `view`'s tip and records it as seen, so it is shown only once
 *  even if the user leaves before reading it. `isStillOn` guards against
 *  the user having moved on while the strings loaded. */
export async function showTabTip(userId: string, view: TipView, isStillOn: () => boolean): Promise<void> {
  const t = await chunkT("onboarding");
  if (!isStillOn() || current?.view === view) return;
  hideTabTip();
  markTipSeen(userId, view);

  const [titleKey, bodyKey] = KEYS[view];
  const root = document.createElement("aside");
  root.className = "tab-tip";
  root.setAttribute("role", "status");
  root.dataset.view = view;

  const ollie = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  ollie.setAttribute("class", "tab-tip-ollie");
  ollie.setAttribute("viewBox", "0 0 120 152");
  ollie.setAttribute("aria-hidden", "true");
  ollie.setAttribute("focusable", "false");
  for (const href of ["#ollie-2d", "#ollie-2d-eyes-open"]) {
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", href);
    ollie.append(use);
  }

  const text = document.createElement("div");
  text.className = "tab-tip-text";
  const title = document.createElement("p");
  title.className = "tab-tip-title";
  title.textContent = t(titleKey);
  const body = document.createElement("p");
  body.className = "tab-tip-body";
  body.textContent = t(bodyKey);
  text.append(title, body);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "tab-tip-ok";
  button.textContent = t("onboarding.tipGotIt");
  button.addEventListener("click", hideTabTip);

  root.append(ollie, text, button);

  // The pointer sits over the tab the tip is about.
  const tab = document.querySelector<HTMLElement>(`.bottom-nav .nav-btn[data-view="${view}"]`);
  const place = () => {
    if (!tab || !root.isConnected) return;
    const tabBox = tab.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    const x = Math.min(Math.max(tabBox.left + tabBox.width / 2 - box.left, 22), box.width - 22);
    root.style.setProperty("--tip-x", `${x}px`);
  };
  document.body.append(root);
  place();
  window.addEventListener("resize", place);

  current = {
    root,
    view,
    timer: window.setTimeout(hideTabTip, AUTO_HIDE_MS),
    cleanup: () => window.removeEventListener("resize", place),
  };
}
