// The styles of every screen but the home one (css/screens.css, UPGRADE_PLAN.md
// 6.6). index.html waits for css/style.css alone, so the home screen is drawn
// without downloading them; `styled()` is what any other screen is loaded
// through, so that it is never drawn without them.
import href from "../../css/screens.css?url";

let loading: Promise<void> | null = null;

function screenStyles(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => {
      link.remove();
      loading = null; // whoever asks next tries again
      reject(new Error("The app's styles could not be downloaded"));
    };
    // Straight after the home screen's, whatever else has been added since:
    // of two rules that weigh the same, the later one wins.
    const home = document.querySelector('link[rel="stylesheet"]');
    if (home) home.after(link);
    else document.head.append(link);
  });
  return loading;
}

/** `screen` (the import() of a screen's code), once it can also be drawn. */
export function styled<T>(screen: Promise<T>): Promise<T> {
  return Promise.all([screen, screenStyles()]).then(([mod]) => mod);
}
