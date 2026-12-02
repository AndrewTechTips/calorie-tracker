// Entry point js/app.js and js/settings.js load with a dynamic import(): the
// account sheets, the legal texts and React itself are downloaded the first
// time one of these sheets is opened, never on the first load.
import { mountIsland } from "../react/island";
import { AccountSheets } from "./AccountSheets";

export { openDeleteAccount, openLegal, openResetProgress } from "./sheetStore";

let mounted = false;

/** Mounts the sheets once; they stay mounted (and hidden) from then on, so
 *  each later open is instant. Call before any open*(). */
export function ensureAccountSheets(): void {
  if (mounted) return;
  mounted = true;
  const host = document.createElement("div");
  host.id = "account-sheets-root";
  document.body.append(host);
  mountIsland(host, AccountSheets, {});
}
