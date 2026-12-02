// Parity harness (UPGRADE_PLAN.md Phase 2.2), loaded by e2e/parity.spec.ts.
//
// For each React primitive it takes the REAL legacy element out of the built
// index.html, rebuilds that element's ancestor chain (tag, id, classes) so
// the same descendant selectors in style.css apply, and mounts the React
// primitive inside an identical chain beside it. The spec then compares the
// two subtrees' computed styles. Nothing here is a hand copy of the legacy
// markup, so a change to index.html or style.css is compared as shipped.
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Button, Chip, MacroBar, Ring, SegmentedControl } from "../../src/components/primitives";
import { Sheet, SheetClose } from "../../src/components/Sheet";

interface Pair {
  name: string;
  legacy: string; // selector in the built index.html
  react: (legacy: Element) => ReactNode;
  /** Prepare the legacy clone (e.g. un-hide it). */
  prepare?: (legacy: HTMLElement) => void;
}

function plainChip(chip: HTMLElement) {
  chip.classList.remove("discover-chip-goal");
  chip.removeAttribute("data-tag");
}

const text = (el: ParentNode, selector: string) => el.querySelector(selector)?.textContent?.trim() ?? "";

const PAIRS: Pair[] = [
  { name: "button-primary", legacy: "#login-submit", react: (l) => <Button block>{l.textContent}</Button> },
  { name: "button-water", legacy: "#water-add-btn", react: (l) => <Button variant="water">{l.textContent}</Button> },
  {
    name: "button-ghost",
    legacy: "#target-review-dismiss-btn",
    react: (l) => <Button variant="ghost">{l.textContent}</Button>,
  },
  // The only chips in the markup are Discover's goal chips, which add a
  // per-goal tint to the base .discover-chip when active. The primitive is
  // the base chip, so the goal class and tag are removed from the reference.
  {
    name: "chip",
    legacy: "#discover-plans-goal-filters .discover-chip",
    prepare: plainChip,
    react: (l) => <Chip selected={false}>{l.textContent}</Chip>,
  },
  {
    name: "chip-active",
    legacy: "#discover-plans-goal-filters .discover-chip",
    prepare: (l) => {
      plainChip(l);
      l.classList.add("active");
    },
    react: (l) => <Chip selected>{l.textContent}</Chip>,
  },
  {
    name: "segmented",
    legacy: "#export-lang-tabs",
    prepare: (l) => l.querySelector(".pill-tab")?.classList.add("active"),
    react: (l) => (
      <SegmentedControl
        label="Language"
        value="en"
        onChange={() => {}}
        options={[...l.querySelectorAll<HTMLElement>(".pill-tab")].map((b) => ({
          value: b.dataset.type ?? "",
          label: b.textContent ?? "",
        }))}
      />
    ),
  },
  {
    name: "ring",
    legacy: "#ring-wrap",
    react: (l) => (
      <Ring value={0} target={2000} label="ring">
        <span className="ring-value mono">{text(l, ".ring-value")}</span>
        <span className="ring-label">{text(l, ".ring-label")}</span>
        <span className="ring-sub mono">{text(l, ".ring-sub")}</span>
      </Ring>
    ),
  },
  {
    name: "macro-bar",
    legacy: '.macro-row[data-macro="protein"]',
    react: (l) => <MacroBar macro="protein" label={text(l, ".macro-name")} current={0} target={0} />,
  },
];

function chainFor(node: Element): Element[] {
  const chain: Element[] = [];
  for (let p = node.parentElement; p && p.tagName !== "BODY"; p = p.parentElement) chain.unshift(p);
  return chain;
}

/** Empty copies of the ancestors (tag, id, class), innermost returned.
 *  Ids are copied as-is, duplicates included: style.css has rules that
 *  hang off an ancestor's id, and both sides must get them. */
function buildChain(chain: Element[], host: HTMLElement): HTMLElement {
  let parent = host;
  for (const ancestor of chain) {
    const copy = document.createElement(ancestor.tagName.toLowerCase());
    if (ancestor.id) copy.id = ancestor.id;
    copy.className = ancestor.className;
    parent.append(copy);
    parent = copy;
  }
  return parent;
}

async function main() {
  const html = await (await fetch("../../index.html")).text();
  const source = new DOMParser().parseFromString(html, "text/html");
  const host = document.getElementById("harness") as HTMLElement;
  const missing: string[] = [];
  const mounts: [string, HTMLElement][] = [];

  for (const pair of PAIRS) {
    const original = source.querySelector(pair.legacy);
    if (!original) {
      missing.push(pair.name);
      continue;
    }
    const chain = chainFor(original);
    const legacySlot = buildChain(chain, host);
    const legacy = document.importNode(original, true) as HTMLElement;
    legacy.dataset.parity = `${pair.name}:legacy`;
    pair.prepare?.(legacy);
    legacySlot.append(legacy);

    // The innermost copied ancestor is the React root itself, so the
    // primitive's parent is the same kind of box as the legacy element's.
    const reactSlot = buildChain(chain, host);
    createRoot(reactSlot).render(<StrictMode>{pair.react(original)}</StrictMode>);
    mounts.push([pair.name, reactSlot]);
  }

  // The sheet: the legacy manual sheet, opened, against a React sheet.
  const legacySheet = document.importNode(source.querySelector("#manual-sheet") as Element, true) as HTMLElement;
  legacySheet.hidden = false;
  // Only the sheet's own chrome is compared: its handle, its title and a
  // close button like the one the React sheet renders. The manual form
  // inside it is that screen's content, not the primitive.
  const legacyPanel = legacySheet.querySelector(".sheet") as HTMLElement;
  for (const child of [...legacyPanel.children]) {
    if (!child.matches(".sheet-handle, h2")) child.remove();
  }
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "btn btn-ghost-sm";
  closeButton.textContent = "Close";
  legacyPanel.append(closeButton);
  legacySheet.dataset.parity = "sheet:legacy";
  document.body.append(legacySheet);
  const sheetMount = document.createElement("div");
  document.body.append(sheetMount);
  createRoot(sheetMount).render(
    <Sheet id="parity-react-sheet" open title={text(source, "#manual-sheet-title")} onClose={() => {}}>
      <SheetClose>Close</SheetClose>
    </Sheet>,
  );

  // Wait for React to commit, then tag and announce.
  await new Promise((resolve) => setTimeout(resolve, 50));
  for (const [name, mount] of mounts) {
    const first = mount.firstElementChild as HTMLElement | null;
    if (first) first.dataset.parity = `${name}:react`;
  }
  const reactSheet = document.getElementById("parity-react-sheet");
  if (reactSheet) reactSheet.dataset.parity = "sheet:react";
  document.body.dataset.ready = missing.length ? `missing:${missing.join(",")}` : "ok";
}

main();
