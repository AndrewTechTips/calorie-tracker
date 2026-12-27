// Which exercise's description is open.
import { useSyncExternalStore } from "react";

let shown: { name: string | null; open: boolean } = { name: null, open: false };
const listeners = new Set<() => void>();
function set(next: typeof shown) {
  shown = next;
  for (const fn of listeners) fn();
}

export const openInfo = (name: string): void => set({ name, open: true });
/** The name stays, or the sheet would empty while it goes down. */
export const closeInfo = (): void => set({ ...shown, open: false });
export const useInfo = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => shown,
  );
