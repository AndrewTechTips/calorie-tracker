// The lazy half of src/log/manualMount.ts, scanMount.ts, smallSheetsMount.ts
// and photoViewerStore.ts: React is only downloaded once one of them is first needed.
import { mountIsland } from "../react/island";
import { ManualForm } from "./ManualForm";
import { PhotoViewer } from "./PhotoViewer";
import { ScanSheet } from "./ScanSheet";
import { SmallSheets } from "./SmallSheets";

export function mountManual(host: Element): () => void {
  return mountIsland(host, ManualForm, {});
}

export function mountScan(host: Element): () => void {
  return mountIsland(host, ScanSheet, {});
}

export function mountSmallSheets(host: Element): () => void {
  return mountIsland(host, SmallSheets, {});
}

export function mountPhotoViewer(host: Element): () => void {
  return mountIsland(host, PhotoViewer, {});
}
