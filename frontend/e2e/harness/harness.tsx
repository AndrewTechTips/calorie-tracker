// Parity harness (UPGRADE_PLAN.md Phase 2.2), loaded by e2e/parity.spec.ts.
//
// Takes the static sheet out of the built index.html and puts the React one
// beside it; the spec compares their computed styles. Every other primitive
// had a pair here until the last static element like it became React.
import { createRoot } from "react-dom/client";
import { Sheet, SheetClose } from "../../src/components/Sheet";

async function main() {
  const html = await (await fetch("../../index.html")).text();
  const source = new DOMParser().parseFromString(html, "text/html");
  // The sheet: a legacy static sheet, opened, against a React sheet. The
  // scan sheet since Phase 3.8g; only the frame of one is static now.
  const legacySheet = document.importNode(source.querySelector("#scan-sheet") as Element, true) as HTMLElement;
  legacySheet.hidden = false;
  // Only the sheet's own chrome is compared: its handle, its title and a
  // close button like the one the React sheet renders. The rest is that
  // screen's content, not the primitive.
  const legacyPanel = legacySheet.querySelector(".sheet") as HTMLElement;
  for (const child of [...legacyPanel.children]) {
    if (!child.matches(".sheet-handle, h2")) child.remove();
  }
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "btn btn-ghost-sm";
  closeButton.textContent = "Close";
  legacyPanel.append(closeButton);
  legacySheet.dataset.parity = "sheet:legacy";
  document.body.append(legacySheet);
  // openSheet() locks the app behind it.
  const app = document.createElement("div");
  app.id = "app";
  document.body.append(app);
  const sheetMount = document.createElement("div");
  document.body.append(sheetMount);
  createRoot(sheetMount).render(
    <Sheet id="parity-react-sheet" open label="Scan" onClose={() => {}}>
      <SheetClose>Close</SheetClose>
    </Sheet>,
  );

  // Wait for React to commit, then tag and announce.
  for (let i = 0; i < 100 && !document.getElementById("parity-react-sheet"); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  await new Promise((resolve) => setTimeout(resolve, 50));
  const reactSheet = document.getElementById("parity-react-sheet");
  if (reactSheet) reactSheet.dataset.parity = "sheet:react";
  document.body.dataset.ready = "ok";
}

main();
