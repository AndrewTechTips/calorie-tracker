// Mounts the scan sheet's contents (ScanSheet.tsx) into its static overlay,
// once: at idle after boot, or on the first open, whichever comes first. A
// result that arrives before the island renders is already in the stores.
let mounted = false;

export function mountScanSheet(): void {
  if (mounted) return;
  const host = document.getElementById("scan-root");
  if (!host) return;
  mounted = true;
  import("./mountLog")
    .then((m) => m.mountScan(host))
    .catch((err) => {
      mounted = false;
      console.error("The scan sheet failed to load", err);
    });
}

const whenIdle = (fn: () => void) =>
  typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(fn) : window.setTimeout(fn, 2000);
if (typeof window !== "undefined") whenIdle(mountScanSheet);
