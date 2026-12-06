// The weight forecast's line (UPGRADE_PLAN.md Phase 3.4f; was analytics.js's
// drawForecastChart): today's weight and the 30/60/90-day projections as one
// line, in the weight trend chart's classes. Imperative, like weightChart.ts:
// Analytics.tsx owns the <svg>, this owns what is inside it.
import { sizeSvgToContainer, svgEl } from "../../js/charts.js";

export const FORECAST_CHART_HEIGHT = 130;
const PAD = 24;

export interface ForecastPoint {
  days: number;
  weight_kg: number;
}

export function drawForecastChart(
  svg: SVGSVGElement,
  currentWeightKg: number,
  projections: readonly ForecastPoint[],
  labels: { today: string; day: (days: number) => string },
): void {
  svg.replaceChildren();
  const height = FORECAST_CHART_HEIGHT;
  const width = sizeSvgToContainer(svg, height) as number;
  const series = [{ x: 0, y: currentWeightKg }, ...projections.map((p) => ({ x: p.days, y: p.weight_kg }))];
  const values = series.map((p) => p.y);
  const minV = Math.min(...values);
  const span = Math.max(...values) - minV || 1;
  const maxX = series[series.length - 1]?.x || 1;
  const points = series.map((p) => [PAD + (p.x / maxX) * (width - PAD * 2), PAD / 2 + (1 - (p.y - minV) / span) * (height - PAD * 1.5)] as const);

  const frag = document.createDocumentFragment();
  frag.appendChild(svgEl("path", { d: points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" "), class: "chart-line" }));
  points.forEach(([x, y], i) => {
    frag.appendChild(svgEl("circle", { cx: x, cy: y, r: i === 0 ? 3.5 : 3, class: "chart-dot" }));
  });
  series.forEach((p, i) => {
    const anchor = i === 0 ? "start" : i === series.length - 1 ? "end" : "middle";
    const label = svgEl("text", { x: points[i]?.[0] ?? 0, y: height - 4, "text-anchor": anchor, class: "chart-label" });
    label.textContent = i === 0 ? labels.today : labels.day(p.x);
    frag.appendChild(label);
  });
  svg.appendChild(frag);
}
