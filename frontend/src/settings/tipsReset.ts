// "Show tips again" (Settings → App). The signed-in user's id lives in
// app.js, which registers the reset here at boot; Settings' lazy React chunk
// calls it without importing app.js itself (doing that folds the shared
// ui/db modules into main.js's own budget).
let resetter: (() => boolean) | null = null;

export function registerTipsReset(fn: () => boolean): void {
  resetter = fn;
}

/** False when nobody is signed in, so there is nothing to reset. */
export function resetTabTips(): boolean {
  return resetter?.() ?? false;
}
