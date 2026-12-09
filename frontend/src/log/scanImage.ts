// Shrinking a scan photo before it is uploaded, and the small thumbnail kept
// for the Journal (UPGRADE_PLAN.md 3.7d1; was in js/scan.js).
//
// 1280 IS NOT A BILLING LEVER. It was introduced as one, on the belief that
// Gemini bills 258 tokens per 768x768 tile. Measured 2026-09-11 with
// count_tokens on real meal photos at seven sizes each, gemini-3.8-flash
// charges a flat ~1,064-1,100 input tokens per image from 288x384 to
// 3000x4000, and real scans' usage_metadata agrees. Resizing saves zero
// Gemini spend.
//
// It stays for what survives: upload bytes (932 KB -> 284 KB on a real phone
// photo, the "smooth on cellular" win), HEIC -> JPEG so routers/scan.py can
// pixel-verify the upload with Pillow, and a mildly faster scan. And 1280
// rather than higher because a paired A/B through analyze_food_image, 1280
// against the original, found identification unchanged in 34 of 34 runs and
// portion mass moving on one photo of two with no ground truth for either
// side. Still untested: a thin garnish, a sauce, a small side, the details a
// lower resolution would lose first.
//
// To measure a change here, use backend/scripts/eval_vision_resolution.py
// with repeats per condition. backend/tests/test_retrieval_eval.py starts
// downstream of the photo and cannot see this constant at all.
export const MAX_DIMENSION = 1280;
const JPEG_QUALITY = 0.85;

// Decode first, then decide: createImageBitmap is the only thing that knows
// whether this browser can read the file, so Safari resizes HEIC (the iPhone
// camera default) like anything else, and a browser that cannot falls back
// to the original. Any failure anywhere sends the original: compressing is
// an optimisation, never a requirement. Two older gates are gone because both
// leaked full-resolution photos: a "small enough in bytes" early return
// (a modern encoder fits 4032x3024 in ~1.2 MB) and a blanket HEIC skip.
export async function compressImage(file: File): Promise<File> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    // Already inside the cap: a second JPEG pass costs quality for nothing.
    if (scale >= 1) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    if (!blob) return file;
    // Kept even if the re-encode came out a little larger in bytes: the
    // resize is the point, and refusing it would bring the old byte gate back.
    return new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" });
  } catch {
    return file;
  } finally {
    bitmap?.close?.();
  }
}

// Local only (IndexedDB, no server cost), so sharp rather than a postage
// stamp: a few KB more per entry is worth it even at 30 stored.
const THUMB_MAX_DIMENSION = 480;
const THUMB_JPEG_QUALITY = 0.82;

/** The Journal thumbnail of a photo, or null (it never blocks the scan). */
export async function makeThumbnail(file: Blob): Promise<Blob | null> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, THUMB_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", THUMB_JPEG_QUALITY));
  } catch {
    return null;
  } finally {
    bitmap?.close?.();
  }
}
