// Mounts the scan sheet's contents (ScanSheet.tsx) into its static overlay,
// once: ahead of time (src/app/load.ts), or on the first open. A result that
// arrives before the island renders is already in the stores.
import { styled } from "../app/screenStyles";

let mounted = false;

export function mountScanSheet(): void {
  if (mounted) return;
  const host = document.getElementById("scan-root");
  if (!host) return;
  mounted = true;
  styled(import("./mountLog"))
    .then((m) => m.mountScan(host))
    .catch((err) => {
      mounted = false;
      console.error("The scan sheet failed to load", err);
    });
}
