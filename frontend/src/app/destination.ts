// Where the app was asked to open (Phase 2.3, src/router/routes.ts):
// `#/progress` from a reload, `?view=…` from a notification.
import { closeAllSheets } from "../components/sheets";
import { refreshWater, setWaterSheet } from "../dashboard/water";
import { state } from "../data/appState";
import { openScan, openScanWithPhoto } from "../log/scan";
import { takeSharedPhoto } from "../log/sharedPhoto";
import { type DeepLinkSheet, type Destination, destinationFromParam, takeBootDestination } from "../router/routes";
import { switchView } from "../shell/views";
import { openWeeklyRecap } from "./lazy";

// Read as this module loads, before the sign-in screen or backButton.ts can
// write to the address.
let wanted = takeBootDestination();

/** Once: for the first to sign in on this page. */
export function takeDestination(): Destination | null {
  const mine = wanted;
  wanted = null;
  return mine;
}

const OPEN: Record<DeepLinkSheet, () => void> = {
  weekly_recap: openWeeklyRecap,
  scan: openScan,
  shared_photo: () => void openScanWithPhoto(takeSharedPhoto()),
  water: () => setWaterSheet(true),
};

export function goTo(destination: Destination): void {
  if (destination.kind === "view") switchView(destination.view);
  else OPEN[destination.sheet]();
}

/** Boot. A notification tapped with the app open does not reload it: sw.js
 *  brings it to the front and says where to go; or, for the glass of water on
 *  the reminder, that there is one more. */
export function followNotifications(): void {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (!state.targets) return; // nobody is signed in
    if (event.data?.type === "ironlog:water-added") void refreshWater();
    if (event.data?.type !== "ironlog:notification-navigate") return;
    const destination = destinationFromParam(event.data.view);
    if (!destination) return;
    if (destination.kind === "view") closeAllSheets(); // not under one
    goTo(destination);
  });
}
