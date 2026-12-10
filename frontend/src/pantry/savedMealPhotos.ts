// A saved meal's photo: a copy of the scan it was saved from (was
// js/savedMealPhotos.js). It lives as long as the meal does, not as long as
// the scan. On this device only; one without a photo shows its macro mark.
import { clearSavedMealPhotos, deleteSavedMealPhoto, getRecentScanBlobByLogId, getSavedMealPhotos, putSavedMealPhoto } from "../data/db";

// Read while the Pantry's cards render, so it has to be at hand.
let urls = new Map<string, string>();
// Goes up when what is stored changes: a read begun before that is out of date.
let version = 0;

function drop(mealId: string): void {
  const url = urls.get(mealId);
  if (url) URL.revokeObjectURL(url);
  urls.delete(mealId);
}

/** Reads them all, at start. */
export async function refreshSavedMealPhotos(): Promise<void> {
  const at = version;
  const rows = await getSavedMealPhotos();
  if (at !== version) return refreshSavedMealPhotos();
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls = new Map(rows.filter((row) => row?.thumbnail).map((row) => [row.mealId, URL.createObjectURL(row.thumbnail)]));
}

export const savedMealPhotoUrl = (mealId: string): string | undefined => urls.get(mealId);

/** Copies the photo of log `logId`, if it has one. False: nothing to show. */
export async function attachPhotoFromLog(mealId: string | undefined, logId: string | undefined): Promise<boolean> {
  if (!mealId || !logId) return false;
  const blob = await getRecentScanBlobByLogId(logId);
  return blob ? attachPhotoBlob(mealId, blob) : false;
}

export async function attachPhotoBlob(mealId: string, blob: Blob): Promise<boolean> {
  if (!mealId || !blob) return false;
  const at = ++version;
  if (!(await putSavedMealPhoto(mealId, blob))) return false;
  if (cleared > at) return false; // signed out meanwhile
  drop(mealId);
  urls.set(mealId, URL.createObjectURL(blob));
  return true;
}

export async function detachPhoto(mealId: string | undefined): Promise<void> {
  if (!mealId) return;
  version++;
  drop(mealId);
  await deleteSavedMealPhoto(mealId);
}

/** The version at which everything was last thrown away. */
let cleared = 0;

/** Signing out, or starting over. Nothing reloads the page, so what is in
 *  memory has to go too. */
export async function clearAllSavedMealPhotos(): Promise<void> {
  cleared = ++version;
  for (const id of [...urls.keys()]) drop(id);
  await clearSavedMealPhotos();
}

/** Deletes the photos of meals that are gone (deleted on another device,
 *  say). An empty list means "not known", never "there are none". */
export async function reconcile(liveMealIds: Iterable<string>): Promise<number> {
  const live = new Set(liveMealIds);
  if (!live.size) return 0;
  const gone = (await getSavedMealPhotos()).filter((row) => !live.has(row.mealId));
  for (const row of gone) await detachPhoto(row.mealId);
  return gone.length;
}
