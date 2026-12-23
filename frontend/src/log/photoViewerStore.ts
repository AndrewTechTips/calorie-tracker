// What the full-screen meal photo shows (UPGRADE_PLAN.md Phase 3.9c; was
// js/photoLightbox.js). No React: the Journal opens it from a tap, and the
// view (PhotoViewer.tsx) is downloaded the first time a photo is opened.
import { styled } from "../app/screenStyles";
import { lockAppScroll, unlockAppScroll } from "../shell/scrollLock";

export interface ViewedLog {
  id: string;
  food_name: string;
  calories: number;
}

export interface PhotoViewerState {
  log: ViewedLog | null;
  /** The thumbnail already on screen: painted at once, before the full photo. */
  thumb: string;
  /** Where the thumbnail was, as % of the viewport: the photo grows from there. */
  origin: { x: number; y: number };
  /** Goes up at each open, so a second open of the same photo starts over. */
  opens: number;
}

let state: PhotoViewerState = { log: null, thumb: "", origin: { x: 50, y: 50 }, opens: 0 };
const listeners = new Set<() => void>();
let returnFocus: HTMLElement | null = null;

export function getPhotoViewer(): PhotoViewerState {
  return state;
}

export function subscribePhotoViewer(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function set(next: Partial<PhotoViewerState>): void {
  state = { ...state, ...next };
  for (const fn of listeners) fn();
}

let mounted = false;
function mountView(): void {
  if (mounted) return;
  mounted = true;
  let host = document.getElementById("photo-viewer-root");
  if (!host) {
    host = document.createElement("div");
    host.id = "photo-viewer-root";
    document.body.appendChild(host);
  }
  const into = host;
  styled(import("./mountLog"))
    .then((m) => m.mountPhotoViewer(into))
    .catch((err) => {
      mounted = false;
      closePhoto();
      console.error("The photo viewer failed to load", err);
    });
}

/** Opens `log`'s photo, growing out of the thumbnail that was tapped. */
export function openPhoto(log: ViewedLog, thumbnail: HTMLImageElement): void {
  const rect = thumbnail.getBoundingClientRect();
  const origin = {
    x: ((rect.left + rect.width / 2) / window.innerWidth) * 100,
    y: ((rect.top + rect.height / 2) / window.innerHeight) * 100,
  };
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  set({ log: { id: log.id, food_name: log.food_name, calories: log.calories }, thumb: thumbnail.src, origin, opens: state.opens + 1 });
  lockAppScroll("photo");
  mountView();
}

/** Closes it and gives focus back to what opened it. */
export function closePhoto(): void {
  if (!state.log) return;
  set({ log: null, thumb: "" });
  unlockAppScroll("photo");
  const target = returnFocus;
  returnFocus = null;
  if (target?.isConnected) target.focus({ preventScroll: true });
}

/** Sign-out: the photo was the last account's. */
export function resetPhotoViewer(): void {
  returnFocus = null;
  if (!state.log) return;
  set({ log: null, thumb: "" });
  unlockAppScroll("photo");
}
