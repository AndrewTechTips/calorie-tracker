// Mounts the manual-entry form (ManualForm.tsx) into its static sheet, once:
// at idle after boot, or on the first open, whichever comes first.
let mounted = false;

export function mountManualForm(): void {
  if (mounted) return;
  const host = document.getElementById("manual-root");
  if (!host) return;
  mounted = true;
  import("./mountLog")
    .then((m) => m.mountManual(host))
    .catch((err) => {
      mounted = false;
      console.error("The manual-entry form failed to load", err);
    });
}

// Ready before the first tap in the common case, so the sheet never slides
// up empty for a frame; the first open mounts it anyway if idle never came.
const whenIdle = (fn: () => void) =>
  typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(fn) : window.setTimeout(fn, 2000);
if (typeof window !== "undefined") whenIdle(mountManualForm);
