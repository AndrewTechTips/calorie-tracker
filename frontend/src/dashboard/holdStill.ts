// Keeps what was tapped under the finger while the page around it changes
// (UPGRADE_PLAN.md 6.10). The first food of the day replaces an empty journal
// by one card, half as tall: at the end of the page everything above slid down
// by 180 px, and the second of two quick taps opened the coach. Ollie's line
// above it takes one row more or less, too.
import { subscribeView } from "../shell/views";

const page = () => document.getElementById("app") as HTMLElement;
const end = () => document.getElementById("journal-root") as HTMLElement;

/** Makes `change`, with `node` where it was on the screen. */
export function holdStill<T>(node: HTMLElement, change: () => T): T {
  const was = node.getBoundingClientRect().top;
  const room = end().offsetHeight;
  const result = change();
  end().style.minHeight = `${room}px`;
  // Drawn by now, not yet painted.
  requestAnimationFrame(() => {
    const moved = () => node.getBoundingClientRect().top - was;
    page().scrollTop += moved();
    const missing = moved(); // the page has ended
    if (missing <= 0) return;
    end().style.minHeight = `${end().offsetHeight + missing}px`;
    page().scrollTop += missing;
  });
  return result;
}

// The room it made is given back where nobody sees it.
subscribeView(() => {
  end().style.minHeight = "";
});
