// Entry point src/app/lazy.ts loads with a dynamic import(): Settings, the account
// sheets, the legal texts and React itself are downloaded the first time one
// of them is opened, never on the first load.
import type { ComponentType } from "react";
import { mountIsland } from "../react/island";
import { AccountSheets } from "./AccountSheets";
import { openSettings as openSettingsSheet } from "./settingsSession";
import { SettingsSheet } from "./SettingsSheet";

export { openDeleteAccount, openLegal, openResetProgress } from "./sheetStore";

function mountOnce(id: string, Component: ComponentType<object>): void {
  if (document.getElementById(id)) return;
  const host = document.createElement("div");
  host.id = id;
  document.body.append(host);
  mountIsland(host, Component, {});
}

/** Mounts the legal / reset / delete sheets once; they stay mounted (and
 *  hidden) from then on, so each later open is instant. */
export function ensureAccountSheets(): void {
  mountOnce("account-sheets-root", AccountSheets);
}

/** Opens Settings, mounting it (and the account sheets its rows open) on
 *  first use. */
export function openSettings(section?: string): void {
  ensureAccountSheets();
  mountOnce("settings-sheet-root", SettingsSheet);
  openSettingsSheet(section);
}
