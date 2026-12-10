// The full photo behind a Journal thumbnail, for the lightbox (was
// js/photoStore.js). On this device only. Without one the lightbox shows the
// thumbnail, so nothing here ever fails out loud.
import { deleteHeroPhotoRecord, getHeroPhotoRecord, type HeroPhoto, listHeroPhotoRecordsOlderThan, purgeRecentScansOlderThan, putHeroPhotoRecord } from "../data/db";
import { folder, hasRoom } from "../data/files";

// The backend's Settings.retention_days: a photo goes when its log does.
const RETENTION_DAYS = 7;

const photos = folder("heroPhotos");
const fileName = (logId: string) => `${logId}.jpg`;

/** `loggedAt` is when it was eaten, not photographed: a log for a past day
 *  ages from that day. False if it was not kept. */
export async function putHeroPhoto(logId: string, blob: Blob, loggedAt: string | Date | undefined): Promise<boolean> {
  if (!logId || !blob || !(await hasRoom())) return false;
  const at = (loggedAt ? new Date(loggedAt).getTime() : 0) || Date.now();
  if (await photos.write(fileName(logId), blob)) {
    if (await putHeroPhotoRecord({ logId, loggedAt: at, engine: "opfs" })) return true;
    await photos.remove(fileName(logId)); // nothing would ever find it again
    return false;
  }
  return putHeroPhotoRecord({ logId, loggedAt: at, engine: "idb", blob });
}

/** Null: show the thumbnail. */
export async function getHeroPhoto(logId: string): Promise<Blob | null> {
  if (!logId) return null;
  const record = await getHeroPhotoRecord(logId);
  if (!record) return null;
  if (record.engine !== "opfs") return record.blob ?? null;
  return photos.read(fileName(logId)).catch(() => null);
}

export async function removeHeroPhoto(logId: string): Promise<void> {
  if (!logId) return;
  const record: HeroPhoto | null = await getHeroPhotoRecord(logId);
  if (record?.engine === "opfs") await photos.remove(fileName(logId));
  await deleteHeroPhotoRecord(logId);
}

let purged = false;
/** Logs age out on the server without a word, so their photos have to age out
 *  here. Once per visit. */
export async function purgeStalePhotos(): Promise<void> {
  if (purged) return;
  purged = true;
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  for (const { logId } of await listHeroPhotoRecordsOlderThan(cutoff)) await removeHeroPhoto(logId);
  await purgeRecentScansOlderThan(cutoff);
}

/** Every full photo on this device (an account deleted, or started over). */
export async function removeAllHeroPhotos(): Promise<void> {
  for (const { logId } of await listHeroPhotoRecordsOlderThan(Number.POSITIVE_INFINITY)) await removeHeroPhoto(logId);
}
