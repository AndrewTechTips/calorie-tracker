// The service worker (public/sw.js): the app opens offline, and a new version
// is picked up (was in js/app.js).

const CHECK_MS = 60 * 60 * 1000;

/** Boot; after the page has loaded, so it does not slow that down. */
export function initServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;
  const start = () => {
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

    // A new version has taken over (sw.js does not wait to), but the code
    // running here is still the old one: without this, an installed app stays
    // on it until it is reinstalled. Once, or it could loop.
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  };
  // The app itself may have come after the page had finished (src/start.ts).
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
