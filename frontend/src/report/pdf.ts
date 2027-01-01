// The report as a PDF. Its pages are upright and small (A5): most are read on a
// phone, where a page is as wide as the screen and A4 would be half the size;
// the shape is A4's, so it prints on one without a margin left over.
//
// Everything hangs from `y`, which only moves down. `room()` starts a page when
// the next piece does not fit, and a piece is never cut in two.
import { jsPDF } from "jspdf";
import { LOGO_GROUND, LOGO_SHAPES } from "../components/logoShapes";
import type { Block, Group, Report, Row } from "./contents";
import { DISPLAY_B64, STRONG_B64, TEXT_B64 } from "./font";
import { WORDS } from "./words";

type Doc = jsPDF;
type Rgb = [number, number, number];
type Font = "ReportText" | "ReportStrong" | "ReportDisplay";
interface Style {
  size: number;
  font?: Font;
  color?: Rgb;
  align?: "left" | "right" | "center";
}

const WIDTH = 148;
const HEIGHT = 210;
const SIDE = 11;
const TOP = 14;
const BOTTOM = 17;
const RIGHT = WIDTH - SIDE;
const FULL = WIDTH - SIDE * 2;

// The app's colours, darkened where they are words: they are made for a black
// screen.
const INK: Rgb = [27, 29, 35];
const MUTED: Rgb = [92, 98, 110];
const LINE: Rgb = [222, 225, 230];
const TRACK: Rgb = [235, 237, 241];
const CORAL: Rgb = [255, 107, 74];
const ON_CORAL: Rgb = [42, 15, 8];
const GREEN: Rgb = [24, 112, 86];
const BAND: Rgb = [216, 243, 233];
const BLUE: Rgb = [91, 110, 224];
const BLUE_SOFT: Rgb = [236, 239, 255];
const TINT: Record<"food" | "training", Rgb> = { food: [255, 240, 235], training: [237, 246, 225] };

/** A point of type, in millimetres. */
const PT = 0.3528;
const leading = (size: number) => size * PT * 1.32;

class Page {
  y = TOP;
  constructor(readonly doc: Doc) {}

  pen({ size, font = "ReportText", color = INK }: Style): void {
    this.doc.setFont(font, "normal");
    this.doc.setFontSize(size);
    this.doc.setTextColor(...color);
  }
  lines(text: string, width: number, style: Style): string[] {
    this.pen(style);
    return this.doc.splitTextToSize(text, width) as string[];
  }
  widthOf(text: string, style: Style): number {
    this.pen(style);
    return this.doc.getTextWidth(text);
  }
  /** `top`: of the first line's box, not its foot. */
  write(text: string | string[], x: number, top: number, style: Style): void {
    this.pen(style);
    (Array.isArray(text) ? text : [text]).forEach((line, i) => {
      this.doc.text(line, x, top + leading(style.size) * i + style.size * PT * 1.02, { align: style.align ?? "left" });
    });
  }
  fill(color: Rgb, x: number, y: number, w: number, h: number, round = 0): void {
    if (w <= 0 || h <= 0) return;
    this.doc.setFillColor(...color);
    const r = Math.min(round, w / 2, h / 2);
    if (r > 0) this.doc.roundedRect(x, y, w, h, r, r, "F");
    else this.doc.rect(x, y, w, h, "F");
  }
  rule(color: Rgb = LINE, weight = 0.2, y = this.y): void {
    this.doc.setDrawColor(...color);
    this.doc.setLineWidth(weight);
    this.doc.line(SIDE, y, RIGHT, y);
  }
  /** True if it took a new page. */
  room(height: number): boolean {
    if (this.y + height <= HEIGHT - BOTTOM) return false;
    this.doc.addPage();
    this.y = TOP;
    return true;
  }
}

