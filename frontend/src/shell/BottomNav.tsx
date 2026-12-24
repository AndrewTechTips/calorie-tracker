// The bottom bar: four tabs and the + button in its notch (UPGRADE_PLAN.md
// Phase 3.8g; was static in index.html). Its <nav> is static and this fills
// it. The bar's outline and the pill are drawn by navGeometry.ts from what is
// measured; the pill is tabSwipe.ts's while a tab is being dragged.
import { type ReactNode, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { useT } from "../i18n";
import type { View } from "../router/routes";
import { drawBar, placePill } from "./navGeometry";
import { setAddOpen } from "./shellHost";
import { isSwiping } from "./swipeState";
import { fitNames } from "./tabNames";
import { usePress } from "./usePress";
import { getView, subscribeView, switchView } from "./views";

/** Long enough for the + button's flourish to be seen before its menu covers
 *  it. */
const FAB_PRESS_MS = 260;

/** At the touch itself: what a tap leads to can take a moment, and :active
 *  alone is unreliable on iOS. */
function pressed(className: string) {
  const release = (e: { currentTarget: HTMLElement }) => e.currentTarget.classList.remove(className);
  return {
    onPointerDown: (e: { currentTarget: HTMLElement }) => e.currentTarget.classList.add(className),
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: release,
  };
}
const tabPress = pressed("nav-btn-pressed");
const fabPress = pressed("fab-pressed");

const TABS: { view: View; label: "nav.dashboard" | "nav.progress" | "nav.discover" | "nav.train"; icon: ReactNode }[] = [
  { view: "dashboard", label: "nav.dashboard", icon: <path d="M4 13h6V4H4v9zM4 20h6v-4H4v4zM14 20h6v-9h-6v9zM14 4v4h6V4h-6z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /> },
  { view: "progress", label: "nav.progress", icon: <path d="M4 19l5-6 4 3 7-9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /> },
  {
    view: "discover",
    label: "nav.discover",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
        <path d="M15.5 8.5l-2 5-5 2 2-5 5-2z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </>
    ),
  },
  { view: "train", label: "nav.train", icon: <path d="M4 10v4M2.5 9v6M7 7.5v9M17 7.5v9M19.5 9v6M21.5 10v4M7 12h10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /> },
];

function Tab({ view, label, icon, active }: (typeof TABS)[number] & { active: boolean }) {
  const t = useT();
  return (
    <button
      type="button"
      className={active ? "nav-btn active" : "nav-btn"}
      data-view={view}
      aria-label={t(label)}
      aria-current={active ? "page" : undefined}
      onClick={() => void switchView(view)}
      {...tabPress}
    >
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        {icon}
      </svg>
      <span>{t(label)}</span>
    </button>
  );
}

function AddButton() {
  const t = useT();
  const press = usePress(
    FAB_PRESS_MS,
    () => {
      // Another sheet was quicker.
      if (!document.getElementById("app")?.classList.contains("no-scroll")) setAddOpen(true);
    },
    15,
  );
  return (
    <button
      type="button"
      className="fab"
      id="fab-add"
      aria-label={t("nav.addFoodAriaLabel")}
      aria-haspopup="dialog"
      onClick={press}
      // Its idle glow comes back once the flourish is over; the ring is the
      // last of it.
      onAnimationEnd={(e) => {
        if (e.animationName === "fab-ring-burst") e.currentTarget.classList.remove("pulse");
      }}
      {...fabPress}
    >
      <span className="fab-glow" aria-hidden="true" />
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </button>
  );
}

export function BottomNav() {
  const view = useSyncExternalStore(subscribeView, getView);

  // When the bar appears (signing in), whenever it changes width, and whenever
  // a name does (the font arriving, the language, the phone's text size).
  useEffect(() => {
    const nav = document.getElementById("nav-root");
    if (!nav) return;
    const observer = new ResizeObserver(() => {
      fitNames(nav);
      drawBar();
      if (!isSwiping()) placePill(getView());
    });
    observer.observe(nav);
    for (const name of nav.querySelectorAll(".nav-btn span")) observer.observe(name);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => placePill(view), [view]);

  const tabs = TABS.map((tab) => <Tab key={tab.view} {...tab} active={tab.view === view} />);
  return (
    <>
      <svg className="nav-edge" aria-hidden="true">
        <defs>
          <linearGradient id="nav-edge-gradient" x1="0" y1="0" x2="0" y2="1">
            <stop className="nav-edge-stop-top" offset="0%" />
            <stop className="nav-edge-stop-mid" offset="28%" />
            <stop className="nav-edge-stop-bottom" offset="100%" />
          </linearGradient>
        </defs>
        <path id="nav-edge-path" />
      </svg>
      <div className="nav-indicator" id="nav-indicator" aria-hidden="true" />
      {tabs.slice(0, 2)}
      <AddButton />
      {tabs.slice(2)}
    </>
  );
}
