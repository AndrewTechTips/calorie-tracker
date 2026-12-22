// Lays the report out: the cover, six cards, then a table per kind of thing
// logged. Landscape, because the food table's nine columns wrap in portrait
// in Romanian.
//
// One rule for every column: text sits left, quantities right. That is what
// lets a column be read down.
import { jsPDF } from "jspdf";
import { autoTable, type CellHookData, type RowInput, type UserOptions } from "jspdf-autotable";
import type { Lang } from "../i18n/runtime";
import {
  CELL_PADDING,
  type Doc,
  drawCards,
  drawChangeCell,
  drawCover,
  drawFooters,
  drawMeasurementGroup,
  drawRpe,
  drawSectionHeader,
  drawSource,
  FONT,
  GROUP_FILL,
  HAIRLINE,
  MUTED,
  pageHeight,
  pageWidth,
  type Rgb,
  SECTION_COLORS,
  type Section,
  SIDE,
  sourceColumnWidth,
  TEXT,
  embedFont,
  write,
  ZEBRA,
} from "./draw";
import {
  clock,
  dailyTotals,
  dayLabel,
  dayOf,
  firstDay,
  type FoodLog,
  measurementGroups,
  num,
  oldestFirst,
  printable,
  readingChange,
  type ReportData,
  reportStats,
  signed,
  withinDays,
  workoutBlocks,
} from "./model";
import { WORDS } from "./words";

const FONT_SIZE = 8.6;
const TOP = 20;
/** Clear of the footer's line, which autoTable's own margin all but touches. */
const BOTTOM = 18;
/** A title needs this much page left, or it starts the next one: autoTable
 *  breaks pages without knowing about the title above the table. */
const ROOM_FOR_A_SECTION = 40;

interface Table {
  section: Section;
  title: string;
  head: string[];
  count: string;
  rows: RowInput[];
  columnStyles: NonNullable<UserOptions["columnStyles"]>;
  /** Paints what a cell left empty shows. */
  draw?: (cell: CellHookData["cell"], row: number, column: number) => void;
  /** Rows that must not be the last on a page (a group's first row), with
   *  every row's height. Only for rows of one line. */
  groups?: { starts: ReadonlySet<number>; heights: readonly number[] };
}

const right = { halign: "right" } as const;

/** A full-width row that starts a group. */
const groupRow = (text: string, columns: number, fill: Rgb, height = 8): RowInput => [
  { content: text, colSpan: columns, styles: { fillColor: fill, textColor: TEXT, fontStyle: "bold", halign: "left", minCellHeight: height } },
];

/** One line of a table, as autoTable measures it. */
const lineHeight = (doc: Doc): number => (FONT_SIZE / doc.internal.scaleFactor) * doc.getLineHeightFactor() + CELL_PADDING * 2;

/** Where to cut, so that a group's first row takes the next one with it. */
function cuts(doc: Doc, startY: number, { starts, heights }: NonNullable<Table["groups"]>): number[] {
  const limit = pageHeight(doc) - BOTTOM;
  const out: number[] = [];
  let y = startY + lineHeight(doc);
  heights.forEach((height, i) => {
    const needed = height + (starts.has(i) ? (heights[i + 1] ?? 0) : 0);
    if (i > 0 && y + needed > limit) {
      out.push(i);
      y = TOP + lineHeight(doc);
    }
    y += height;
  });
  return out;
}

/** A section's title and table; nothing at all when it has no rows. Returns
 *  where the next one starts. */
function addTable(doc: Doc, y: number, table: Table): number {
  const { section, rows, columnStyles, draw, groups } = table;
  if (!rows.length) return y;
  let top = y;
  if (pageHeight(doc) - top < ROOM_FOR_A_SECTION) {
    doc.addPage();
    top = TOP;
  }
  drawSectionHeader(doc, section, table.title, table.count, top);
  let startY = top + 5;
  const from = [0, ...(groups ? cuts(doc, startY, groups) : [])];
  from.forEach((offset, i) => {
    if (i > 0) {
      doc.addPage();
      startY = TOP;
    }
    autoTable(doc, {
      startY,
      head: [table.head],
      body: rows.slice(offset, from[i + 1]),
      theme: "plain",
      styles: { font: FONT, fontSize: FONT_SIZE, cellPadding: CELL_PADDING, textColor: TEXT, lineColor: HAIRLINE, lineWidth: 0.15 },
      headStyles: { fillColor: SECTION_COLORS[section], textColor: 255, fontStyle: "bold", lineWidth: 0 },
      alternateRowStyles: { fillColor: ZEBRA },
      columnStyles,
      margin: { left: SIDE, right: SIDE, top: TOP, bottom: BOTTOM },
      showHead: "everyPage",
      // Or a name on two lines leaves its second line alone on the next page.
      rowPageBreak: "avoid",
      didParseCell: ({ section: part, cell, column }) => {
        // columnStyles does not reach the head: its words sat left over
        // numbers on the right.
        if (part === "head") cell.styles.halign = columnStyles[column.index]?.halign ?? "left";
      },
      didDrawCell: ({ section: part, cell, row, column }) => {
        if (part === "body") draw?.(cell, row.index + offset, column.index);
      },
      didDrawPage: ({ cursor }) => {
        startY = cursor?.y ?? startY;
      },
    });
  });
  return startY + 14;
}