const TITLE: Style = { size: 24, font: "ReportDisplay" };
const SECTION: Style = { size: 17, font: "ReportDisplay" };
const HEADING: Style = { size: 12.5, font: "ReportDisplay" };
const LEAD: Style = { size: 12.5 };
const NOTE: Style = { size: 9.6, color: MUTED };
const NAME: Style = { size: 11, font: "ReportStrong" };
const CELL: Style = { size: 9.8 };
const CELL_HEAD: Style = { size: 9, font: "ReportStrong", color: MUTED };

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** The app's mark. Its shapes use only what is drawn here (logoShapes.ts). */
function drawLogo(page: Page, x: number, y: number, size: number): void {
  const { doc } = page;
  const k = size / 512;
  // A rounded square to draw in: everything outside it is left out.
  doc.saveGraphicsState();
  doc.roundedRect(x, y, size, size, size * 0.22, size * 0.22, null);
  doc.clip();
  doc.discardPath();
  const [top, bottom] = [rgb(LOGO_GROUND[0]), rgb(LOGO_GROUND[1])];
  const steps = 16;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    page.fill([0, 1, 2].map((c) => Math.round((top[c] ?? 0) * (1 - t) + (bottom[c] ?? 0) * t)) as Rgb, x, y + (size * i) / steps, size, size / steps + 0.1);
  }
  for (const shape of LOGO_SHAPES) {
    doc.setFillColor(...rgb(shape.fill));
    if (!("path" in shape)) {
      doc.ellipse(x + shape.x * k, y + shape.y * k, shape.rx * k, shape.ry * k, "F");
      continue;
    }
    let [cx, cy] = [0, 0];
    for (const [, command = "", list = ""] of shape.path.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
      const v = list.trim().split(/[\s,]+/).map(Number);
      const at = (i: number) => (i % 2 ? y : x) + (v[i] ?? 0) * k;
      if (command === "Z") {
        doc.close();
        continue;
      }
      if (command === "M") doc.moveTo(at(0), at(1));
      if (command === "L") doc.lineTo(at(0), at(1));
      if (command === "C") {
        for (let i = 0; i < v.length; i += 6) doc.curveTo(at(i), at(i + 1), at(i + 2), at(i + 3), at(i + 4), at(i + 5));
      }
      if (command === "Q") {
        // A quadratic curve, as the cubic one that is the same.
        const [qx, qy, ex, ey] = [at(0), at(1), at(2), at(3)];
        doc.curveTo(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey);
      }
      [cx, cy] = [at(v.length - 2), at(v.length - 1)];
    }
    doc.fill();
  }
  doc.restoreGraphicsState();
}

// --- Rows -------------------------------------------------------------------

interface MeasuredRow {
  row: Row;
  name: string[];
  about: string[];
  height: number;
}
const ROW_PAD = 2.3;

function measureRow(page: Page, row: Row): MeasuredRow {
  const beside = Math.max(row.value ? page.widthOf(row.value, NAME) : 0, row.note ? page.widthOf(row.note, NOTE) : 0);
  const width = FULL - (beside ? beside + 6 : 0);
  const name = page.lines(row.name, width, NAME);
  const about = row.about ? page.lines(row.about, width, NOTE) : [];
  const left = name.length * leading(NAME.size) + about.length * leading(NOTE.size);
  const right = (row.value ? leading(NAME.size) : 0) + (row.note ? leading(NOTE.size) : 0);
  return { row, name, about, height: Math.max(left, right) + ROW_PAD * 2 };
}

function drawRow(page: Page, { row, name, about, height }: MeasuredRow): void {
  const top = page.y + ROW_PAD;
  page.write(name, SIDE, top, NAME);
  page.write(about, SIDE, top + name.length * leading(NAME.size), NOTE);
  if (row.value) page.write(row.value, RIGHT, top, { ...NAME, align: "right" });
  if (row.note) page.write(row.note, RIGHT, top + (row.value ? leading(NAME.size) : 0), { ...NOTE, align: "right" });
  page.y += height;
  page.rule();
}

function drawGroup(page: Page, group: Group, tone: "food" | "training", continued: (title: string) => string): void {
  const rows = group.rows.map((row) => measureRow(page, row));
  const beside = group.value ? page.widthOf(group.value, NOTE) + 6 : 0;
  const head = (title: string) => {
    const lines = page.lines(title, FULL - 7 - beside, { ...NAME, size: 12 });
    const height = lines.length * leading(12) + 4;
    return { lines, height };
  };
  const draw = ({ lines, height }: ReturnType<typeof head>) => {
    page.fill(TINT[tone], SIDE, page.y, FULL, height, 2);
    page.write(lines, SIDE + 3.5, page.y + 2, { ...NAME, size: 12 });
    if (group.value) page.write(group.value, RIGHT - 3.5, page.y + 2.5, { ...NOTE, size: 10.2, color: INK, align: "right" });
    page.y += height + 0.6;
  };
  const title = head(group.title);
  // Its title never stands alone at the foot of a page, nor with one row of
  // several.
  page.room(title.height + (rows[0]?.height ?? 0) + (rows[1]?.height ?? 0) + 1);
  draw(title);
  for (const row of rows) {
    if (page.room(row.height)) draw(head(continued(group.title)));
    drawRow(page, row);
  }
  page.y += 4;
}

