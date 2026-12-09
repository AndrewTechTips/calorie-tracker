// Mounts the scan review form (ScanReview.tsx) into its stage, once: at idle
// after boot, or on the first result, whichever comes first. A result that
// arrives before the island renders is already in the store.
let mounted = false;

export function mountScanReview(): void {
  if (mounted) return;
  const host = document.getElementById("scan-review-root");
  if (!host) return;
  mounted = true;
  import("./mountLog")
    .then((m) => m.mountReview(host))
    .catch((err) => {
      mounted = false;
      console.error("The scan review failed to load", err);
    });
}

const whenIdle = (fn: () => void) =>
  typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(fn) : window.setTimeout(fn, 2000);
if (typeof window !== "undefined") whenIdle(mountScanReview);
