// The report on the screen, and its PDF. The PDF is begun as soon as the report
// opens, so that Share finds it ready: share() needs a recent tap, and drawing
// one between the tap and the call could use that up on a slow phone.
import { useSyncExternalStore } from "react";
import { currentAccount, onAccountChange } from "../data/accountStorage";
import { saveFile, shareOrSave } from "../lib/shareFile";
import { refreshArchiveUsage } from "../settings/archiveStore";
import { archivePdfReport } from "../settings/pdfArchive";
import type { Report } from "./contents";

export interface OpenReport {
  report: Report;
  days: number;
  /** The day it was made, for the file's name. */
  today: string;
}

let current: OpenReport | null = null;
let pdf: Promise<File> | null = null;
/** Kept once, however many times it is saved and sent. */
let kept = false;
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};

function makePdf({ report, today }: OpenReport): Promise<File> {
  const made = import("./pdf").then(
    ({ drawReport }) => new File([drawReport(report).output("blob")], `iron-log-${today}.pdf`, { type: "application/pdf" }),
  );
  made.catch((error) => {
    console.warn("The report's PDF could not be made", error);
    // The next tap tries again.
    if (pdf === made) pdf = null;
  });
  return made;
}

export function openReport(open: OpenReport): void {
  current = open;
  kept = false;
  pdf = makePdf(open);
  changed();
}

export function closeReport(): void {
  if (!current) return;
  current = null;
  pdf = null;
  changed();
}

// What someone ate and weighs does not stay on the screen for the next person.
onAccountChange(closeReport);

async function file(): Promise<{ made: File; keep: () => void } | null> {
  const open = current;
  if (!open) return null;
  const account = currentAccount();
  pdf ??= makePdf(open);
  const made = await pdf;
  // Closed, or someone else's by now.
  if (current !== open || account !== currentAccount()) return null;
  return {
    made,
    keep: () => {
      if (kept) return;
      kept = true;
      void archivePdfReport({ blob: made, filename: made.name, days: open.days, lang: open.report.lang }).then((entry) => {
        if (entry) void refreshArchiveUsage();
      });
    },
  };
}

/** False when there was nothing to save any more. Fails if it cannot be made. */
export async function savePdf(): Promise<boolean> {
  const ready = await file();
  if (!ready) return false;
  saveFile(ready.made, ready.made.name);
  ready.keep();
  return true;
}

export async function sharePdf(): Promise<"shared" | "saved" | null> {
  const ready = await file();
  if (!ready) return null;
  const how = await shareOrSave(ready.made, ready.made.name);
  ready.keep();
  return how;
}

export const useReport = (): OpenReport | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => current,
  );
