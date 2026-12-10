// The header: who is signed in, the hour's greeting and the day, and the way
// to Ollie, the fast and Settings (UPGRADE_PLAN.md Phase 3.8g; was static in
// index.html). Its <header> is static and this fills it.
import { useEffect, useState, useSyncExternalStore } from "react";
import { getLocale } from "../../js/i18n.js";
import { getFasting, subscribeFasting } from "../coach/fastingModel";
import { getPet, subscribePet } from "../coach/petModel";
import { useLanguage, useT } from "../i18n";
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

/** Ollie, as the app's shared drawing of him (index.html's #ollie-2d), with
 *  wings of his own to wave. The same palette: keep to it. */
function Owl() {
  return (
    <svg aria-hidden="true" viewBox="0 0 120 152" className="ai-coach-avatar-svg">
          <ellipse cx="47" cy="143" rx="9" ry="5" fill="#8c837b" />
          <ellipse cx="73" cy="143" rx="9" ry="5" fill="#8c837b" />
          
          <g className="ai-coach-avatar-wing ai-coach-avatar-wing-left">
            <path d="M27 96 Q14 116 25 140 Q34 119 41 103 Z" fill="#baada3" />
          </g>
          <g className="ai-coach-avatar-wing ai-coach-avatar-wing-right">
            <path d="M93 96 Q106 116 95 140 Q86 119 79 103 Z" fill="#baada3" />
          </g>
          <ellipse cx="60" cy="108" rx="35" ry="37" fill="#c7ad96" />
          <ellipse cx="60" cy="113" rx="19" ry="23" fill="#f2f0e0" />
          <path d="M33 27 L25 8 L44 20 Z" fill="#8c837b" />
          <path d="M87 27 L95 8 L76 20 Z" fill="#8c837b" />
          <circle cx="60" cy="53" r="32" fill="#c7ad96" />
          <path d="M27 37 Q60 19 93 37" stroke="#ffcc00" strokeWidth="7.5" fill="none" strokeLinecap="round" />
          <circle cx="60" cy="27" r="4.5" fill="#ffcc00" />
          <ellipse cx="32" cy="64" rx="5" ry="3.5" fill="#baada3" opacity="0.4" />
          <ellipse cx="88" cy="64" rx="5" ry="3.5" fill="#baada3" opacity="0.4" />
          <g className="ai-coach-avatar-eyes">
            <circle cx="47" cy="55" r="14" fill="#fff" />
            <circle cx="73" cy="55" r="14" fill="#fff" />
            <circle cx="47" cy="55" r="14" fill="none" stroke="#1c0f03" strokeWidth="1.4" />
            <circle cx="73" cy="55" r="14" fill="none" stroke="#1c0f03" strokeWidth="1.4" />
            <circle cx="49.5" cy="57" r="6.5" fill="#1c0f03" />
            <circle cx="75.5" cy="57" r="6.5" fill="#1c0f03" />
            <circle cx="52" cy="54" r="2" fill="#fff" />
            <circle cx="78" cy="54" r="2" fill="#fff" />
          </g>
          <path d="M60 65 L54 73 L66 73 Z" fill="#ffcc00" />
        </svg>
  );
}

function OllieButton() {
  const t = useT();
  const { unseen } = useSyncExternalStore(subscribePet, getPet);
  const press = usePress(PRESS_MS, () => shellHost.openCoach(), 10);
  return (
    <button type="button" id="ai-coach-btn" className="icon-btn glass ai-coach-btn ollie-mascot" aria-label={t("aiCoach.avatarAriaLabel")} onClick={press}>
      <Owl />
      {/* Something was just logged: one dot, never a count. */}
      <span className="ollie-mascot-notify-badge" id="ollie-mascot-notify-badge" aria-hidden="true">
        {unseen ? "1" : ""}
      </span>
    </button>
  );
}

function FastingButton() {
  const t = useT();
  // Lit only while a fast runs: the eating window is most of the day.
  const fasting = useSyncExternalStore(subscribeFasting, getFasting).phase === "fasting";
  const press = usePress(PRESS_MS, () => shellHost.openFasting(), 10);
  return (
    <button
      type="button"
      id="fasting-header-btn"
      className={`icon-btn glass fasting-header-btn${fasting ? " fast-active" : ""}`}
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

export function Header() {
  const t = useT();
  useLanguage();
  const { name, avatar } = useSyncExternalStore(subscribeHeader, getHeader);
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
          <p className="greeting-date" id="greeting-date">
            {now.toLocaleDateString(getLocale(), { weekday: "long", month: "short", day: "numeric" })}
          </p>
        </div>
      </div>
      <div className="header-actions">
        <OllieButton />
        <FastingButton />
        <SettingsButton />
      </div>
    </>
  );
}
