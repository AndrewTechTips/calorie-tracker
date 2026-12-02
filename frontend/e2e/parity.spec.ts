// Each React primitive must look exactly like the legacy element it will
// replace, in every theme (UPGRADE_PLAN.md Phase 2.2). The harness page
// (e2e/harness/) places the real legacy element from the built index.html
// and the React primitive in identical surroundings; this compares the
// computed styles of the two subtrees, node by node.
import { expect, type Page, test } from "@playwright/test";

const PROPS = [
  "display", "position", "box-sizing", "height", "min-height",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin-top", "margin-right", "margin-bottom", "margin-left",
  "border-top-width", "border-top-style", "border-top-color",
  "border-bottom-width", "border-left-color",
  "border-top-left-radius", "border-bottom-right-radius",
  "background-color", "background-image", "color", "opacity",
  "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform", "text-align",
  "box-shadow", "backdrop-filter", "gap", "align-items", "justify-content", "flex-direction",
  "stroke", "stroke-width", "fill", "visibility", "cursor",
];

// Differences that are deliberate, by node path and property.
const EXPECTED: Record<string, string[]> = {
  // The legacy ring also draws a "pace by now" tick, positioned by ui.js
  // from the user's waking hours. It joins the React ring with the
  // dashboard itself (Phase 3.8), where that logic moves.
  "ring > svg.ring.ring-cal": ["visible children"],
};

const PAIRS = ["button-primary", "button-water", "button-ghost", "chip", "chip-active", "segmented", "ring", "macro-bar", "sheet"];
const THEMES = ["light", "dark", "amoled"] as const;

async function diff(page: Page, name: string) {
  return page.evaluate(
    ({ name, props }) => {
      const legacy = document.querySelector(`[data-parity="${name}:legacy"]`);
      const react = document.querySelector(`[data-parity="${name}:react"]`);
      if (!legacy || !react) return [`${name}: missing ${legacy ? "react" : "legacy"} element`];
      const out: string[] = [];
      // Nodes the browser does not render take no part (a hidden detail
      // list, a pace marker drawn only once ui.js positions it).
      const shown = (el: Element) => getComputedStyle(el).display !== "none";
      const walk = (a: Element, b: Element, path: string) => {
        const sa = getComputedStyle(a);
        const sb = getComputedStyle(b);
        for (const p of props) {
          if (sa.getPropertyValue(p) !== sb.getPropertyValue(p)) {
            out.push(`${path} ${p}: legacy "${sa.getPropertyValue(p)}" react "${sb.getPropertyValue(p)}"`);
          }
        }
        const ka = [...a.children].filter(shown);
        const kb = [...b.children].filter(shown);
        if (ka.length !== kb.length) {
          out.push(`${path}: ${ka.length} visible children (legacy) vs ${kb.length} (react)`);
          return;
        }
        ka.forEach((child, i) => {
          const other = kb[i] as Element;
          const label = `${path} > ${child.tagName.toLowerCase()}.${[...child.classList].join(".")}`;
          if (child.tagName !== other.tagName) out.push(`${label}: tag ${child.tagName} vs ${other.tagName}`);
          else walk(child, other, label);
        });
      };
      walk(legacy, react, name);
      return out;
    },
    { name, props: PROPS },
  );
}

for (const theme of THEMES) {
  test(`primitives match the legacy elements (${theme})`, async ({ page }) => {
    await page.goto("/e2e/harness/index.html");
    await expect(page.locator("body")).toHaveAttribute("data-ready", "ok");
    await page.evaluate(async (t) => {
      document.documentElement.dataset.theme = t;
      // Let entrance animations (the sheets slide and fade in) settle, or
      // the comparison catches two surfaces at different frames.
      const finite = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY);
      await Promise.all(finite.map((a) => a.finished.catch(() => {})));
    }, theme);
    const found: string[] = [];
    for (const name of PAIRS) {
      for (const line of await diff(page, name)) {
        const allowed = Object.entries(EXPECTED).some(
          ([path, props]) => line.startsWith(path) && props.some((p) => line.includes(` ${p}`)),
        );
        if (!allowed) found.push(line);
      }
    }
    expect(found).toEqual([]);
  });
}
