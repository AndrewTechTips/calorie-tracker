// The Settings sheet: the profile card, then
// one accordion section per group, then Close. Same markup, ids and classes
// as index.html had, so style.css styles it unchanged — including the
// entrance stagger, which counts .settings-group siblings.
//
// Every section starts collapsed on every visit (settingsSession.ts does it
// in the same update that opens the sheet). A collapsed panel is `inert`,
// not just clipped to zero height, so its controls are out of the tab order
// and cannot be reached unseen — "Delete account" included.
import { type ReactNode, useLayoutEffect } from "react";
import { openDeleteAccount, openFeedback, openLegal, openResetProgress } from "./sheetStore";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { AiLimits } from "./AiLimits";
import { AppSettings } from "./AppSettings";
import { DataSettings } from "./DataSettings";
import { Preferences, PreferencesStat } from "./Preferences";
import { ProfileCard } from "./ProfileCard";
import { closeSettings, toggleSection, useSettingsSession } from "./settingsSession";
import { TargetsSettings, TargetsStat } from "./TargetsSettings";
import { vibrate } from "../lib/haptics";

const CHEVRON = (
  <svg className="accordion-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function Section({
  id,
  icon,
  label,
  trail,
  danger,
  contentId,
  expanded,
  children,
}: {
  id: string;
  icon: ReactNode;
  label: string;
  trail?: ReactNode;
  danger?: boolean;
  contentId?: string;
  expanded: boolean;
  children: ReactNode;
}) {
  const classes = ["settings-group", "settings-accordion"];
  if (danger) classes.push("accordion-danger");
  if (expanded) classes.push("expanded");
  return (
    <div className={classes.join(" ")} id={`accordion-${id}`}>
      <button
        type="button"
        className="settings-accordion-header"
        id={`accordion-${id}-btn`}
        aria-expanded={expanded}
        aria-controls={`accordion-${id}-panel`}
        onClick={() => {
          toggleSection(id);
          vibrate(8);
        }}
      >
        <span className="settings-group-label">
          {icon}
          <span>{label}</span>
        </span>
        {trail ? (
          <span className="accordion-header-trail">
            {trail}
            {CHEVRON}
          </span>
        ) : (
          CHEVRON
        )}
      </button>
      {/* The collapse itself is pure CSS (grid rows 0fr → 1fr on .expanded). */}
      <section className="settings-accordion-panel" id={`accordion-${id}-panel`} aria-labelledby={`accordion-${id}-btn`} inert={!expanded}>
        <div className="settings-accordion-panel-inner">
          <div className="settings-accordion-panel-content" id={contentId}>
            {children}
          </div>
        </div>
      </section>
    </div>
  );
}

const icon = (children: ReactNode) => (
  <svg className="group-label-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    {children}
  </svg>
);

