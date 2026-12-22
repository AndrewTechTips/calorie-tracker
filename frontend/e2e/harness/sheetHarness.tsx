// A React island with a Sheet, wired to the real legacy back-button and
// sheet modules exactly as js/app.js wires them (e2e/sheet.spec.ts).
import { useState } from "react";
import { initBackButton } from "../../src/shell/backButton";
import { closeSheet } from "../../src/components/sheets";
import { Sheet, SheetClose } from "../../src/components/Sheet";
import { mountIsland } from "../../src/react/island";

function Island() {
  const [open, setOpen] = useState(false);
  const [closes, setCloses] = useState(0);
  return (
    <>
      <button type="button" id="open-sheet" className="btn btn-primary" onClick={() => setOpen(true)}>
        Open
      </button>
      <output id="close-count">{closes}</output>
      <Sheet
        id="island-sheet"
        open={open}
        title="Island sheet"
        onClose={() => {
          setOpen(false);
          setCloses((n) => n + 1);
        }}
      >
        <p>Content</p>
        <SheetClose>Done</SheetClose>
      </Sheet>
    </>
  );
}

initBackButton({ closeSheet });
mountIsland(document.getElementById("island") as HTMLElement, Island, {});
document.body.dataset.ready = "ok";
