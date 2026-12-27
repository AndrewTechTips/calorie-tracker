// The legal documents and the account danger zone's two confirmations,
// ported from index.html's #legal-sheet,
// #reset-progress-sheet and #delete-account-sheet and their handlers in
// the static markup. Same markup and classes, so style.css styles them
// unchanged; the sheets themselves stack, drag and answer Back through
// components/Sheet.tsx.
//
// Reset and delete keep their original gates on purpose: a warning, one
// explicit confirm, and for deleting the account a typed word. There is no
// undo endpoint behind either, so a toast with "Undo" would be a false
// safety net.
import { useEffect, useLayoutEffect, useState } from "react";
import { api } from "../api/api";
import { logOut } from "../auth/session";
import { getLocale } from "../i18n/runtime";
import { getLastUpdated, getLegalDoc, renderLegalSectionsHtml } from "./legalContent";
import { deleteAllArchivedReports } from "./pdfArchive";
import { clearRecentScans } from "../data/db";
import { removeAllHeroPhotos } from "../log/photoStore";
import { clearAllSavedMealPhotos } from "../pantry/savedMealPhotos";
import { clearAllSavedMealStats } from "../pantry/savedMealStats";
import { showToast } from "../components/toast";
import { Sheet, SheetClose } from "../components/Sheet";
import { FeedbackSheet } from "./FeedbackSheet";
import { useLanguage, useT } from "../i18n";
import {
  closeDeleteAccount,
  closeLegal,
  closeResetProgress,
  confirmWordMatches,
  useAccountSheets,
} from "./sheetStore";

/** Long enough for the success toast to be read before the page goes. */
export const RELOAD_DELAY_MS = 900;

const SHEET_IDS = { legal: "legal-sheet", reset: "reset-progress-sheet", remove: "delete-account-sheet" } as const;

function WarningIcon() {
  return (
    <span className="status-banner-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3.5L22 20H2L12 3.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M12 9.5v4.2M12 16.7v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </span>
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function LegalSheet() {
  const { legal, legalOpen, legalOpens } = useAccountSheets();
  const lang = useLanguage();
  const t = useT();
  const doc = legal ? getLegalDoc(legal, lang) : null;

  // Each open starts at the top of its document: the sheet is reused, so
  // without this Terms scrolled halfway would open Privacy halfway down.
  // biome-ignore lint/correctness/useExhaustiveDependencies: legalOpens is the trigger, read nowhere else
  useLayoutEffect(() => {
    const panel = document.getElementById(SHEET_IDS.legal)?.querySelector(".sheet");
    if (panel) panel.scrollTop = 0;
  }, [legalOpens]);

  const updated = new Date(`${getLastUpdated()}T00:00:00`).toLocaleDateString(getLocale(), {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <Sheet id={SHEET_IDS.legal} open={legalOpen && doc !== null} onClose={closeLegal} title={doc?.title ?? ""}>
      <p className="legal-doc-updated">{t("legal.lastUpdated", { date: updated })}</p>
      <div
        className="legal-doc-body"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: authored in legalContent.ts (links, bold), never user input; the same renderer builds the public pages
        dangerouslySetInnerHTML={{ __html: doc ? renderLegalSectionsHtml(doc.sections) : "" }}
      />
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}

function ResetProgressSheet() {
  const { reset } = useAccountSheets();
  const t = useT();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (reset) setBusy(false);
  }, [reset]);

  const confirm = async () => {
    setBusy(true);
    try {
      await api.resetProgress();
      // The Pantry's usage tally and saved-meal photos live only on this
      // device, so the server cannot clear them; a reset that left them would
      // still remember the habits the user asked it to forget. Awaited so the
      // reload cannot race the clear.
      await Promise.all([clearAllSavedMealStats(), clearAllSavedMealPhotos(), removeAllHeroPhotos(), clearRecentScans()]);
      closeResetProgress();
      showToast(t("settings.resetProgressSuccessToast"), "success");
      // A reload rather than a patch: weight, measurements, workouts and the
      // offline snapshot all hold their own copies of what was just deleted.
      window.setTimeout(() => window.location.reload(), RELOAD_DELAY_MS);
    } catch (error) {
      setBusy(false);
      showToast(errorMessage(error, t("settings.resetProgressError")), "error");
    }
  };

  return (
    <Sheet id={SHEET_IDS.reset} open={reset} onClose={closeResetProgress} title={t("settings.resetProgressTitle")}>
      <div className="status-banner tone-warning" data-tone="warning">
        <WarningIcon />
        <p className="status-banner-text">{t("settings.resetProgressWarning")}</p>
      </div>
      <button type="button" className="btn btn-danger btn-block" disabled={busy} onClick={confirm}>
        {t("settings.resetProgressConfirmBtn")}
      </button>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
    </Sheet>
  );
}

function DeleteAccountSheet() {
  const { remove } = useAccountSheets();
  const t = useT();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  // A confirmation typed on an earlier visit never carries over.
  useEffect(() => {
    if (remove) {
      setTyped("");
      setBusy(false);
    }
  }, [remove]);

  const word = t("settings.deleteAccountConfirmWord");
  const matches = confirmWordMatches(typed, word);

  const confirm = async () => {
    if (!matches || busy) return;
    setBusy(true);
    try {
      await api.deleteAccount();
      // Before signing out: they are kept by account.
      await Promise.all([removeAllHeroPhotos(), clearRecentScans(), deleteAllArchivedReports()]);
      closeDeleteAccount();
      showToast(t("settings.deleteAccountSuccessToast"), "success");
      // The account is gone, so the session is dead; signing out still clears
      // it on this device even if its own request fails. The reload then
      // guarantees a clean boot whatever signOut did.
      await logOut().catch(() => {});
      window.setTimeout(() => window.location.reload(), RELOAD_DELAY_MS);
    } catch (error) {
      // The typed word is still right; only the request failed.
      setBusy(false);
      showToast(errorMessage(error, t("settings.deleteAccountError")), "error");
    }
  };

  return (
    <Sheet id={SHEET_IDS.remove} open={remove} onClose={closeDeleteAccount} title={t("settings.deleteAccountTitle")}>
      <div className="status-banner tone-danger" data-tone="danger">
        <WarningIcon />
        <p className="status-banner-text">{t("settings.deleteAccountWarning")}</p>
      </div>
      <label className="field">
          <span>{t("settings.deleteAccountConfirmLabel")}</span>
          <input
            type="text"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={word}
            onKeyDown={(event) => {
              if (event.key === "Enter") void confirm();
            }}
          />
        </label>
        <button type="button" className="btn btn-danger btn-block" disabled={!matches || busy} onClick={confirm}>
          {t("settings.deleteAccountConfirmBtn")}
        </button>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
    </Sheet>
  );
}

export function AccountSheets() {
  return (
    <>
      <LegalSheet />
      <ResetProgressSheet />
      <DeleteAccountSheet />
      <FeedbackSheet />
    </>
  );
}