// --- Blocks -----------------------------------------------------------------

const BARS = 48;
function drawBars(page: Page, { bars, caption, ends }: Extract<Block, { kind: "bars" }>): void {
  const named = bars.some((b) => b.label);
  page.room(BARS + 18);
  page.write(caption, SIDE, page.y, { size: 9.6, color: GREEN });
  page.y += 6.5;
  const highest = Math.max(...bars.map((b) => Math.max(b.calories ?? 0, (b.target ?? 0) * 1.12)), 1);
  const foot = page.y + BARS;
  const up = (kcal: number) => (kcal / highest) * BARS;
  const slot = FULL / bars.length;
  bars.forEach((b, i) => {
    if (b.target) page.fill(BAND, SIDE + slot * i - 0.05, foot - up(b.target * 1.1), slot + 0.1, up(b.target * 0.2));
  });
  const width = Math.min(slot * (named ? 0.66 : 0.72), 12);
  bars.forEach((b, i) => {
    const middle = SIDE + slot * (i + 0.5);
    if (b.calories) {
      const height = up(b.calories);
      page.fill(CORAL, middle - width / 2, foot - height, width, height, named ? 1.6 : 0.5);
      if (named) {
        const inside = height > 9;
        page.write(b.written, middle, inside ? foot - height + 1.8 : foot - height - 5, { size: 9, font: "ReportStrong", color: inside ? ON_CORAL : INK, align: "center" });
      }
    }
    if (named) {
      page.write(b.label, middle, foot + 1.8, { size: 9.8, font: "ReportStrong", align: "center" });
      page.write(`${Number(b.date.slice(8))}`, middle, foot + 6.2, { ...NOTE, align: "center" });
    }
  });
  page.rule(LINE, 0.25, foot);
  if (!named) {
    page.write(ends[0], SIDE, foot + 1.8, NOTE);
    page.write(ends[1], RIGHT, foot + 1.8, { ...NOTE, align: "right" });
  }
  page.y = foot + (named ? 15 : 11);
}

function drawLine(page: Page, { points, from, to }: Extract<Block, { kind: "line" }>): void {
  const height = 34;
  page.room(height + 14);
  const top = page.y + 1;
  const days = points.map((p) => p.day);
  const values = points.map((p) => p.value);
  const [start, end] = [Math.min(...days), Math.max(...days)];
  // Less than a kilo is drawn as the little it is.
  const spare = Math.max(1 - (Math.max(...values) - Math.min(...values)), 0) / 2;
  const [low, high] = [Math.min(...values) - spare, Math.max(...values) + spare];
  const at = points.map((p): [number, number] => [
    SIDE + 1.5 + ((p.day - start) / (end - start || 1)) * (FULL - 3),
    top + ((high - p.value) / (high - low || 1)) * (height - 8) + 2,
  ]);
  const { doc } = page;
  const path = (closed: boolean) => {
    at.forEach(([x, y], i) => (i ? doc.lineTo(x, y) : doc.moveTo(x, y)));
    if (!closed) return;
    doc.lineTo(at.at(-1)?.[0] ?? 0, top + height);
    doc.lineTo(at[0]?.[0] ?? 0, top + height);
    doc.close();
  };
  doc.setFillColor(...BLUE_SOFT);
  path(true);
  doc.fill();
  page.rule(LINE, 0.25, top + height);
  doc.setDrawColor(...BLUE);
  doc.setLineWidth(0.8);
  doc.setLineJoin("round");
  path(false);
  doc.stroke();
  const last = at.at(-1);
  if (last) {
    doc.setFillColor(...BLUE);
    doc.circle(...last, 1.3, "F");
  }
  const foot = top + height + 1.6;
  const strong: Style = { ...CELL, font: "ReportStrong" };
  page.write(from.label, SIDE, foot, NOTE);
  page.write(from.value, SIDE + page.widthOf(from.label, NOTE) + 2, foot, strong);
  page.write(to.value, RIGHT, foot, { ...strong, align: "right" });
  page.write(to.label, RIGHT - page.widthOf(to.value, strong) - 2, foot, { ...NOTE, align: "right" });
  page.y = top + height + 10;
}

