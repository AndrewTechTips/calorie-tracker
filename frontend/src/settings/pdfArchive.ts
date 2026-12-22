// The reports exported from Settings, kept on this device (was
// js/pdfArchiveStore.js). The download has already happened by then, so
// nothing here ever fails out loud.
import { deletePdfArchiveRecord, getPdfArchiveRecord, listPdfArchiveMeta, type PdfReport, putPdfArchiveRecord } from "../data/db";
import { folder, hasRoom } from "../data/files";
import { currentAccount } from "../data/accountStorage";

const MAX_COUNT = 20;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;

const reports = folder("pdfArchive");
const fileName = (id: string) => `${id}.pdf`;

// A report is everything someone ate and weighed: another account on this
// device never sees it. One from before this was kept shows for anyone, as
// it always did.
const isMine = (report: PdfReport): boolean => report.ownerId === undefined || report.ownerId === currentAccount();

/** Null if it was not kept. */
export async function archivePdfReport({
  blob,
  filename,
  days,
  lang,
}: {
  blob: Blob;
  filename: string;
  days: number;
  lang: string;
}): Promise<PdfReport | null> {
  const ownerId = currentAccount();
  if (!blob || !filename || !ownerId || !(await hasRoom())) return null;
  const id = `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const inFile = await reports.write(fileName(id), blob);
  const report: PdfReport = { id, filename, createdAt: Date.now(), sizeBytes: blob.size, days, lang, ownerId, engine: inFile ? "opfs" : "idb" };
  if (!(await putPdfArchiveRecord(inFile ? report : { ...report, blob }))) {
    if (inFile) await reports.remove(fileName(id));
    return null;
  }
  await enforceCaps();
  return report;
}

/** Newest first, without the files. */
export const listArchivedReports = async (): Promise<PdfReport[]> => (await listPdfArchiveMeta()).filter(isMine);

/** Null: it is gone. */
export async function getArchivedReportFile(id: string): Promise<Blob | null> {
  if (!id) return null;
  const report = await getPdfArchiveRecord(id);
  if (!report || !isMine(report)) return null;
  if (report.engine !== "opfs") return report.blob ?? null;
  return reports.read(fileName(id)).catch(() => null);
}

export async function deleteArchivedReport(id: string): Promise<void> {
  if (!id) return;
  const report = await getPdfArchiveRecord(id);
  if (report?.engine === "opfs") await reports.remove(fileName(id));
  await deletePdfArchiveRecord(id);
}

/** The signed-in account's reports, when the account is deleted. */
export async function deleteAllArchivedReports(): Promise<void> {
  for (const { id } of await listArchivedReports()) await deleteArchivedReport(id);
}

const totalOf = (entries: PdfReport[]): number => entries.reduce((sum, entry) => sum + (entry.sizeBytes || 0), 0);

export async function getArchiveUsageSummary() {
  const entries = await listArchivedReports();
  return { count: entries.length, totalBytes: totalOf(entries), maxCount: MAX_COUNT };
}

/** Deletes the oldest, only as many as it takes. */
async function enforceCaps(): Promise<void> {
  const entries = await listArchivedReports();
  let bytes = totalOf(entries);
  while (entries.length > MAX_COUNT || bytes > MAX_TOTAL_BYTES) {
    const oldest = entries.pop();
    if (!oldest) return;
    bytes -= oldest.sizeBytes || 0;
    await deleteArchivedReport(oldest.id);
  }
}

/** A byte count as the archive shows it. */
export function formatFileSize(bytes: number | undefined): string {
  if (!bytes) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
