// Download and share for an archived report (Settings → Your data → PDF
// Archive), moved from app.js unchanged in behaviour.
//
// Download, never "open in a new tab": a blob: URL document inherits this
// page's CSP, which blocks the browser PDF viewer's own inline styles and
// collapses it to a sliver. A downloaded file opens outside this origin.
//
// Share needs the tap's transient activation, and an OPFS/IndexedDB read
// between the tap and share() can use it up (reliably so in an installed
// Android PWA). So the file is read on pointerdown, before the click, and
// the click usually awaits an already-settled promise.
import { getArchivedReportFile } from "../../js/pdfArchiveStore.js";
import type { ArchiveEntry } from "./archiveStore";

const prefetched = new Map<string, Promise<File | null>>();

/** A File the OS share sheet accepts: a .pdf name and an explicit type. */
function shareableFile(entry: ArchiveEntry | undefined, blob: Blob | null): File | null {
  if (!entry || !blob) return null;
  const name = entry.filename?.toLowerCase().endsWith(".pdf") ? entry.filename : `${entry.filename || "report"}.pdf`;
  return new File([blob], name, { type: "application/pdf" });
}

export function prefetchForShare(entry: ArchiveEntry): void {
  if (prefetched.has(entry.id)) return;
  prefetched.set(
    entry.id,
    getArchivedReportFile(entry.id)
      .then((blob: Blob | null) => shareableFile(entry, blob))
      .catch(() => null),
  );
}

export function forgetPrefetch(id?: string): void {
  if (id) prefetched.delete(id);
  else prefetched.clear();
}

/** False when the report can no longer be read. */
export async function downloadReport(entry: ArchiveEntry): Promise<boolean> {
  const file: Blob | null = await getArchivedReportFile(entry.id);
  if (!file) return false;
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = entry.filename || "report.pdf";
  document.body.append(link);
  link.click();
  link.remove();
  // The download reads the blob synchronously, so it can go at once.
  URL.revokeObjectURL(url);
  return true;
}

/** Native share where the platform can share a file, else a download.
 *  False when the report can no longer be read. */
export async function shareReport(entry: ArchiveEntry): Promise<boolean> {
  const pending = prefetched.get(entry.id);
  prefetched.delete(entry.id);
  const file = pending ? await pending : shareableFile(entry, await getArchivedReportFile(entry.id));
  if (!file) return false;
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: entry.filename });
      return true;
    }
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") return true; // the user closed the share sheet
  }
  return downloadReport(entry);
}
