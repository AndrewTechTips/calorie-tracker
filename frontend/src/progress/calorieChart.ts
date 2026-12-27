// The Calories sheet's bar chart (was
// progress.js's renderCalorieChart). Inline SVG, deliberately not a charting
// library: the app's CSP stays untouched.
//
// It skips the redraw when the data, the language and the width are all what
// was last drawn. Every tab visit paints twice (from cache, then after the
// refetch), and an unconditional rebuild restarted the bars' height
// transition each time, reading as the chart reloading. The width is part of
// the check because the first draw usually lands while the sheet is hidden
// (no measured width) and must redraw once the real width is known. The
// language is part of it because the day labels are weekday names; the old
// check left them in the previous language after a switch.
import { sizeSvgToContainer, svgEl } from "../lib/charts";
import { CALORIE_CHART_HEIGHT, calorieChartLayout, type TrendDay } from "./trendsMath";
import { getLocale } from "../i18n/runtime";

const drawn = new WeakMap<SVGSVGElement, string>();

// Two vertical gradients (under/over target), redefined with each draw in the
// chart's own <defs>, matching the macro bars' and calorie ring's look.
function appendBarGradients(svg: SVGSVGElement) {
  const defs = svgEl("defs", {});
  const under = svgEl("linearGradient", { id: "barGradUnder", x1: "0", y1: "0", x2: "0", y2: "1" });
  under.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#6bffce" }));
  under.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#33d6a6" }));
  const over = svgEl("linearGradient", { id: "barGradOver", x1: "0", y1: "0", x2: "0", y2: "1" });
  over.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#ff8095" }));
  over.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#ff5470" }));
  defs.appendChild(under);
  defs.appendChild(over);
  svg.appendChild(defs);
}

const classes = (...names: (string | false)[]) => names.filter(Boolean).join(" ");

export function drawCalorieChart(svg: SVGSVGElement, days: readonly TrendDay[], targetCalories: number, locale: string): void {
  const measuredWidth = Math.round(svg.getBoundingClientRect().width);
  const renderedViewBoxWidth = Number((svg.getAttribute("viewBox") || "").split(" ")[2]) || 0;
  const widthStable = !measuredWidth || measuredWidth === renderedViewBoxWidth;
  const signature = JSON.stringify([days.map((d) => [d.date, d.calories]), targetCalories, locale]);
  if (signature === drawn.get(svg) && widthStable && svg.childElementCount) return;
  drawn.set(svg, signature);
  svg.replaceChildren();
  appendBarGradients(svg);

  const height = CALORIE_CHART_HEIGHT;
  const width = sizeSvgToContainer(svg, height) as number;
  const layout = calorieChartLayout(days, targetCalories, width);

  // A faint full-height track behind every day, so a day with nothing logged
  // still reads as a day, not a gap.
  for (const bar of layout.bars) {
    svg.appendChild(svgEl("rect", { x: bar.x, y: layout.trackY, width: bar.width, height: layout.trackHeight, rx: 4, class: "chart-bar-bg" }));
  }

  for (const bar of layout.bars) {
    if (bar.height > 0) {
      svg.appendChild(
        svgEl("rect", {
          x: bar.x,
          y: bar.y,
          width: bar.width,
          height: bar.height,
          rx: 4,
          class: classes("chart-bar", bar.over && "over", bar.today && "today-bar"),
          fill: bar.over ? "url(#barGradOver)" : "url(#barGradUnder)",
        }),
      );
      // The day's own figure, above its bar.
      const valueLabel = svgEl("text", {
        x: bar.x + bar.width / 2,
        y: Math.max(bar.y - 4, 9),
        "text-anchor": "middle",
        class: classes("chart-value-label", bar.over && "over", bar.today && "today"),
      });
      valueLabel.textContent = Math.round(bar.calories).toLocaleString(getLocale());
      svg.appendChild(valueLabel);
    }
    // Weekday names: within a 7-day window they are unambiguous, and read
    // better than dates.
    const label = svgEl("text", {
      x: bar.x + bar.width / 2,
      y: height - 5,
      "text-anchor": "middle",
      class: bar.today ? "chart-label today" : "chart-label",
    });
    label.textContent = new Date(`${bar.date}T00:00:00`).toLocaleDateString(locale, { weekday: "short" });
    svg.appendChild(label);
  }

  // The target line last, on top of the bars, so a tall "over" bar never
  // hides it or its figure.
  svg.appendChild(svgEl("line", { x1: 0, x2: width, y1: layout.targetY, y2: layout.targetY, class: "chart-target" }));
  const targetLabel = svgEl("text", { x: 2, y: Math.max(layout.targetY - 4, 9), class: "chart-target-label" });
  targetLabel.textContent = Math.round(targetCalories).toLocaleString(getLocale());
  svg.appendChild(targetLabel);
}
