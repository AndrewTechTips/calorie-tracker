// The bottom bar's shape and the pill that marks the open tab, measured from
// what is on screen (was in js/app.js).
// Rounded: the outline is also stroked, and a stroke against a sub-pixel
// edge shows as a coloured seam.
const r = (n: number) => Math.round(n * 100) / 100;

/** The bar's outline, with the notch the + button sits in: two cubics that
 *  start and end level, so the edge never has a corner. In CSS pixels of the
 *  bar's own box. */
export function notchPath(w: number, h: number, fabWidth: number): string {
  const cap = h / 2;
  const cx = w / 2;
  const half = (fabWidth / 2 || 30) + 14; // some air around the button
  const depth = Math.min(h * 0.42, 26);
  const ease = half * 0.42; // how gradual the shoulders are
  const arc = `A ${r(cap)} ${r(cap)} 0 0 1`;
  return [
    `M ${r(cap)} 0`,
    `L ${r(cx - half)} 0`,
    `C ${r(cx - half + ease)} 0, ${r(cx - ease)} ${r(depth)}, ${r(cx)} ${r(depth)}`,
    `C ${r(cx + ease)} ${r(depth)}, ${r(cx + half - ease)} 0, ${r(cx + half)} 0`,
    `L ${r(w - cap)} 0`,
    `${arc} ${r(w)} ${r(cap)}`,
    `L ${r(w)} ${r(h - cap)}`,
    `${arc} ${r(w - cap)} ${r(h)}`,
    `L ${r(cap)} ${r(h)}`,
    `${arc} 0 ${r(h - cap)}`,
    `L 0 ${r(cap)}`,
    `${arc} ${r(cap)} 0`,
    "Z",
  ].join(" ");
}

const bar = () => document.querySelector<HTMLElement>(".bottom-nav");
export const tabButton = (view: string | undefined) => document.querySelector<HTMLElement>(`.nav-btn[data-view="${view}"]`);
export const pill = () => document.getElementById("nav-indicator");

/** Where the pill goes to be under that button: its middle, the button being
 *  wider than the pill. */
export function pillOffset(button: HTMLElement): number {
  const nav = bar()?.getBoundingClientRect();
  const box = button.getBoundingClientRect();
  return box.left - (nav?.left ?? 0) + (box.width - (pill()?.offsetWidth ?? 0)) / 2;
}

export function drawBar(): void {
  const nav = bar();
  const fab = document.getElementById("fab-add");
  if (!nav || !fab) return;
  const { width, height } = nav.getBoundingClientRect();
  if (!width || !height) return; // not on screen
  // Not its bounding box: that shrinks while the button is pressed.
  const d = notchPath(width, height, fab.offsetWidth);
  nav.style.setProperty("--nav-shape", `path("${d}")`);
  // The edge is the same curve, stroked: a border would be clipped away
  // exactly along the notch.
  nav.querySelector(".nav-edge")?.setAttribute("viewBox", `0 0 ${r(width)} ${r(height)}`);
  document.getElementById("nav-edge-path")?.setAttribute("d", d);
}

/** The Pantry has no button: it stays where it was, or, when the app was opened
 *  there, on Home, which the Pantry's own way back leads to. */
export function placePill(view: string): void {
  const mark = pill();
  const button = tabButton(view) ?? (mark?.style.transform ? null : tabButton("dashboard"));
  if (!button || !mark || !button.offsetWidth) return;
  mark.style.transform = `translateX(${pillOffset(button)}px)`;
}
