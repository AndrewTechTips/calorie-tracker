// The "About this card" sheet (UPGRADE_PLAN.md Phase 3.4b; was
// #card-info-sheet-overlay in index.html and progress.js's CARD_INFO). Each
// icon is that metric's own card-header glyph and its accent the card's
// data-accent, so the sheet reads as a continuation of what opened it.
import type { ReactNode } from "react";
import { Sheet, SheetClose } from "../components/Sheet";
import { t } from "../i18n";
import { type CardInfoKey, closeCardInfo, useCardInfo } from "./cardInfo";
import { usePT } from "./i18n";

const FLAME = (
  <path
    d="M12 3.5c1.2 3 4.3 4.8 4.3 8.7a4.3 4.3 0 01-8.6 0c0-1.7.9-2.6 1.7-3.5-.1 1.4.7 2 1.5 1.5-.8-2.1.2-4.7 1.1-6.7z"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinejoin="round"
  />
);

const CARD_INFO: Record<CardInfoKey, { accent: string; icon: ReactNode }> = {
  streak: { accent: "streak", icon: FLAME },
  calories: { accent: "calories", icon: FLAME },
  macros: {
    accent: "macros",
    icon: (
      <>
        <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 4v8h8" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </>
    ),
  },
  history: {
    accent: "history",
    icon: (
      <>
        <path d="M4 12a8 8 0 118 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M4 6v4.5h4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 8v4.5l3 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  adaptive: {
    accent: "adaptive",
    icon: (
      <>
        <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="1" fill="currentColor" />
      </>
    ),
  },
  foods: {
    accent: "foods",
    icon: <path d="M5 19V10M12 19V5M19 19v-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  },
  workout: {
    accent: "workout",
    icon: (
      <path
        d="M4 10v4M2.5 9v6M7 8v8M17 8v8M19.5 9v6M21.5 10v4M7 12h10"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  forecast: {
    accent: "forecast",
    icon: (
      <>
        <path d="M4 19l5-6 4 3 6-8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15 8h4v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  weight: {
    accent: "weight",
    icon: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 9v3l2 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  measurements: {
    accent: "measurements",
    icon: (
      <>
        <rect x="8" y="3" width="8" height="18" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
        <path d="M8 7.5h3M8 11.5h4M8 15.5h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </>
    ),
  },
  achievements: {
    accent: "achievements",
    icon: (
      <path
        d="M12 3l1.8 5.6L19.5 10l-5.7 1.4L12 17l-1.8-5.6L4.5 10l5.7-1.4L12 3z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    ),
  },
};

export function CardInfoSheet() {
  const { key, open } = useCardInfo();
  const pt = usePT();
  const title = key ? pt(`cardInfo.${key}.title`) : "";
  const info = key ? CARD_INFO[key] : null;
  return (
    <Sheet id="card-info-sheet-overlay" open={open} onClose={closeCardInfo} label={title} sheetClassName="sheet glass card-info-sheet">
      <div className="card-info-sheet-header">
        <span className="card-info-sheet-icon card-icon-badge" id="card-info-sheet-icon" data-accent={info?.accent} aria-hidden="true">
          {info ? (
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              {info.icon}
            </svg>
          ) : null}
        </span>
        <h2 id="card-info-sheet-title">{title}</h2>
        <SheetClose className="card-info-sheet-close" label={t("common.close")}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </SheetClose>
      </div>
      <p className="card-info-sheet-body" id="card-info-sheet-body">
        {key ? pt(`cardInfo.${key}.body`) : ""}
      </p>
    </Sheet>
  );
}
