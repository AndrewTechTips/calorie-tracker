// A tab's loading skeleton (was js/ui.js; UPGRADE_PLAN.md Phase 3.9c).

const FADE_MS = 220;
const fades = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** Real data arrived: a short fade, then out of layout and the accessibility
 *  tree. A hard cut right after a tab slid in read as the page popping. */
export function fadeOutSkeleton(id: string): void {
  const node = document.getElementById(id);
  if (!node || node.hidden || node.classList.contains("skeleton-hiding")) return;
  node.classList.add("skeleton-hiding");
  fades.set(
    node,
    setTimeout(() => {
      fades.delete(node);
      node.hidden = true;
      node.classList.remove("skeleton-hiding");
    }, FADE_MS),
  );
}

/** The account whose data this tab showed signed out: cover it again until the
 *  next one's first paint, cancelling a fade still under way. */
export function showSkeleton(id: string): void {
  const node = document.getElementById(id);
  if (!node) return;
  clearTimeout(fades.get(node));
  fades.delete(node);
  node.classList.remove("skeleton-hiding");
  node.hidden = false;
}
