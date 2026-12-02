// Entry point js/app.js and js/settings.js load with a dynamic import(): the
// account sheets, the legal texts and React itself are downloaded the first
// time one of these sheets is opened, never on the first load.
import type { ComponentType } from "react";
import { mountIsland } from "../react/island";
import { AccountSheets } from "./AccountSheets";
import { AiLimits } from "./AiLimits";
import { AppSettings } from "./AppSettings";
import { DataSettings } from "./DataSettings";
import { Preferences } from "./Preferences";
import { TargetsSettings } from "./TargetsSettings";

export { refreshAiUsage } from "./aiUsageStore";
export { noteSettingsOpened } from "./settingsSession";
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

function mountOnce(container: Element | null, Component: ComponentType): void {
  if (!(container instanceof HTMLElement) || container.dataset.mounted) return;
  container.dataset.mounted = "1";
  mountIsland(container, Component, {});
}

/** Renders Settings' React sections into their accordion panels (once). */
export function mountSettingsSections(): void {
  mountOnce(document.getElementById("preferences-root"), Preferences);
  mountOnce(document.getElementById("app-settings-root"), AppSettings);
  mountOnce(document.getElementById("ai-limits-root"), AiLimits);
  mountOnce(document.getElementById("data-settings-root"), DataSettings);
  mountOnce(document.getElementById("targets-settings-root"), TargetsSettings);
}
