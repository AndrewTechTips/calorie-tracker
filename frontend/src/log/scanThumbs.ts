// The Journal's scan photos (UPGRADE_PLAN.md 3.7d1; was in js/scan.js): a
// small local history of scan thumbnails in IndexedDB (db.js's recentScans
// store), joined to Journal cards by the real log id. Saved at CONFIRM time,
// never when the result first comes back: a scan reviewed and then
// abandoned was never eaten, so it does not belong in the history. A scan
// whose log has aged out or been deleted simply never matches a card again,
// and the capped, self-pruning store needs no cleanup of its own.
import { addRecentScan, deleteRecentScanByLogId, listRecentScans } from "../data/db";
import { putHeroPhoto, removeHeroPhoto } from "./photoStore";
import { attachPhotoBlob } from "../pantry/savedMealPhotos";
import { makeThumbnail } from "./scanImage";

interface RecentScan {
  logId?: string | null;
  thumbnail: Blob;
}

// The object URLs of the last refresh, revoked before the next so a long
// session never leaks them. thumbnailsByLogId is the one synchronous cache
// the Journal reads, filled only here.
let objectUrls: string[] = [];
let thumbnailsByLogId = new Map<string, string>();
const onChanged = new Set<() => void>();
/** The photos have new addresses: whoever shows one draws again. */
export function onThumbnailsChanged(fn: () => void): void {
  onChanged.add(fn);
}

/** Re-reads the store (at boot, and after every confirmed scan). Cheap: a
 *  capped-at-30 IndexedDB read. */
export async function refreshThumbnailCache(): Promise<void> {
  const scans = (await listRecentScans(30)) as RecentScan[];
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls = [];
  const next = new Map<string, string>();
  // Newest first: a log's newest photo wins if there were ever two.
  for (const scan of scans) {
    if (!scan.logId || next.has(scan.logId)) continue;
    const url = URL.createObjectURL(scan.thumbnail);
    objectUrls.push(url);
    next.set(scan.logId, url);
  }
  thumbnailsByLogId = next;
  for (const fn of onChanged) fn();
}

/** A Journal card's photo, synchronously; undefined for none. */
export function getScanThumbnailUrl(logId: string): string | undefined {
  return thumbnailsByLogId.get(logId);
}

interface ScanPayload {
  food_name: string;
  calories: number;
}
interface CreatedLog {
  id?: string;
  logged_at?: string;
}

/**
 * After a confirmed scan, fire and forget: the sheet has already closed.
 * `logPromise` is submitNewLog's result (it never rejects; offline it
 * resolves to undefined). `favoritePromise` is the saved meal the same
 * confirm created, or null: it is gathered here because this is where the
 * thumbnail bytes are, so the favourite's photo cannot race the thumbnail.
 */
export function saveScanThumbnail(
  file: Blob | null,
  payload: ScanPayload,
  logPromise: Promise<CreatedLog | undefined>,
  onReady: (() => void) | undefined,
  favoritePromise: Promise<{ id?: string } | null> | null,
): void {
  if (!file) return; // a description or a barcode has no photo
  Promise.all([makeThumbnail(file), logPromise, favoritePromise ?? null]).then(([thumbnail, created, favorite]) => {
    if (!thumbnail) return;
    if (favorite?.id) attachPhotoBlob(favorite.id, thumbnail).then(() => onReady?.());
    addRecentScan({ thumbnail, foodName: payload.food_name, calories: payload.calories, logId: created?.id || null })
      .then(refreshThumbnailCache)
      .then(() => onReady?.());
    // The lightbox's full photo: the already compressed upload, reused as is.
    if (created?.id) putHeroPhoto(created.id, file, created.logged_at);
  });
}

/**
 * A Smart Tools edit that captured a NEW photo for an existing entry. The
 * old thumbnail and hero photo are deleted first, then the new ones added:
 * adding alongside would leave two racing for one log id, and the older one
 * would win the newest-first read.
 */
export async function replaceScanThumbnail(
  logId: string,
  file: Blob | null,
  foodName: string,
  calories: number,
  loggedAt: string | undefined,
  onReady?: () => void,
): Promise<void> {
  if (!file || !logId) return;
  const thumbnail = await makeThumbnail(file);
  if (!thumbnail) return;
  await deleteRecentScanByLogId(logId);
  await addRecentScan({ thumbnail, foodName, calories, logId });
  await refreshThumbnailCache();
  await removeHeroPhoto(logId);
  putHeroPhoto(logId, file, loggedAt);
  onReady?.();
}
