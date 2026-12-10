// Loads the small sheets' views (SmallSheets.tsx), once: at idle after boot,
// or when one is first opened. Their state is in stores that need no React,
// so one opened before the view is there simply shows when it is.
let loaded = false;

export function loadSmallSheets(): void {
  if (loaded) return;
  const host = document.getElementById("small-sheets-root");
  if (!host) return;
  loaded = true;
  import("./mountLog")
    .then((m) => m.mountSmallSheets(host))
    .catch((err) => {
      loaded = false;
      console.error("The sheets failed to load", err);
    });
}

const whenIdle = (fn: () => void) =>
  typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(fn) : window.setTimeout(fn, 2000);
if (typeof window !== "undefined") whenIdle(loadSmallSheets);