const TABLE_ROW = leading(CELL.size) + 3.4;
/** What a table asks for before it starts: a short one is not worth two halves. */
const tableRoom = (rows: readonly string[][]) => (rows.length <= 8 ? rows.length + 1 : 3) * TABLE_ROW;

function drawTable(page: Page, { head, rows, words }: Extract<Block, { kind: "table" }>): void {
  // As wide as what is in them; what is left goes to the last column of words.
  const widths = head.map((title, i) => Math.max(page.widthOf(title, CELL_HEAD), ...rows.map((r) => page.widthOf(r[i] ?? "", CELL))) + 1);
  const numbers = widths.slice(words).reduce((sum, v) => sum + v, 0);
  const names = widths.slice(0, words).reduce((sum, v) => sum + v, 0);
  const gaps = head.length - 1;
  const gap = Math.min(9, Math.max(3, (FULL - numbers - names) / gaps));
  widths[words - 1] = (widths[words - 1] ?? 0) + FULL - numbers - names - gap * gaps;
  const edge = (i: number) => SIDE + widths.slice(0, i).reduce((sum, v) => sum + v, 0) + gap * i;
  const cells = (row: string[], style: Style, lines: string[][]) =>
    row.forEach((text, i) => {
      if (i < words) page.write(lines[i] ?? [text], edge(i), page.y + 1.7, i === 0 && style === CELL ? { ...style, font: "ReportStrong" } : style);
      else page.write(text, edge(i) + (widths[i] ?? 0), page.y + 1.7, { ...style, align: "right" });
    });
  const top = () => {
    cells(head, CELL_HEAD, []);
    page.y += leading(CELL_HEAD.size) + 3.4;
    page.rule(INK, 0.35);
  };
  page.room(tableRoom(rows));
  top();
  for (const row of rows) {
    const lines = row.slice(0, words).map((text, i) => page.lines(text, (widths[i] ?? 0) + 0.5, { ...CELL, font: i ? "ReportText" : "ReportStrong" }));
    const height = Math.max(1, ...lines.map((l) => l.length)) * leading(CELL.size) + 3.4;
    if (page.room(height)) top();
    cells(row, CELL, lines);
    page.y += height;
    page.rule();
  }
  page.y += 6;
}

