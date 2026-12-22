// Settings → App (UPGRADE_PLAN.md Phase 3.1c): notifications, the calorie
// ring's pace tick, the install offer and "Show tips again". Ported from
// index.html with the same markup, ids and classes, so style.css styles it
// unchanged.
import { useState, useSyncExternalStore } from "react";
import { showToast } from "../components/toast";
import { isRingPaceEnabled, setRingPaceEnabled } from "../dashboard/day";
import { useT } from "../i18n";
import { canOfferInstall, promptInstall, subscribeInstall } from "./installPrompt";
import { NotificationSettings } from "./NotificationSettings";
import { resetTabTips } from "../app/firstRun";

function RingPace() {
  const t = useT();
  const [on, setOn] = useState<boolean>(() => isRingPaceEnabled());
  return (
    <div className="settings-subsection subsection-card badge-carbs">
      <div className="settings-subsection-header">
        <span className="subsection-icon-badge">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4.3 16.5a8 8 0 0115.4 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            <path d="M12 16.5l3.6-4.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            <circle cx="12" cy="16.5" r="1.3" fill="currentColor" />
          </svg>
        </span>
        <h3>{t("settings.ringPaceTitle")}</h3>
      </div>
      <label className="checkbox-row">
        <span className="checkbox-row-label">
          <svg className="checkbox-row-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" />
            <path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span>{t("settings.ringPaceLabel")}</span>
        </span>
        <input
          type="checkbox"
          id="ring-pace-toggle"
          checked={on}
          onChange={(event) => {
            setOn(event.target.checked);
            // The dashboard's tick follows on its own.
            setRingPaceEnabled(event.target.checked);
          }}
        />
      </label>
      <p className="settings-hint">{t("settings.ringPaceHint")}</p>
    </div>
  );
}

function InstallApp() {
  const t = useT();
  const offered = useSyncExternalStore(subscribeInstall, canOfferInstall, canOfferInstall);
  if (!offered) return null;
  return (
    <div className="settings-subsection subsection-card cta-card install-card" id="install-app-section">
      <div className="settings-subsection-header">
        <span className="subsection-icon-badge">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="6" y="2.5" width="12" height="19" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
            <path d="M10 19h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </span>
        <h3>{t("install.sectionTitle")}</h3>
      </div>
      <p className="settings-hint">{t("install.hint")}</p>
      <button
        type="button"
        className="btn btn-primary btn-block"
        id="install-app-btn"
        onClick={async () => {
          if ((await promptInstall()) === "ios") showToast(t("install.iosInstructions"), "default");
        }}
      >
        {t("install.button")}
      </button>
    </div>
  );
}

function Tips() {
  const t = useT();
  return (
    <div className="settings-subsection subsection-card cta-card badge-muted">
      <div className="settings-subsection-header">
        <span className="subsection-icon-badge">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M9.5 18h5M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <h3>{t("tips.settingsTitle")}</h3>
      </div>
      <p className="settings-hint">{t("tips.settingsHint")}</p>
      <button
        type="button"
        className="btn btn-feature btn-block"
        id="tips-reset-btn"
        onClick={() => {
          if (resetTabTips()) showToast(t("tips.resetToast"), "success");
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>{t("tips.showAgain")}</span>
      </button>
    </div>
  );
}

/** Ordered frequent → occasional → setup → help. */
export function AppSettings() {
  return (
    <>
      <NotificationSettings />
      <RingPace />
      <InstallApp />
      <Tips />
    </>
  );
}