const LINK_CHEVRON = (
  <svg className="settings-link-row-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function LegalLinks() {
  const t = useT();
  const rows = [
    {
      doc: "privacy",
      id: "open-privacy-btn",
      label: t("settings.privacyPolicy"),
      icon: <path d="M12 3l7 3.2v5.3c0 4.6-3 8.1-7 9.5-4-1.4-7-4.9-7-9.5V6.2L12 3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />,
    },
    {
      doc: "terms",
      id: "open-terms-btn",
      label: t("settings.termsOfService"),
      icon: (
        <>
          <path d="M7 3.5h7l4 4V20a1 1 0 01-1 1H7a1 1 0 01-1-1V4.5a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M9.5 12.5h5M9.5 16h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      ),
    },
    {
      doc: "disclaimers",
      id: "open-disclaimers-btn",
      label: t("settings.disclaimers"),
      icon: (
        <>
          <path d="M12 3.5L22 20H2L12 3.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M12 9.5v4.2M12 16.7v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </>
      ),
    },
  ];
  return (
    <>
      {rows.map((row) => (
        <button key={row.doc} type="button" className="settings-link-row" id={row.id} data-legal-doc={row.doc} onClick={() => openLegal(row.doc)}>
          <span className="settings-link-row-label">
            <svg className="settings-link-row-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              {row.icon}
            </svg>
            <span>{row.label}</span>
          </span>
          {LINK_CHEVRON}
        </button>
      ))}
      <p className="settings-hint">{t("settings.legalHint")}</p>
    </>
  );
}

function DangerZone() {
  const t = useT();
  return (
    <div className="danger-zone">
      <div className="danger-action">
        <p className="settings-hint">{t("settings.resetProgressHint")}</p>
        <button type="button" className="btn btn-danger-outline btn-block" id="reset-progress-btn" onClick={openResetProgress}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 12a8 8 0 0113.66-5.66L20 8.5M20 4v4.5h-4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M20 12a8 8 0 01-13.66 5.66L4 15.5M4 20v-4.5h4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{t("settings.resetProgressBtn")}</span>
        </button>
      </div>
      <div className="danger-action">
        <p className="settings-hint">{t("settings.deleteAccountHint")}</p>
        <button type="button" className="btn btn-danger btn-block" id="delete-account-btn" onClick={openDeleteAccount}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M4 7h16M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2m3 0v13a2 2 0 01-2 2H8a2 2 0 01-2-2V7h12z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M10 11v6M14 11v6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span>{t("settings.deleteAccountBtn")}</span>
        </button>
      </div>
    </div>
  );
}

export function SettingsSheet() {
  const t = useT();
  const { open, opens, expanded } = useSettingsSession();
  const is = (id: string) => expanded.includes(id);

  // Each visit starts at the top, or at the section it was opened for. Runs after the Sheet has been unhidden
  // (a child's layout effect runs first): scrollTop on a display:none
  // element is discarded.
  // biome-ignore lint/correctness/useExhaustiveDependencies: opens is the trigger, and starts `expanded` over
  useLayoutEffect(() => {
    const panel = document.querySelector<HTMLElement>("#settings-sheet > .sheet");
    if (!panel) return;
    // By its place in the page: where it is drawn is still moving, on its way in.
    const section = expanded[0] && document.getElementById(`accordion-${expanded[0]}`);
    panel.scrollTop = section ? section.offsetTop - 16 : 0;
  }, [opens]);

  return (
    <Sheet id="settings-sheet" open={open} onClose={closeSettings} title={t("settings.title")}>
      <ProfileCard />
      <Section
        id="preferences"
        contentId="preferences-root"
        expanded={is("preferences")}
        label={t("settings.groupPreferences")}
        trail={<PreferencesStat />}
        icon={icon(
          <>
            <path d="M4 6h5M13 6h7M4 12h11M19 12h1M4 18h7M15 18h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="9.5" cy="6" r="1.8" fill="currentColor" />
            <circle cx="15" cy="12" r="1.8" fill="currentColor" />
            <circle cx="11" cy="18" r="1.8" fill="currentColor" />
          </>,
        )}
      >
        <Preferences />
      </Section>
      <Section
        id="app"
        contentId="app-settings-root"
        expanded={is("app")}
        label={t("settings.groupApp")}
        icon={icon(
          <>
            <rect x="7" y="2.5" width="10" height="19" rx="2" stroke="currentColor" strokeWidth="1.6" />
            <path d="M10.5 18.5h3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </>,
        )}
      >
        <AppSettings />
      </Section>
      <Section
        id="ai-limits"
        contentId="ai-limits-root"
        expanded={is("ai-limits")}
        label={t("settings.groupAiLimits")}
        icon={icon(
          <>
            <path d="M12 2.5l2.1 5.9 5.9 2.1-5.9 2.1L12 18.5l-2.1-5.9L4 10.5l5.9-2.1L12 2.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            <path d="M19 15.5l.9 2.5 2.5.9-2.5.9-.9 2.5-.9-2.5-2.5-.9 2.5-.9.9-2.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          </>,
        )}
      >
        <AiLimits />
      </Section>
      <Section
        id="data"
        contentId="data-settings-root"
        expanded={is("data")}
        label={t("settings.groupData")}
        icon={icon(
          <>
            <path d="M12 4v11m0 0l-4-4m4 4l4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </>,
        )}
      >
        <DataSettings />
      </Section>
      <Section
        id="targets"
        contentId="targets-settings-root"
        expanded={is("targets")}
        label={t("settings.targetsGroupTitle")}
        trail={<TargetsStat />}
        icon={icon(
          <>
            <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="12" cy="12" r="1" fill="currentColor" />
          </>,
        )}
      >
        <TargetsSettings />
      </Section>
      <Section
        id="legal"
        expanded={is("legal")}
        label={t("settings.groupLegal")}
        icon={icon(
          <>
            <path
              d="M6 3.5h9l5 5V19a1.5 1.5 0 01-1.5 1.5h-12A1.5 1.5 0 016 19V5A1.5 1.5 0 017.5 3.5z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path d="M14.5 3.5V8a1 1 0 001 1h4.5M9 12.5h6M9 16h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </>,
        )}
      >
        <LegalLinks />
      </Section>
      <div className="settings-group settings-accordion">
        <button type="button" className="settings-accordion-header" id="open-feedback-btn" onClick={openFeedback}>
          <span className="settings-group-label">
            {icon(
              <>
                <path d="M4 5.5h16a1 1 0 011 1v10a1 1 0 01-1 1h-8.5L7 21v-3.5H4a1 1 0 01-1-1v-10a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                <path d="M8 10h8M8 13.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </>,
            )}
            <span>{t("settings.feedbackOpen")}</span>
          </span>
          {LINK_CHEVRON}
        </button>
      </div>
      <Section
        id="danger"
        danger
        expanded={is("danger")}
        label={t("settings.dangerZoneLabel")}
        trail={<span className="danger-eyebrow-badge">{t("settings.dangerZoneEyebrow")}</span>}
        icon={icon(
          <>
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
            <path d="M12 7.5v6M12 16.8v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </>,
        )}
      >
        <DangerZone />
      </Section>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("settings.close")}</SheetClose>
    </Sheet>
  );
}
