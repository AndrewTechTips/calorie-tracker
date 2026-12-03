// The weight trend chart (UPGRADE_PLAN.md Phase 3.4a; was progress.js's
// drawWeightTrendChart): the raw weigh-ins as a faint dotted line under an
// exponential moving average, so day-to-day water weight averages out without
// hiding the points underneath.
//
// It skips the redraw when neither the data nor the width changed. The weight
// history is never trimmed to the retention window, so it grows for the life
// of the account, and the sheet asks for a redraw on every open. The width is
// part of the check because the first draw can land while the sheet is still
// hidden (no measured width), and it must redraw once the real width is known.
import { appendTrendDots, chartSignature, sizeSvgToContainer, svgEl } from "../../js/charts.js";
import { computeEMA } from "../../js/nutritionMath.js";
import type { WeightEntry } from "./bodyMath";

const HEIGHT = 140;
const PAD = 10;
const drawn = new WeakMap<SVGSVGElement, string>();

/** `chronological` = oldest first. */
export function drawWeightTrendChart(svg: SVGSVGElement, chronological: readonly WeightEntry[]): void {
  const measuredWidth = Math.round(svg.getBoundingClientRect().width);
  const renderedViewBoxWidth = Number((svg.getAttribute("viewBox") || "").split(" ")[2]) || 0;
  const widthStable = !measuredWidth || measuredWidth === renderedViewBoxWidth;
  const signature = chartSignature(chronological, "weight_kg") as string;
  if (signature === drawn.get(svg) && widthStable && svg.childElementCount) return;
  drawn.set(svg, signature);
  svg.replaceChildren();
  const width = sizeSvgToContainer(svg, HEIGHT) as number;

  const rawValues = chronological.map((e) => e.weight_kg);
  const smoothedValues = computeEMA(chronological, "weight_kg") as number[];
  const minV = Math.min(...rawValues, ...smoothedValues);
  const maxV = Math.max(...rawValues, ...smoothedValues);
  const span = maxV - minV || 1;

  const toPoints = (values: number[]): [number, number][] =>
    values.map((v, i) => {
      const x = PAD + (chronological.length > 1 ? (i / (chronological.length - 1)) * (width - PAD * 2) : 0);
      const y = PAD + (1 - (v - minV) / span) * (HEIGHT - PAD * 2);
      return [x, y];
    });
  const pathFor = (points: [number, number][]) =>
    points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

  // Built off-document and attached once, with the dots thinned past a cap by
  // appendTrendDots: one node per weigh-in straight into the live <svg> is
  // what made this chart's cost grow with the age of the account.
  const frag = document.createDocumentFragment();
  frag.appendChild(svgEl("path", { d: pathFor(toPoints(rawValues)), class: "chart-line chart-line-raw" }));
  const smoothedPoints = toPoints(smoothedValues);
  frag.appendChild(svgEl("path", { d: pathFor(smoothedPoints), class: "chart-line chart-line-smoothed" }));
  appendTrendDots(frag, smoothedPoints);
  svg.appendChild(frag);
}
