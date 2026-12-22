// One guard for every <input type="number"> in the app (was js/ui.js;
// UPGRADE_PLAN.md Phase 3.9c). A mistyped extra digit ("100000" g) used to
// reach the macro maths and the request, and stretch a cell sized for four
// digits. Delegated once on the document, in the capture phase: blur does not
// bubble, and capture settles the value before any listener closer to the
// field (the ingredient editor's maths) reads it for the same event. Fields
// rendered later are covered without any wiring of their own.

const BLOCKED_KEYS = new Set(["e", "E", "+", "-"]);
// The prototype's setter, so a React field sees the corrected value: a plain
// `input.value =` is swallowed by React's value tracker, and the field would
// show one number while its form saved another.
const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

function isNumberInput(target: EventTarget | null): target is HTMLInputElement {
  return target instanceof HTMLInputElement && target.type === "number";
}

function write(input: HTMLInputElement, value: number): void {
  if (setValue) setValue.call(input, String(value));
  else input.value = String(value);
}

/** While typing: only the ceiling the field declares, never the floor (a lone
 *  "0" on its way to "05" must not snap up to min). No max, no clamp: some
 *  fields have deliberately wide ranges. */
export function clampToMax(input: HTMLInputElement): void {
  if (input.value === "" || input.max === "") return;
  const max = Number(input.max);
  const value = Number(input.value);
  if (!Number.isNaN(value) && value > max) write(input, max);
}

/** On leaving the field: ceiling and floor both (covers paste and autofill),
 *  announced with a real "input" event so a React form keeps the result. */
export function clampToRange(input: HTMLInputElement): void {
  if (input.value === "") return;
  let value = Number(input.value);
  if (Number.isNaN(value)) return;
  if (input.max !== "") value = Math.min(value, Number(input.max));
  if (input.min !== "") value = Math.max(value, Number(input.min));
  if (String(value) === input.value) return;
  write(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function initNumericInputGuards(): void {
  // The only characters a number field still accepts that this app never
  // uses: scientific notation and an explicit sign.
  document.addEventListener(
    "keydown",
    (e) => {
      if (isNumberInput(e.target) && BLOCKED_KEYS.has(e.key)) e.preventDefault();
    },
    true,
  );
  document.addEventListener(
    "input",
    (e) => {
      if (isNumberInput(e.target)) clampToMax(e.target);
    },
    true,
  );
  document.addEventListener(
    "blur",
    (e) => {
      if (isNumberInput(e.target)) clampToRange(e.target);
    },
    true,
  );
}
