// Discover's eager media pre-fetch (UPGRADE_PLAN.md Phase 3.3e; was
// warmDiscoverMediaCache in js/discover.js). sw.js's
// "ironlog:warm-media-cache" handler does the fetching, caching and
// evicting; this only decides which photos are worth warming ahead of time:
// the curated popular-exercise thumbnails (what an empty exercise search
// returns, see backend/routers/discover.py), so a gym-basement offline visit
// to the Workouts panel never opens onto a wall of blank cards. Recipe and
// plan photos are left to the service worker's lazy caching the first time
// they are seen online: they have no equivalent "default view" list.
//
// Fire-and-forget and best-effort: no loading state, no error shown, safe on
// every boot (an already-warm URL is a cheap cache hit on the worker side).
import { api } from "../../js/api.js";
import { CARD_IMAGE_WIDTH, wikimediaThumb } from "./art";

export async function warmDiscoverMediaCache(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.ready;
    // No worker controls this page yet (the very first load): the next
    // boot will.
    const controller = navigator.serviceWorker.controller;
    if (!controller) return;
    const exercises = (await api.searchExercises({})) as { image_url?: string | null }[];
    // The card thumbnail the grid actually requests, not the raw image.
    const urls = exercises.map((ex) => wikimediaThumb(ex.image_url, CARD_IMAGE_WIDTH)).filter(Boolean);
    if (urls.length) controller.postMessage({ type: "ironlog:warm-media-cache", urls });
  } catch {
    // Offline, a failed worker, …: never surfaced for a background nicety.
  }
}
