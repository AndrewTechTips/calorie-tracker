// The full-screen meal photo (UPGRADE_PLAN.md Phase 3.9c; was
// js/photoLightbox.js). Opens on the thumbnail that was tapped, then swaps in
// the full photo kept on this device (photoStore.ts) once it is read; a meal
// that has none keeps the thumbnail, silently.
//
// A dialog now: named by the meal, focus on Close and back on the card when
// it closes, Escape and Tab handled. What moves (the stage's transform, the
// scrim's opacity) is written here by hand, never rendered, so a re-render
// cannot undo an animation mid-flight. `hidden` is flipped by hand too, after
// mount, so the back button's observer sees the open.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "../i18n";
import { watchLayer } from "../shell/backButton";
import { closePhoto, getPhotoViewer, subscribePhotoViewer } from "./photoViewerStore";
import { getHeroPhoto } from "./photoStore";

const DRAG_CLOSE_PX = 110;
const DRAG_CLOSE_VELOCITY_PX_MS = 0.55; // a fast flick closes under the distance
const SETTLE_MS = 280;
const TAP_SLOP_PX = 6;

/** The full photo for this open, or null (none on this device, or not read yet). */
function useHeroPhoto(logId: string | null, opens: number): { hero: string | null; loading: boolean } {
  const [found, setFound] = useState<{ key: string; url: string | null; done: boolean }>({ key: "", url: null, done: true });
  const key = logId ? `${logId}:${opens}` : "";
  useEffect(() => {
    if (!logId) return;
    let cancelled = false;
    let url: string | null = null;
    setFound({ key, url: null, done: false });
    getHeroPhoto(logId)
      .then(async (blob) => {
        if (cancelled || !blob) return;
        url = URL.createObjectURL(blob);
        const decoder = new Image();
        decoder.src = url;
        await decoder.decode().catch(() => {}); // swapped in either way
        if (!cancelled) setFound({ key, url, done: true });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setFound((was) => (was.key === key && !was.done ? { ...was, done: true } : was));
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [logId, key]);
  return found.key === key ? { hero: found.url, loading: !found.done } : { hero: null, loading: Boolean(logId) };
}

export function PhotoViewer() {
  const t = useT();
  const { log, thumb, origin, opens } = useSyncExternalStore(subscribePhotoViewer, getPhotoViewer);
  const overlayRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { hero, loading } = useHeroPhoto(log?.id ?? null, opens);
  const moved = useRef(0);

  useLayoutEffect(() => {
    if (overlayRef.current) watchLayer(overlayRef.current);
  }, []);

  // Open and close.
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    const stage = stageRef.current;
    if (!overlay || !stage) return;
    if (log && overlay.hidden) {
      overlay.hidden = false;
      stage.style.transformOrigin = `${origin.x}% ${origin.y}%`;
      overlay.style.transition = "none";
      stage.style.transition = "none";
      overlay.style.opacity = "0";
      stage.style.transform = "scale(0.35)";
      void overlay.offsetHeight; // the starting frame, before the transitions go on
      closeRef.current?.focus({ preventScroll: true });
      const frame = requestAnimationFrame(() => {
        overlay.style.transition = "opacity 0.32s var(--ease)";
        stage.style.transition = "transform 0.38s var(--ease-bounce)";
        overlay.style.opacity = "1";
        stage.style.transform = "scale(1)";
      });
      return () => cancelAnimationFrame(frame);
    }
    if (!log && !overlay.hidden) {
      overlay.hidden = true;
      overlay.style.opacity = "";
      overlay.style.transition = "";
      stage.style.transform = "";
      stage.style.transition = "";
    }
    return undefined;
  }, [log, origin]);

  // Escape closes; Tab stays on the one control.
  useEffect(() => {
    if (!log) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePhoto();
      } else if (event.key === "Tab") {
        event.preventDefault();
        closeRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [log]);

  // Drag down anywhere on the stage: past the distance, or on a flick, it
  // closes; otherwise it springs back. One write per frame.
  const startDrag = (down: React.PointerEvent<HTMLDivElement>) => {
    const overlay = overlayRef.current;
    const stage = stageRef.current;
    if (!overlay || !stage || !down.isPrimary) return;
    const startY = down.clientY;
    const startTime = performance.now();
    let deltaY = 0;
    let frame: number | null = null;
    moved.current = 0;
    stage.style.transition = "none";
    overlay.style.transition = "none";
    const paint = () => {
      frame = null;
      stage.style.transform = `translateY(${deltaY}px) scale(${Math.max(1 - deltaY / 1400, 0.9)})`;
      overlay.style.opacity = String(Math.max(1 - deltaY / 500, 0.3));
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      deltaY = Math.max(0, e.clientY - startY);
      moved.current = Math.max(moved.current, Math.abs(e.clientY - startY));
      if (frame == null) frame = requestAnimationFrame(paint);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (frame != null) {
        cancelAnimationFrame(frame);
        paint();
      }
      const velocity = deltaY / Math.max(performance.now() - startTime, 1);
      if (deltaY > DRAG_CLOSE_PX || velocity > DRAG_CLOSE_VELOCITY_PX_MS) {
        closePhoto();
        return;
      }
      stage.style.transition = `transform ${SETTLE_MS}ms var(--ease)`;
      overlay.style.transition = `opacity ${SETTLE_MS}ms var(--ease)`;
      stage.style.transform = "";
      overlay.style.opacity = "1";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the field around the photo is a pointer shortcut; Escape and Close are the keyboard's way out
    <div
      ref={overlayRef}
      id="photo-lightbox"
      className="photo-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={log?.food_name ?? ""}
      hidden
      onClick={(e) => {
        // The dark field around the photo closes it; the photo itself does
        // not, and neither does the end of a drag that sprang back.
        if (moved.current > TAP_SLOP_PX) return;
        if (e.target === overlayRef.current || e.target === stageRef.current) closePhoto();
      }}
    >
      <button ref={closeRef} type="button" className="photo-lightbox-close" aria-label={t("common.close")} onClick={closePhoto}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
      <div ref={stageRef} className="photo-lightbox-stage" onPointerDown={startDrag}>
        {log ? <img className="photo-lightbox-img" src={hero ?? thumb} alt="" draggable={false} /> : null}
        {log && loading ? <div className="photo-lightbox-spinner" aria-hidden="true" /> : null}
      </div>
      <div className="photo-lightbox-caption">
        <span className="photo-lightbox-name">{log?.food_name}</span>
        <span className="photo-lightbox-cal">{log ? `${Math.round(log.calories)} kcal` : ""}</span>
      </div>
    </div>
  );
}
