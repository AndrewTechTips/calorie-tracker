// A photo shared to the app from the phone's gallery. The service worker
// receives it (public/sw.js, handleShare) and leaves it here for the app it
// then opens.
const CACHE = "ironlog-shared-v1";
const key = () => new URL("shared-photo", location.href).href;

/** Once: it is not kept after. Null if there is none, or it cannot be read. */
export async function takeSharedPhoto(): Promise<File | null> {
  try {
    const cache = await caches.open(CACHE);
    const kept = await cache.match(key());
    if (!kept) return null;
    const photo = await kept.blob();
    await cache.delete(key());
    return new File([photo], "shared", { type: photo.type });
  } catch {
    return null;
  }
}

/** Sign-out. */
export async function forgetSharedPhoto(): Promise<void> {
  try {
    await caches.delete(CACHE);
  } catch {
    // storage is blocked: there is nothing in it
  }
}
