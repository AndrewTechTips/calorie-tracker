// Toasts from React islands (UPGRADE_PLAN.md Phase 2.2).
//
// There is ONE toast on screen at a time, app-wide (#toast in index.html,
// driven by ui.js's showToast). A React island must not create a second
// toast system: two of them would stack on top of each other and race their
// timers. So the React "Toast" primitive is this thin, typed call into the
// existing one; it becomes a component when the app shell moves (Phase 3.8).
import { showToast as legacyShowToast } from "../../js/ui.js";

// ui.js is untyped JavaScript; this is the signature it actually accepts.
const showToast = legacyShowToast as (
  message: string,
  variant: string,
  action: ToastAction | null,
  options: { durationMs?: number },
) => void;

export type ToastVariant = "default" | "success" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  variant?: ToastVariant;
  action?: ToastAction;
  /** How long the toast stays up. Defaults to the app's undo window. */
  durationMs?: number;
}

export function toast(message: string, { variant = "default", action, durationMs }: ToastOptions = {}): void {
  showToast(message, variant, action ?? null, durationMs === undefined ? {} : { durationMs });
}

/** Hook form, for symmetry with the other primitives. */
export function useToast(): typeof toast {
  return toast;
}
