// Settings → Your data (UPGRADE_PLAN.md Phase 3.1c-3): the PDF export and
// the on-device archive of every report exported. Same markup, ids and
// classes as index.html had, so style.css styles it unchanged.
import { useEffect, useState } from "react";
import { api } from "../api/api";
import { getLocale } from "../../js/i18n.js";
import { putBack } from "../data/undo";
import { animateItemRemoval } from "../components/motion";
import { deleteWithUndo } from "../components/deleteWithUndo";
import { formatFileSize } from "./pdfArchive";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import { deleteArchivedReport } from "./pdfArchive";
import type { components } from "../api/schema";
import { SegmentedControl } from "../components/primitives";
import { Sheet, SheetClose } from "../components/Sheet";
import { type Lang, useLanguage, useT } from "../i18n";
import { useBootData } from "../react/island";
import { downloadReport, forgetPrefetch, prefetchForShare, shareReport } from "./archiveFiles";
import { type ArchiveEntry, getArchiveState, loadArchive, refreshArchiveUsage, setArchiveEntries, useArchive } from "./archiveStore";
import { useSettingsOpens } from "./settingsSession";

type Schemas = components["schemas"];

export const EXPORT_RANGES = [
  { days: 2, key: "export.range2days" },
  { days: 3, key: "export.range3days" },
  { days: 7, key: "export.rangeAll" },
] as const;

const rangeKey = (days: number) => EXPORT_RANGES.find((r) => r.days === days)?.key ?? "export.rangeAll";

const DOC_ICON = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M7 3.5h7l4 4V20a1 1 0 01-1 1H7a1 1 0 01-1-1V4.5a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M9.5 12.5h5M9.5 16h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

