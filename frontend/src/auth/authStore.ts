// What the sign-in screen shows; session.ts drives it.
import { useSyncExternalStore } from "react";

export interface AuthView {
  /** The sign-in forms, or the one a password-reset link opens. */
  form: "forms" | "recovery";
  /** The link that opened the app was refused. */
  linkFailed: boolean;
  /** Bumped when the screen is left: the forms start over, so no password
   *  stays in a page someone is signed in on. */
  visit: number;
}

let view: AuthView = { form: "forms", linkFailed: false, visit: 0 };
const listeners = new Set<() => void>();

export const getAuthView = (): AuthView => view;

export function setAuthView(patch: Partial<AuthView>): void {
  view = { ...view, ...patch };
  for (const fn of listeners) fn();
}

export const freshForms = (): void => setAuthView({ visit: view.visit + 1, linkFailed: false });

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export const useAuthView = (): AuthView => useSyncExternalStore(subscribe, getAuthView, getAuthView);
