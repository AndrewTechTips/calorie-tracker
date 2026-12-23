// Mounts the manual-entry form (ManualForm.tsx) into its static sheet, once:
// ahead of time, after the home screen is drawn (src/app/load.ts), so that it
// never slides up empty for a frame, or on the first open.
import { styled } from "../app/screenStyles";

let mounted = false;

export function mountManualForm(): void {
  if (mounted) return;
  const host = document.getElementById("manual-root");
  if (!host) return;
  mounted = true;
  styled(import("./mountLog"))
    .then((m) => m.mountManual(host))
    .catch((err) => {
      mounted = false;
      console.error("The manual-entry form failed to load", err);
    });
}