/** `next`: what a heading must not be parted from. */
function drawBlock(page: Page, block: Block, next: Block | undefined, continued: (title: string) => string): void {
  switch (block.kind) {
    case "lead":
    case "text": {
      const style = block.kind === "lead" ? LEAD : NOTE;
      const lines = page.lines(block.text, FULL, style);
      page.room(lines.length * leading(style.size));
      page.write(lines, SIDE, page.y, style);
      page.y += lines.length * leading(style.size) + 5;
      break;
    }
    case "heading": {
      const note = block.note ? page.lines(block.note, FULL, NOTE) : [];
      const own = 7.8 + note.length * leading(NOTE.size);
      page.room(own + (next?.kind === "table" ? tableRoom(next.rows) : next?.kind === "line" ? 48 : 20));
      page.write(block.text, SIDE, page.y, HEADING);
      page.write(note, SIDE, page.y + 6.2, NOTE);
      page.y += own;
      break;
    }
    case "figures": {
      const half = FULL / 2;
      const height = 17;
      const lines = Math.ceil(block.items.length / 2);
      page.room(lines * height + 4);
      page.rule(INK, 0.4);
      block.items.forEach(({ value, label }, i) => {
        const x = SIDE + (i % 2 ? half + 5 : 0);
        page.write(value, x, page.y + 2.6, { size: 18, font: "ReportDisplay" });
        page.write(label, x, page.y + 10.6, NOTE);
        if (i % 2 || i === block.items.length - 1) {
          page.y += height;
          page.rule();
        }
      });
      page.y += 7;
      break;
    }
    case "bars":
      drawBars(page, block);
      break;
    case "meters": {
      const beside = Math.max(0, ...block.rows.map((r) => (r.target ? page.widthOf(r.target, NOTE) + 3 : 0)));
      for (const { name, value, target, part } of block.rows) {
        const height = part === undefined ? 7.4 : 10.2;
        page.room(height);
        page.write(name, SIDE, page.y + 0.8, { ...CELL, size: 10.4 });
        if (target) page.write(target, RIGHT, page.y + 1.1, { ...NOTE, align: "right" });
        page.write(value, RIGHT - beside, page.y + 0.8, { size: 10.4, font: "ReportStrong", align: "right" });
        if (part !== undefined) {
          page.fill(TRACK, SIDE, page.y + 6.6, FULL, 1.7, 0.85);
          page.fill(CORAL, SIDE, page.y + 6.6, Math.max(FULL * part, 1.7), 1.7, 0.85);
        }
        page.y += height;
      }
      page.y += 3.5;
      break;
    }
    case "table":
      drawTable(page, block);
      break;
    case "line":
      drawLine(page, block);
      break;
    case "readings": {
      const columns = 3;
      const width = (FULL - 12) / columns;
      for (let i = 0; i < block.items.length; i += columns) {
        page.room(7.4);
        block.items.slice(i, i + columns).forEach(({ label, value }, c) => {
          const x = SIDE + c * (width + 6);
          page.write(label, x, page.y + 1.5, { ...NOTE, size: 9.8 });
          page.write(value, x + width, page.y + 1.5, { ...CELL, font: "ReportStrong", align: "right" });
        });
        page.y += 7.4;
        page.rule();
      }
      page.y += 7;
      break;
    }
    case "rows":
      for (const row of block.rows) {
        const measured = measureRow(page, row);
        page.room(measured.height);
        drawRow(page, measured);
      }
      page.y += 7;
      break;
    case "groups":
      for (const group of block.groups) drawGroup(page, group, block.tone, continued);
      page.y += 3;
      break;
  }
}

// --- The document -----------------------------------------------------------

export function drawReport(report: Report): Doc {
  const w = WORDS[report.lang];
  const doc = new jsPDF({ unit: "mm", format: [WIDTH, HEIGHT], orientation: "portrait", compress: true });
  for (const [name, data] of Object.entries({ ReportText: TEXT_B64, ReportStrong: STRONG_B64, ReportDisplay: DISPLAY_B64 })) {
    doc.addFileToVFS(`${name}.ttf`, data);
    doc.addFont(`${name}.ttf`, name, "normal");
  }
  doc.setProperties({ title: `${report.title}, ${report.period}`, creator: "Iron Log" });
  doc.setLanguage(report.lang);
  const page = new Page(doc);

  drawLogo(page, SIDE, page.y - 2, 12);
  page.write("Iron Log", SIDE + 15, page.y + 1, { size: 13.5, font: "ReportDisplay" });
  page.write(report.period, RIGHT, page.y + 1.7, { ...NOTE, size: 10.2, align: "right" });
  page.y += 18;

  report.sections.forEach((section, i) => {
    if (i === 0) {
      page.write(section.title, SIDE, page.y, TITLE);
      page.y += 13;
    } else {
      const note = section.note ? page.lines(section.note, FULL, NOTE) : [];
      const small = section.id === "about";
      // A section begins with room for something to be said in it.
      if (!page.room(small ? 30 : 62) && page.y > TOP) page.y += 4;
      page.write(section.title, SIDE, page.y, small ? HEADING : SECTION);
      page.write(note, SIDE, page.y + 8, NOTE);
      page.y += (small ? 6.4 : 9) + (note.length ? note.length * leading(NOTE.size) + 2 : 0);
      doc.outline?.add(null, section.title, { pageNumber: doc.getCurrentPageInfo().pageNumber });
    }
    section.blocks.forEach((block, b) => {
      drawBlock(page, block, section.blocks[b + 1], w.continued);
    });
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    page.write(`Iron Log, ${report.period}`, SIDE, HEIGHT - 11.5, { size: 8.6, color: MUTED });
    page.write(w.page(i, pages), RIGHT, HEIGHT - 11.5, { size: 8.6, color: MUTED, align: "right" });
  }
  return doc;
}
