// Settings → Preferences (UPGRADE_PLAN.md Phase 3.1c-2): language, theme and
// the detected time zone, plus the "EN · Dark" glance on the section's
// collapsed header. Same markup, ids and classes as index.html had, so
// style.css styles it unchanged.
import { type ReactNode, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { vibrate } from "../../js/ui.js";
import type { components } from "../api/schema";
import { type SegmentedOption, SegmentedToggle } from "../components/SegmentedToggle";
import { type Lang, setLanguage, useLanguage, useT } from "../i18n";
import { useBootData } from "../react/island";
import { getStoredTheme, setTheme, subscribeTheme, type ThemeChoice } from "./theme";

type Schemas = components["schemas"];

const THEME_LABEL_KEYS = {
  system: "settings.themeSystem",
  light: "settings.themeLight",
  dark: "settings.themeDark",
  amoled: "settings.themeAmoled",
} as const satisfies Record<ThemeChoice, string>;

/** Each theme's thumb glows in its own accent; System keeps the default. */
const THEME_THUMB: Partial<Record<ThemeChoice, string>> = {
  light: "--c-carbs-rgb",
  dark: "--c-fats-rgb",
  amoled: "--c-water-rgb",
};

const THEME_ICONS: Record<ThemeChoice, ReactNode> = {
  system: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="4.5" width="18" height="12" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.5 20h7M12 16.5V20" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  ),
  light: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="4.3" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M12 2.8v2.6M12 18.6v2.6M4.2 4.2l1.9 1.9M17.9 17.9l1.9 1.9M2.8 12h2.6M18.6 12h2.6M4.2 19.8l1.9-1.9M17.9 6.1l1.9-1.9"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  ),
  dark: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M20 14.5A8.5 8.5 0 1110.3 4.1 6.8 6.8 0 0020 14.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  ),
  amoled: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.3" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="12" cy="12" r="5.4" fill="currentColor" />
    </svg>
  ),
};

const LANG_OPTIONS: readonly SegmentedOption<Lang>[] = [
  {
    value: "en",
    data: { lang: "en" },
    label: (
      <>
        <span className="pref-toggle-btn-icon" aria-hidden="true">
          EN
        </span>
        <span>English</span>
      </>
    ),
  },
  {
    value: "ro",
    data: { lang: "ro" },
    label: (
      <>
        <span className="pref-toggle-btn-icon" aria-hidden="true">
          RO
        </span>
        <span>Română</span>
      </>
    ),
  },
];

export function useTheme(): ThemeChoice {
  return useSyncExternalStore(subscribeTheme, getStoredTheme, getStoredTheme);
}

/** "EN · Dark" on the collapsed header, so its two settings show without a tap. */
function HeaderStat({ lang, theme }: { lang: Lang; theme: ThemeChoice }) {
  const t = useT();
  const host = document.getElementById("accordion-preferences-stat");
  if (!host) return null;
  return createPortal(`${lang === "ro" ? "RO" : "EN"} · ${t(THEME_LABEL_KEYS[theme])}`, host);
}

export function Preferences() {
  const t = useT();
  const lang = useLanguage();
  const theme = useTheme();
  const targets = useBootData<Schemas["TargetsResponse"]>("targets");

  const themeOptions: SegmentedOption<ThemeChoice>[] = (Object.keys(THEME_LABEL_KEYS) as ThemeChoice[]).map((choice) => ({
    value: choice,
    ariaLabel: t(THEME_LABEL_KEYS[choice]),
    thumbVar: THEME_THUMB[choice],
    data: { "theme-choice": choice },
    label: (
      <>
        <span className="pref-toggle-btn-icon" aria-hidden="true">
          {THEME_ICONS[choice]}
        </span>
        <span>{t(THEME_LABEL_KEYS[choice])}</span>
      </>
    ),
  }));

  return (
    <>
      <HeaderStat lang={lang} theme={theme} />
      {/* biome-ignore lint/a11y/useSemanticElements: the styled card from index.html; a fieldset brings its own border, padding and min-width */}
      <div className="pref-toggle-card" role="group" aria-label={t("settings.language")}>
        <span className="pref-toggle-label">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.5" />
            <path
              d="M3.7 12h16.6M12 3.5c2.3 2.4 3.4 5.3 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.3-3.4-8.5S9.7 5.9 12 3.5z"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </svg>
          <span>{t("settings.language")}</span>
        </span>
        <SegmentedToggle
          id="lang-switcher-buttons"
          value={lang}
          options={LANG_OPTIONS}
          onChange={(next) => {
            setLanguage(next);
            vibrate(15);
          }}
        />
      </div>
      {/* Icon-only at every width: four glyphs carry the meaning, and the
          visually hidden labels still name each button. */}
      {/* biome-ignore lint/a11y/useSemanticElements: the styled card from index.html; a fieldset brings its own border, padding and min-width */}
      <div className="pref-toggle-card" role="group" aria-label={t("settings.theme")}>
        <span className="pref-toggle-label">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="4.2" stroke="currentColor" strokeWidth="1.5" />
            <path
              d="M12 2.5v2.3M12 19.2v2.3M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.3M19.2 12h2.3M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span>{t("settings.theme")}</span>
        </span>
        <SegmentedToggle
          id="theme-switcher-buttons"
          value={theme}
          options={themeOptions}
          onChange={(next) => {
            setTheme(next);
            vibrate(15);
          }}
        />
      </div>
      {/* Detected in the browser and sent with PUT /day/timezone; read-only. */}
      {targets ? (
        <p className="settings-hint" id="settings-timezone-note">
          {t("settings.timezoneNote", { tz: targets.timezone || "UTC" })}
        </p>
      ) : null}
    </>
  );
}
