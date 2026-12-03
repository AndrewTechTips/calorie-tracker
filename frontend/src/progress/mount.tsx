// Mounts the Weight detail sheet's React halves (UPGRADE_PLAN.md Phase 3.4a).
// One island, rendered into the weight block's own `.pd-block` (the blocks
// are siblings, and `.pd-block + .pd-block` draws the rule between them, so
// they cannot be wrapped), with the measurements block portalled into its
// own `.pd-block` and the measurement sheet into <body> (Sheet does that).
import { createPortal } from "react-dom";
import { mountIsland } from "../react/island";
import { MeasurementSheet, MeasurementsSection, WeightSection } from "./BodySections";

function BodyIsland({ measurementsHost }: { measurementsHost: Element }) {
  return (
    <>
      <WeightSection />
      {createPortal(<MeasurementsSection />, measurementsHost)}
      <MeasurementSheet />
    </>
  );
}

let unmount: (() => void) | null = null;

export function mountBody(): void {
  if (unmount) return;
  const weightHost = document.getElementById("progress-weight-root");
  const measurementsHost = document.getElementById("progress-measurements-root");
  if (!weightHost || !measurementsHost) return;
  unmount = mountIsland(weightHost, BodyIsland, { measurementsHost });
}
