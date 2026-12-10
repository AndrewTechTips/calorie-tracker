// Bottom sheet for React islands (UPGRADE_PLAN.md Phase 2.2).
//
// It joins the legacy sheet system rather than replacing it, because a React
// sheet has to stack with, and behave exactly like, the 36 static ones
// around it:
//   * opened and closed through ui.js's openSheet()/closeSheet(), which own
//     the stacking order, the page scroll lock and the entrance animation;
//   * registered with ui.js (drag-to-dismiss from the handle, closed by
//     closeAllSheets() at sign-out) and with backButton.js (system back);
//   * same markup and classes (.sheet-overlay > .sheet.glass > .sheet-handle).
//
// The legacy side can close it without React being involved — a drag, a
// back press, a sign-out. Those all end in `hidden` being set, so the sheet
// watches its own `hidden` attribute and reports the close through onClose.
// That is the same signal backButton.js already relies on.
//
// Added over the static sheets: role="dialog" with aria-modal and a label,
// Escape to close (top sheet only), focus moved into the sheet on open and
// kept there with Tab, and returned to whatever opened it on close.
import { createContext, type ReactNode, useContext, useEffect, useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { watchLayer } from "../../js/backButton.js";
import { isBackdropTap } from "../../js/backdrop.js";
import { closeSheet, openSheet, registerSheet, unregisterSheet } from "../../js/ui.js";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const SheetContext = createContext<{ id: string; close: () => void } | null>(null);

export interface SheetProps {
  /** A stable DOM id, unique in the page (the legacy sheet machinery and
   *  the back button address sheets by id). */
  id: string;
  open: boolean;
  onClose: () => void;
  /** The visible heading. A full-screen sheet with its own header leaves it
   *  out and names itself with `label` instead. */
  title?: ReactNode;
  /** The dialog's accessible name when there is no `title`. */
  label?: string;
  /** Shown above the title (a detail sheet's photo). */
  header?: ReactNode;
  /** The sheet's own classes (default "sheet glass"). */
  sheetClassName?: string;
  /** The drag handle (default shown). A sheet without one cannot be
   *  dragged away; ui.js skips it. */
  handle?: boolean;
  children?: ReactNode;
}

function isTopSheet(overlay: HTMLElement): boolean {
  const open = document.querySelectorAll<HTMLElement>(".sheet-overlay:not([hidden])");
  return open[open.length - 1] === overlay;
}

export function Sheet({ id, open, onClose, title, label, header, sheetClassName = "sheet glass", handle = true, children }: SheetProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  // Read inside listeners, so they never call a stale onClose or see a
  // stale `open` without being re-attached on every render.
  const latest = useRef({ open, onClose });
  latest.current = { open, onClose };

  // Register once with the legacy sheet system and the back button.
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    registerSheet(id);
    watchLayer(overlay);
    // Hidden by something other than this component: report it.
    const observer = new MutationObserver(() => {
      if (overlay.hidden && latest.current.open) latest.current.onClose();
    });
    observer.observe(overlay, { attributes: true, attributeFilter: ["hidden"] });
    // Same backdrop-drag guard as the static sheets (app.js); added by hand
    // because React's touchmove listeners are passive and cannot cancel.
    const blockBackdropDrag = (event: TouchEvent) => {
      if (event.target === overlay) event.preventDefault();
    };
    overlay.addEventListener("touchmove", blockBackdropDrag, { passive: false });
    return () => {
      observer.disconnect();
      overlay.removeEventListener("touchmove", blockBackdropDrag);
      if (!overlay.hidden) closeSheet(id);
      unregisterSheet(id);
    };
  }, [id]);

  // Follow the `open` prop.
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    if (open && overlay.hidden) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      openSheet(id);
      sheetRef.current?.focus({ preventScroll: true });
    } else if (!open && !overlay.hidden) {
      closeSheet(id);
    }
    if (!open && returnFocus.current) {
      if (returnFocus.current.isConnected) returnFocus.current.focus({ preventScroll: true });
      returnFocus.current = null;
    }
  }, [open, id]);

  // Escape closes the top sheet; Tab stays inside it.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const overlay = overlayRef.current;
      const sheet = sheetRef.current;
      if (!overlay || !sheet || !isTopSheet(overlay)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        latest.current.onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        sheet.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === sheet)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // Portalled to <body>: openSheet() moves an opening sheet to the end of
  // <body> to stack it above the others. Inside the island's own container
  // that move would take the node away from the parent React expects it in.
  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: the backdrop is a pointer target only; Escape is the keyboard path
    // biome-ignore lint/a11y/noStaticElementInteractions: same backdrop; the dialog itself is the sheet inside it
    <div
      ref={overlayRef}
      id={id}
      className="sheet-overlay"
      // Initially hidden, then owned by openSheet()/closeSheet(): React never
      // re-applies a constant prop, so it cannot fight them.
      hidden
      onClick={(event) => {
        if (isBackdropTap(event)) onClose();
      }}
    >
      <div
        ref={sheetRef}
        className={sheetClassName}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title === undefined ? undefined : titleId}
        aria-label={title === undefined ? label : undefined}
        tabIndex={-1}
      >
        {handle ? <div className="sheet-handle" /> : null}
        {/* The header too, so a SheetClose placed in it works. */}
        <SheetContext.Provider value={{ id, close: onClose }}>
          {header}
          {title === undefined ? null : <h2 id={titleId}>{title}</h2>}
          {children}
        </SheetContext.Provider>
      </div>
    </div>,
    document.body,
  );
}

/** A button that closes the sheet it is in. Carries data-close, which is
 *  what the system back button presses to close a sheet the proper way. */
export function SheetClose({
  children,
  className = "btn btn-ghost-sm",
  label,
}: {
  children: ReactNode;
  className?: string;
  /** The accessible name of an icon-only close button. */
  label?: string;
}) {
  const sheet = useContext(SheetContext);
  return (
    <button type="button" className={className} data-close={sheet?.id} aria-label={label} onClick={() => sheet?.close()}>
      {children}
    </button>
  );
}