/** Fills the page in these proportions, each at least as wide as its title. */
function measurementWidths(doc: Doc, head: readonly string[], units: readonly string[]): number[] {
  write(doc, FONT_SIZE, TEXT, "bold");
  const widths = [36, 20, 26, 20, 34, 36].map((w, i) => Math.max(w, doc.getTextWidth(head[i] ?? "") + CELL_PADDING * 2 + 1));
  // A unit is free text, and cuts() counts on every row being one line.
  write(doc, FONT_SIZE);
  widths[3] = Math.max(widths[3] ?? 0, ...units.map((unit) => doc.getTextWidth(unit) + CELL_PADDING * 2 + 1));
  const full = pageWidth(doc) - SIDE * 2;
  const natural = widths.reduce((sum, w) => sum + w, 0);
  return widths.map((w) => (w * full) / natural);
}

export interface ReportOptions {
  days: number;
  lang: Lang;
  /** Today, as the account's day (appState's), "YYYY-MM-DD". */
  today: string;
  targetCalories?: number | null;
  now?: Date;
}

export function buildReport(everything: ReportData, { days, lang, today, targetCalories, now = new Date() }: ReportOptions): Doc {
  const w = WORDS[lang];
  const from = firstDay(today, days);
  const data = withinDays(everything, from);
  const totals = dailyTotals(data.logs, data.water);
  const stats = reportStats(data, totals, from);
  const n = (value: number, max = 0, min = 0) => num(value, lang, max, min);

  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  embedFont(doc);

  let y = drawCover(doc, w.reportTitle, w.eyebrow, `${w.generated} ${dayLabel(dayOf(now.toISOString()), lang)}, ${clock(now.toISOString())}`, [
    w.ranges[days] ?? w.days(days),
    w.logged(data.logs.length),
    w.activeDays(stats.activeDays),
  ]);

  write(doc, FONT_SIZE, MUTED, "bold");
  doc.text(w.summary.toUpperCase(), SIDE, y, { charSpace: 0.6 });
  y = drawCards(doc, y + 6, [
    {
      card: "calories",
      label: w.cards.calories,
      value: stats.calories === null ? w.cards.none : `${n(stats.calories)}${targetCalories ? ` / ${n(targetCalories)}` : ""}`,
      progress: stats.calories !== null && targetCalories ? stats.calories / targetCalories : undefined,
    },
    { card: "protein", label: w.cards.protein, value: stats.protein === null ? w.cards.none : `${n(stats.protein)} g` },
    { card: "water", label: w.cards.water, value: `${n(stats.water / 1000, 1, 1)} L` },
    {
      card: "weight",
      label: w.cards.weight,
      value: stats.weightChange === null ? w.cards.none : `${signed(stats.weightChange, lang)} kg`,
      sub: stats.weightChange === null ? undefined : w.cards.weightSub,
    },
    {
      card: "workouts",
      label: w.cards.workouts,
      value: stats.sets ? `${stats.workouts} · ${w.sets(stats.sets)}` : `${stats.workouts}`,
      sub: stats.cardioMinutes ? `${n(stats.cardioMinutes)} min ${w.cardio.toLowerCase()}` : undefined,
    },
    { card: "streak", label: w.cards.streak, value: `${stats.activeDays} / ${days}` },
  ]);

  // Food, newest day first, each day under its own row.
  const extras = (l: FoodLog) =>
    `${w.extras.fiber} ${n(l.fiber || 0)}g · ${w.extras.sugar} ${n(l.sugar || 0)}g · ${w.extras.sodium} ${n(l.sodium || 0)}mg`;
  const foodRows: RowInput[] = [];
  const sources = new Map<number, string>();
  const logs = [...data.logs].sort((a, b) => b.log_date.localeCompare(a.log_date) || Date.parse(b.logged_at) - Date.parse(a.logged_at));
  logs.forEach((l, i) => {
    if (l.log_date !== logs[i - 1]?.log_date) foodRows.push(groupRow(dayLabel(l.log_date, lang), 9, GROUP_FILL.food));
    sources.set(foodRows.length, l.source);
    foodRows.push([clock(l.logged_at), printable(l.food_name), n(l.weight_g), n(l.calories), n(l.protein, 1, 1), n(l.carbs, 1, 1), n(l.fats, 1, 1), extras(l), ""]);
  });
  y = addTable(doc, y, {
    section: "food",
    ...w.sections.food,
    count: w.entries(logs.length),
    rows: foodRows,
    columnStyles: {
      2: right,
      3: right,
      4: right,
      5: right,
      6: right,
      7: { fontSize: 7.4, textColor: MUTED },
      8: { cellWidth: sourceColumnWidth(doc, w) },
    },
    draw: (cell, row, column) => {
      const source = sources.get(row);
      if (column === 8 && source) drawSource(doc, cell, source, w);
    },
  });

  // Water only as each day's total: a row per glass said the least and took
  // the most room.
  y = addTable(doc, y, {
    section: "summary",
    ...w.sections.summary,
    count: w.days(totals.length),
    rows: totals.map((d) => [dayLabel(d.date, lang), ...[d.calories, d.protein, d.carbs, d.fats, d.fiber, d.water].map((v) => n(v))]),
    columnStyles: { 1: right, 2: right, 3: right, 4: right, 5: right, 6: right },
  });

  const weights = oldestFirst(data.weight);
  // As many decimals as the most precise reading, so the column lines up.
  const weightDecimals = weights.some((x) => Math.abs(x.weight_kg * 10 - Math.round(x.weight_kg * 10)) > 1e-6) ? 2 : 1;
  const weightStep = (i: number): number | null => {
    const [now, before] = [weights[i], weights[i - 1]];
    return now && before ? now.weight_kg - before.weight_kg : null;
  };
  y = addTable(doc, y, {
    section: "weight",
    ...w.sections.weight,
    count: w.entries(weights.length),
    rows: weights.map((x) => [dayLabel(dayOf(x.logged_at), lang), n(x.weight_kg, weightDecimals, weightDecimals), ""]),
    columnStyles: { 1: right, 2: right },
    draw: (cell, row, column) => {
      const step = weightStep(row);
      if (column === 2 && step !== null) drawChangeCell(doc, cell, step, "kg", lang);
    },
  });

  // Every reading ever, grouped by what was measured.
  const groups = measurementGroups(data.measurements);
  const measurementRows: RowInput[] = [];
  const bands = new Map<number, (typeof groups)[number]>();
  const changes = new Map<number, ReturnType<typeof readingChange>>();
  for (const group of groups) {
    bands.set(measurementRows.length, group);
    measurementRows.push(groupRow("", 6, GROUP_FILL.measurements, 9.5));
    group.entries.forEach((m, i) => {
      changes.set(measurementRows.length, readingChange(group, i));
      measurementRows.push([dayLabel(dayOf(m.logged_at), lang), clock(m.logged_at), n(m.value, 1, 1), printable(m.unit), "", ""]);
    });
  }
  const widths = measurementWidths(
    doc,
    w.sections.measurements.head,
    data.measurements.map((m) => printable(m.unit)),
  );
  y = addTable(doc, y, {
    section: "measurements",
    ...w.sections.measurements,
    count: `${w.measured(groups.length)} · ${w.readings(data.measurements.length)}`,
    rows: measurementRows,
    columnStyles: {
      0: { cellWidth: widths[0] },
      1: { cellWidth: widths[1], textColor: MUTED, fontSize: 8 },
      2: { cellWidth: widths[2], halign: "right", fontStyle: "bold" },
      3: { cellWidth: widths[3], textColor: MUTED },
      4: { cellWidth: widths[4], halign: "right" },
      5: { cellWidth: widths[5], halign: "right" },
    },
    groups: { starts: new Set(bands.keys()), heights: measurementRows.map((_, i) => (bands.has(i) ? 9.5 : lineHeight(doc))) },
    draw: (cell, row, column) => {
      const band = bands.get(row);
      if (band && column === 0) drawMeasurementGroup(doc, cell, band, printable, w, lang);
      const change = changes.get(row);
      const value = column === 4 ? change?.step : column === 5 ? change?.total : null;
      if (value !== null && value !== undefined) drawChangeCell(doc, cell, value, "", lang);
    },
  });

  // Every workout ever, a block per session.
  const blocks = workoutBlocks(data.workouts, lang, w);
  const workoutRows: RowInput[] = [];
  const efforts = new Map<number, number>();
  for (const block of blocks) {
    workoutRows.push(groupRow(block.label, 6, GROUP_FILL.workouts));
    for (const row of block.rows) {
      if (row.kind === "cardio") {
        workoutRows.push([row.time, row.name, { content: row.detail, colSpan: 4, styles: { halign: "right", textColor: MUTED } }]);
        continue;
      }
      if (row.rpe !== null) efforts.set(workoutRows.length, row.rpe);
      workoutRows.push([row.time, row.name, `${row.set}`, n(row.reps), n(row.weight, 2), ""]);
    }
  }
  const sets = data.workouts.reduce((sum, s) => sum + (s.sets?.length ?? 0), 0);
  addTable(doc, y, {
    section: "workouts",
    ...w.sections.workouts,
    count: sets ? `${w.sessions(blocks.length)} · ${w.sets(sets)}` : w.sessions(blocks.length),
    rows: workoutRows,
    columnStyles: { 2: right, 3: right, 4: right, 5: right },
    draw: (cell, row, column) => {
      const rpe = efforts.get(row);
      if (column === 5 && rpe !== undefined) drawRpe(doc, cell, rpe, lang);
    },
  });

  drawFooters(doc, w);
  return doc;
}
