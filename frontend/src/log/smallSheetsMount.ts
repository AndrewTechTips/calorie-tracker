// Loads the small sheets' views (SmallSheets.tsx), once: ahead of time
// (src/app/load.ts), or when one is first opened. Their state is in stores
// that need no React, so one opened before the view is there simply shows
// when it is.
import { styled } from "../app/screenStyles";

let loaded = false;

export function loadSmallSheets(): void {
  if (loaded) return;
  const host = document.getElementById("small-sheets-root");
  if (!host) return;
  loaded = true;
  styled(import("./mountLog"))
    .then((m) => m.mountSmallSheets(host))
    .catch((err) => {
      loaded = false;
      console.error("The sheets failed to load", err);
    });
}
