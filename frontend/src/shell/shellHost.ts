// What the header's buttons and the + menu do. src/main.ts, which can do it
// all, says so through initShell; the view is loaded separately (mountShell).
export interface ShellHost {
  /** Ollie; or his wardrobe, open. */
  openCoach(at?: "wardrobe"): void;
  openFasting(): void;
  /** With one of its sections open, when it is that one they are after. */
  openSettings(section?: SettingsSection): void;
  /** The + menu's choices. */
  add(choice: AddChoice): void;
}
/** The Settings sheet's sections that something outside it opens (SettingsSheet.tsx). */
export type SettingsSection = "targets" | "preferences" | "app" | "ai-limits" | "data" | "danger";
export type AddChoice = "scan" | "suggest" | "saved" | "manual";
export let shellHost: ShellHost;

/** Whether the + menu is open. */
let addOpen = false;
const listeners = new Set<() => void>();
export const getAddOpen = () => addOpen;
export function subscribeAdd(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function setAddOpen(open: boolean): void {
  if (open === addOpen) return;
  addOpen = open;
  for (const fn of listeners) fn();
}

const RETRY_MS = [500, 2000, 5000];
/** Whether the header and the bar are there. */
export async function initShell(h: ShellHost): Promise<boolean> {
  shellHost = h;
  // The way around the app: worth asking for again on a bad connection.
  for (const wait of RETRY_MS) {
    try {
      (await import("./mountShell")).mountShell();
      return true;
    } catch (err) {
      console.error("The header and the bottom bar failed to load", err);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return false;
}
