// Cook mode's text maths (UPGRADE_PLAN.md Phase 3.3e; was the top of the cook
// mode section of js/discover.js): scaling the quantities in an ingredient
// line, reading a step's cook time for its timer, and the clock. Pure and
// unit-tested.

const NICE_FRACTIONS: readonly [number, string][] = [
  [0.125, "⅛"],
  [0.25, "¼"],
  [1 / 3, "⅓"],
  [0.5, "½"],
  [2 / 3, "⅔"],
  [0.75, "¾"],
];

/** A scaled quantity, readably: a unicode fraction where one lands close,
 *  whole numbers from 10 up, else at most two decimals. Cooking amounts are
 *  not lab-precise, so this leans towards "looks like a recipe". */
export function formatAmount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  const whole = Math.floor(value + 1e-9);
  const frac = value - whole;
  let fracGlyph = "";
  for (const [f, glyph] of NICE_FRACTIONS) {
    if (Math.abs(frac - f) < 0.06) {
      fracGlyph = glyph;
      break;
    }
  }
  if (fracGlyph) return whole > 0 ? `${whole}${fracGlyph}` : fracGlyph;
  if (value >= 10) return String(Math.round(value));
  const rounded = Math.round(value * 100) / 100;
  return String(rounded).replace(/\.?0+$/, "");
}

/** Every standalone quantity in one ingredient line, times `mult`:
 *  integers, decimals, `a/b` fractions and `a-b` ranges. Unit words stay. */
export function scaleIngredientLine(line: string, mult: number): string {
  if (mult === 1) return line;
  return line.replace(
    /(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)/g,
    (_match, fn?: string, fd?: string, r1?: string, r2?: string, n?: string) => {
      if (fn !== undefined && fd !== undefined) return formatAmount((Number.parseFloat(fn) / Number.parseFloat(fd)) * mult);
      if (r1 !== undefined && r2 !== undefined) return `${formatAmount(Number.parseFloat(r1) * mult)}-${formatAmount(Number.parseFloat(r2) * mult)}`;
      return formatAmount(Number.parseFloat(n ?? "0") * mult);
    },
  );
}

/** The first cook time in a step ("simmer 25 minutes", "3-4 minutes per
 *  side", "1.5-2 hours"), in seconds, taking a range's upper end so nothing
 *  is under-cooked. Null when there is none, or it is implausible for a
 *  kitchen timer (under 30 s or over 4 h). */
export function parseStepDuration(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/i);
  if (!m) return null;
  const value = Number.parseFloat(m[2] || (m[1] as string));
  const unit = (m[3] as string).toLowerCase();
  const secs = unit.startsWith("h") ? value * 3600 : unit.startsWith("s") ? value : value * 60;
  if (secs < 30 || secs > 4 * 3600) return null;
  return Math.round(secs);
}

/** "m:ss", or "h:mm:ss" from an hour up. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

/** The portions the cook can scale to. */
export const COOK_SERVING_OPTIONS = [0.5, 1, 2, 3, 4] as const;
