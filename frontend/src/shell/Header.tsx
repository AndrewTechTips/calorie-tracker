// The header: who is signed in, the hour's greeting and the day, and the way
// to the fast and Settings (UPGRADE_PLAN.md Phase 3.8g; was static in
// index.html). Its <header> is static and this fills it.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getLocale } from "../i18n/runtime";
import { getFasting, subscribeFasting } from "../coach/fastingModel";
import { useLanguage, useT } from "../i18n";
import { playOneShot } from "../dashboard/oneShot";
import { getHeader, greetingKey, subscribeHeader } from "./whoIsIn";
import { shellHost } from "./shellHost";
import { usePress } from "./usePress";

/** A button's flourish, seen before its sheet covers it. */
const PRESS_MS = 220;
const CLOCK_MS = 20_000;

/** The hour and the day, as they pass. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () =>
      setNow((was) => {
        const is = new Date();
        return is.getHours() === was.getHours() && is.toDateString() === was.toDateString() ? was : is;
      });
    const timer = setInterval(tick, CLOCK_MS);
    document.addEventListener("visibilitychange", tick); // the phone was away
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

/** Here only while a fast runs; one is started from the + menu. */
function FastingButton() {
  const t = useT();
  const press = usePress(PRESS_MS, () => shellHost.openFasting(), 10);
  return (
    <button
      type="button"
      id="fasting-header-btn"
      className="icon-btn glass fasting-header-btn"
      aria-label={t("fasting.headerBtnAriaLabel")}
      onClick={press}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M6 2h12M6 22h12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /><path d="M7 2v3.2c0 2 1.8 3.3 3.3 4.3l1.7 1.1V2M17 2v3.2c0 2-1.8 3.3-3.3 4.3L12 10.6M7 22v-3.2c0-2 1.8-3.3 3.3-4.3l1.7-1.1v10.4M17 22v-3.2c0-2-1.8-3.3-3.3-4.3L12 13.4" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
      <span className="fasting-header-live-dot" aria-hidden="true" />
    </button>
  );
}

function SettingsButton() {
  const t = useT();
  const press = usePress(PRESS_MS, () => shellHost.openSettings(), 10);
  return (
    <button type="button" id="settings-btn" className="icon-btn glass" aria-label={t("header.settingsAriaLabel")} onClick={press}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.6" /><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" stroke="currentColor" strokeWidth="1.6" /></svg>
    </button>
  );
}

/** From here on a streak is worth showing. One that ended is not mentioned. */
const STREAK_MIN = 3;

function StreakFlame({ days }: { days: number }) {
  const t = useT();
  const flame = useRef<HTMLSpanElement>(null);
  const was = useRef(days);
  // The day that has just been added to it.
  useEffect(() => {
    if (days > was.current && flame.current) playOneShot(flame.current, "is-growing");
    was.current = days;
  }, [days]);
  return (
    <span className="greeting-streak" id="greeting-streak" ref={flame} role="img" aria-label={t("header.streak", { days })}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12.5 2c.6 3.4-1 5.2-2.7 7.1C8.2 10.9 6 13 6 16a6.2 6.2 0 0012.4 0c0-2.3-1-4.3-2.2-5.7-.2 1.5-.9 2.4-1.9 2.9C14.9 9.5 15 5.2 12.5 2z" fill="currentColor" /></svg>
      {days}
    </span>
  );
}

export function Header() {
  const t = useT();
  useLanguage();
  const { name, avatar, streak } = useSyncExternalStore(subscribeHeader, getHeader);
  const fasting = useSyncExternalStore(subscribeFasting, getFasting).phase === "fasting";
  const now = useNow();
  const greeting = t(greetingKey(now.getHours()));
  return (
    <>
      <div className="header-identity">
        {/* Not a button: the gear is the one way into Settings. */}
        <div id="header-avatar-btn" className="header-avatar-btn">
          {avatar ? <img id="header-avatar-img" className="header-avatar-img" alt="" src={avatar} /> : null}
        </div>
        <div className="header-greeting">
          <h1 className="greeting">{name ? `${greeting}, ${name}` : greeting}</h1>
          <div className="greeting-day">
            <p className="greeting-date" id="greeting-date">
              {now.toLocaleDateString(getLocale(), { weekday: "long", month: "short", day: "numeric" })}
            </p>
            {streak >= STREAK_MIN ? <StreakFlame days={streak} /> : null}
          </div>
        </div>
      </div>
      <div className="header-actions">
        {fasting ? <FastingButton /> : null}
        <SettingsButton />
      </div>
    </>
  );
}
