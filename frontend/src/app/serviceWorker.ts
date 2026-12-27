// The service worker (public/sw.js): the app opens offline.

const CHECK_MS = 60 * 60 * 1000;

/** On the first visit the page was here before the worker, which keeps only
 *  what passes through it: asked for once more, from the browser's own copy,
 *  so that the app opens offline from the next time on. */
export function keepWhatIsHere(): void {
  const files = performance.getEntriesByType("resource").map((file) => file.name);
  const ours = files.filter((url) => url.startsWith(new URL("assets/", location.href).href));
  for (const url of new Set([new URL(".", location.href).href, ...ours])) fetch(url).catch(() => {});
}

/** Boot; after the page has loaded, so it does not slow that down. */
export function initServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;
  const start = () => {
    if (!navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener("controllerchange", keepWhatIsHere, { once: true });
    navigator.serviceWorker
      .register("sw.js")
      .then((registration: ServiceWorkerRegistration | undefined) => {
        if (!registration) return; // a browser told to block them
        // Browsers look for a new one when a page is opened. An installed app
        // is resumed, not opened, for days on end.
        const check = () => void registration.update().catch(() => {});
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") check();
        });
        setInterval(check, CHECK_MS);
      })
      .catch(() => {}); // the app works without it
  };
  // The app itself may have come after the page had finished (src/start.ts).
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
