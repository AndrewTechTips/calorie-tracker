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
import { Button, MacroBar, Ring, SegmentedControl } from "../../src/components/primitives";
import { Sheet, SheetClose } from "../../src/components/Sheet";

interface Pair {
  name: string;
  legacy: string; // selector in the built index.html
  react: (legacy: Element) => ReactNode;
  /** Prepare the legacy clone (e.g. un-hide it). */
  prepare?: (legacy: HTMLElement) => void;
}

const text = (el: ParentNode, selector: string) => el.querySelector(selector)?.textContent?.trim() ?? "";

const PAIRS: Pair[] = [
  { name: "button-primary", legacy: "#login-submit", react: (l) => <Button block>{l.textContent}</Button> },
  { name: "button-water", legacy: "#water-add-btn", react: (l) => <Button variant="water">{l.textContent}</Button> },
  {
    name: "button-ghost",
    // The target-review banner's "Not now" was the pair until it moved to
    // this primitive in Phase 3.4c.
    legacy: "#scan-attach-camera-cancel-btn",
    react: (l) => <Button variant="ghost">{l.textContent}</Button>,
  },
  // No chip pair since Phase 3.3a: the only legacy chips were Discover's
  // plan filters, which are now rendered BY the Chip primitive, so there is
  // nothing legacy left to compare it with.
  {
    name: "segmented",
    // The scan review's copy since Phase 3.7c moved the manual sheet's to React.
    legacy: "#scan-favorite-type",
    prepare: (l) => {
      (l as HTMLElement).hidden = false;
    },
    react: (l) => (
      <SegmentedControl
        label="Type"
        value="meal"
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

  // The sheet: a legacy static sheet, opened, against a React sheet. The
  // water sheet since Phase 3.7c (the manual sheet's title is React now).
  const legacySheet = document.importNode(source.querySelector("#water-sheet") as Element, true) as HTMLElement;
  legacySheet.hidden = false;
  // Only the sheet's own chrome is compared: its handle, its title and a
  // close button like the one the React sheet renders. The rest is that
  // screen's content, not the primitive.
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
    <Sheet id="parity-react-sheet" open title={text(source, "#water-sheet h2")} onClose={() => {}}>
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
