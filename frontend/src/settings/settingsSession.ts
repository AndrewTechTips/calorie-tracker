// Counts Settings opens, so React sections can reset what the legacy sheet
// reset on every open (the export language follows the app's again).
import { useSyncExternalStore } from "react";

let opens = 0;
const listeners = new Set<() => void>();

export function noteSettingsOpened(): void {
  opens += 1;
  for (const listener of listeners) listener();
}

const read = () => opens;

export function useSettingsOpens(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    read,
  );
}
