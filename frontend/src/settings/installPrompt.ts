// PWA install offer (Settings → App → Install app). Chrome/Edge/Android hand
// us a deferred prompt to replay from our own button; Safari/iOS has no API,
// so there the button explains "Add to Home Screen". Nothing is offered once
// the app already runs installed. The listeners must exist from boot (the
// browser fires beforeinstallprompt once, early), so src/main.ts calls
// initInstallPrompt() at startup; this module is tiny and stays in the first download.

interface DeferredPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<unknown>;
}

let deferred: DeferredPrompt | null = null;
let available = false;
const listeners = new Set<() => void>();

export const isIOS = (): boolean => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = (): boolean =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

function update(): void {
  const next = isStandalone() ? false : Boolean(deferred) || isIOS();
  if (next === available) return;
  available = next;
  for (const listener of listeners) listener();
}

export function initInstallPrompt(onInstalled: () => void): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault(); // no mini-infobar: our own button drives the prompt
    deferred = event as DeferredPrompt;
    update();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    update();
    onInstalled();
  });
  update();
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const canOfferInstall = (): boolean => available;

/** "prompted" after the native prompt, "ios" when the user must add it by hand. */
export async function promptInstall(): Promise<"prompted" | "ios" | "none"> {
  if (deferred) {
    const event = deferred;
    deferred = null; // one-shot: the browser invalidates it either way
    await event.prompt();
    await event.userChoice;
    update();
    return "prompted";
  }
  return isIOS() ? "ios" : "none";
}