function ExportCard() {
  const t = useT();
  const appLang = useLanguage();
  const opens = useSettingsOpens();
  const targets = useBootData<Schemas["TargetsResponse"]>("targets");
  const [lang, setLang] = useState<Lang>(appLang);
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);

  // Each visit starts from the app's language; a report can still be made
  // in the other one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: opens is the trigger
  useEffect(() => setLang(appLang), [opens]);

  const exportPdf = async () => {
    setBusy(true);
    try {
      const pdf = await import("../../js/pdfExport.js");
      const [, logs, water, weight, measurements, workouts] = await Promise.all([
        pdf.ensurePdfLibsLoaded(),
        api.listLogs(days),
        api.listWaterHistory(days),
        api.listWeight(days),
        api.listMeasurements(),
        api.listWorkoutSessions(),
      ]);
      await pdf.downloadExportPdf(logs, water, weight, measurements, workouts, days, lang, targets, {
        onArchived: () => void refreshArchiveUsage(),
      });
      showToast(t("export.exportSuccess"), "success");
    } catch (error) {
      showToast(error instanceof Error && error.message ? error.message : t("export.exportFailed"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-subsection export-card">
      <h3>{t("export.sectionTitle")}</h3>
      <p className="settings-hint">{t("export.hint")}</p>
      {/* The report's language, independent of the app's. */}
      <SegmentedControl
        className="export-lang-tabs"
        label={t("settings.language")}
        value={lang}
        onChange={setLang}
        options={[
          { value: "en", label: "English" },
          { value: "ro", label: "Română" },
        ]}
      />
      <div className="export-row">
        <select
          id="export-range"
          className="export-select"
          aria-label={t("export.rangeLabel")}
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
        >
          {EXPORT_RANGES.map((range) => (
            <option key={range.days} value={range.days}>
              {t(range.key)}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-primary" id="export-btn" disabled={busy} onClick={exportPdf}>
          {t("export.exportBtn")}
        </button>
      </div>
    </div>
  );
}

function ArchiveRow({ entry, canShare }: { entry: ArchiveEntry; canShare: boolean }) {
  const t = useT();
  const date = new Date(entry.createdAt).toLocaleDateString(getLocale(), { year: "numeric", month: "short", day: "numeric" });
  const meta = `${date} · ${t(rangeKey(entry.days))} · ${formatFileSize(entry.sizeBytes)}`;
  const failed = () => showToast(t("pdfArchive.openFailed"), "error");

  const remove = async () => {
    forgetPrefetch(entry.id);
    await animateItemRemoval("pdf-archive-list", entry.id);
    vibrate(10);
    const before = getArchiveState().entries;
    deleteWithUndo({
      removeNow: () => setArchiveEntries(getArchiveState().entries.filter((e) => e.id !== entry.id)),
      restore: () => setArchiveEntries(putBack(getArchiveState().entries, before, entry.id)),
      callDelete: () => deleteArchivedReport(entry.id),
      removedToastKey: "pdfArchive.deletedToast",
      revertToastKey: "pdfArchive.deleteFailedToast",
    });
  };

  return (
    <li className="log-item" data-id={entry.id}>
      <div className="log-item-icon history-item-icon">{DOC_ICON}</div>
      <div className="log-item-body">
        <div className="log-item-name">{entry.filename}</div>
        <div className="log-item-meta">{meta}</div>
      </div>
      <div className="log-item-actions">
        {canShare ? (
          <button
            type="button"
            data-action="share-report"
            aria-label={t("pdfArchive.share")}
            onPointerDown={() => prefetchForShare(entry)}
            onClick={async () => {
              if (!(await shareReport(entry))) failed();
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="18" cy="5" r="2.3" stroke="currentColor" strokeWidth="1.6" />
              <circle cx="6" cy="12" r="2.3" stroke="currentColor" strokeWidth="1.6" />
              <circle cx="18" cy="19" r="2.3" stroke="currentColor" strokeWidth="1.6" />
              <path d="M8.1 10.8l7.8-4.4M8.1 13.2l7.8 4.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        ) : null}
        <button
          type="button"
          data-action="download-report"
          aria-label={t("pdfArchive.download")}
          onClick={async () => {
            if (!(await downloadReport(entry))) failed();
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 4v11m0 0l-4-4m4 4l4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <button type="button" data-action="delete-report" aria-label={t("common.delete")} onClick={remove}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a1 1 0 001 1h6a1 1 0 001-1V7"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
    </li>
  );
}

function ArchiveSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { entries, listed, count, totalBytes, maxCount } = useArchive();
  // Share only where the browser can share files; Download always works.
  const canShare = typeof navigator.canShare === "function";
  return (
    <Sheet id="pdf-archive-sheet" open={open} onClose={onClose} title={t("pdfArchive.title")}>
      <p className="settings-hint" id="pdf-archive-usage-hint">
        {t("pdfArchive.usageHint", { count, max: maxCount, size: formatFileSize(totalBytes) })}
      </p>
      <ul id="pdf-archive-list" className="log-list">
        {listed && entries.length === 0 ? (
          <li className="empty-state" id="pdf-archive-empty">
            <span className="empty-state-icon" aria-hidden="true">
              {DOC_ICON}
            </span>
            <span>{t("pdfArchive.empty")}</span>
          </li>
        ) : null}
        {entries.map((entry) => (
          <ArchiveRow key={entry.id} entry={entry} canShare={canShare} />
        ))}
      </ul>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}

export function DataSettings() {
  const t = useT();
  const { count } = useArchive();
  const [archiveOpen, setArchiveOpen] = useState(false);

  useEffect(() => {
    void refreshArchiveUsage();
  }, []);

  return (
    <>
      <ExportCard />
      <button
        type="button"
        className="settings-link-row"
        id="open-pdf-archive-btn"
        onClick={() => {
          forgetPrefetch();
          setArchiveOpen(true);
          void loadArchive();
        }}
      >
        <span className="settings-link-row-label">
          <svg className="settings-link-row-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M7 3.5h7l4 4V20a1 1 0 01-1 1H7a1 1 0 01-1-1V4.5a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            <path d="M9.5 12.5h5M9.5 16h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span>{t("pdfArchive.linkLabel")}</span>
          {count > 0 ? (
            <span className="settings-link-row-badge" id="pdf-archive-count-badge">
              {count}
            </span>
          ) : null}
        </span>
        <svg className="settings-link-row-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <ArchiveSheet open={archiveOpen} onClose={() => setArchiveOpen(false)} />
    </>
  );
}
