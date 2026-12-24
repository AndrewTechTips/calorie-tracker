// The names under the tab icons (UPGRADE_PLAN.md 6.9). All of them whole, or
// none: a name wider than its column was cut to dots on small phones in
// August, which looked broken and was taken out after a day. So they are
// measured, not assumed: the phone's own text size, a font that has not loaded
// and another language all change how wide a word is.

/** Air a name keeps at each side of its column, in px. */
const SIDE = 1.5;
/** The room under the icon, in px. */
const LINE = 17;

export type Size = { width: number; height: number };

/** Whether every name fits its own column, whole and on one line. */
export const namesFit = (names: Size[], columns: number[]): boolean =>
  names.length > 0 && names.every((name, i) => name.width > 0 && name.width + 2 * SIDE <= (columns[i] ?? 0) && name.height <= LINE);

/** Shows or hides the names of the bar on screen. Hidden, they still keep
 *  their size, so they are measured again and can come back. */
export function fitNames(nav: HTMLElement): void {
  const buttons = [...nav.querySelectorAll<HTMLElement>(".nav-btn")];
  const names = buttons.map((b) => (b.querySelector("span") as HTMLElement).getBoundingClientRect());
  if (!names[0]?.width) return; // not on screen
  nav.classList.toggle("has-names", namesFit(names, buttons.map((b) => b.offsetWidth)));
}
