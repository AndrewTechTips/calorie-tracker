// The report's look: a "stamped plate" in brass and gunmetal around the app's
// own colours, and the small things drawn by hand. jsPDF reads no CSS, so the
// colours are written out here.
import type { jsPDF } from "jspdf";
import type { Lang } from "../i18n/runtime";
import { NOTO_SANS_BOLD_B64, NOTO_SANS_REGULAR_B64 } from "./font";
import { type MeasurementGroup, dayLabel, dayOf, num, rounded, signed } from "./model";
import type { Words } from "./words";

export type Doc = jsPDF;
export type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const INK: Rgb = [10, 12, 16];
const INK_2: Rgb = [24, 27, 34];
export const BRASS: Rgb = [196, 155, 61];
const BRASS_SOFT: Rgb = [214, 191, 140];
const PAPER: Rgb = [247, 248, 250];
const PAPER_BORDER: Rgb = [230, 232, 236];
const SHADOW: Rgb = [214, 216, 222];
export const MUTED: Rgb = [120, 126, 138];
export const TEXT: Rgb = [26, 28, 34];
export const HAIRLINE: Rgb = [225, 227, 232];
export const ZEBRA: Rgb = [248, 249, 251];
// For small print, darkened to be read on paper: the app's own are made for a
// black screen and measure under 2:1 here.
const DOWN: Rgb = [23, 135, 190];
const UP: Rgb = [176, 116, 8];
const HARD: Rgb = [200, 40, 72];
const EASY: Rgb = [70, 120, 28];

/** The cards on top, in the app's colours (style.css's --c-*). */
export const CARD_COLORS = {
  calories: [255, 107, 74],
  protein: [51, 214, 166],
  water: [79, 195, 247],
  weight: [140, 158, 255],
  workouts: [139, 195, 74],
  streak: [255, 194, 75],
} satisfies Record<string, Rgb>;
export type Card = keyof typeof CARD_COLORS;

/** One colour per table, shared with its card where it has one. */
export const SECTION_COLORS = {
  food: CARD_COLORS.calories,
  summary: CARD_COLORS.streak,
  weight: CARD_COLORS.weight,
  measurements: CARD_COLORS.water,
  workouts: CARD_COLORS.workouts,
} satisfies Record<string, Rgb>;
export type Section = keyof typeof SECTION_COLORS;
/** The rows that start a group: the table's colour, at a tenth. */
export const GROUP_FILL = {
  food: [248, 236, 232],
  measurements: [230, 243, 250],
  workouts: [236, 238, 242],
} satisfies Record<string, Rgb>;

const SOURCE_COLORS: Record<string, Rgb> = { ai: CARD_COLORS.weight, manual: MUTED, saved_meal: CARD_COLORS.protein };

export const SIDE = 14;
export const CELL_PADDING = 2.8;
export const FONT = "NotoSans";
type Icon = Card | Section;

/** jsPDF's own fonts have no ș, ț or ă. Per document, not once. */
export function embedFont(doc: Doc): void {
  doc.addFileToVFS("NotoSans-Regular.ttf", NOTO_SANS_REGULAR_B64);
  doc.addFont("NotoSans-Regular.ttf", FONT, "normal");
  doc.addFileToVFS("NotoSans-Bold.ttf", NOTO_SANS_BOLD_B64);
  doc.addFont("NotoSans-Bold.ttf", FONT, "bold");
  doc.setFont(FONT, "normal");
}

/** Sets the pen for text. Widths are measured with whatever is set, so this
 *  comes before getTextWidth() too. */
export function write(doc: Doc, size: number, color: Rgb = TEXT, weight: "normal" | "bold" = "normal"): void {
  doc.setFont(FONT, weight);
  doc.setFontSize(size);
  doc.setTextColor(...color);
}

export const pageWidth = (doc: Doc): number => doc.internal.pageSize.getWidth();
export const pageHeight = (doc: Doc): number => doc.internal.pageSize.getHeight();

// Each was drawn, looked at in its circle and redone until it read as itself:
// two dots and a line made a face, a symmetric flame a drop of water.
export function drawIcon(doc: Doc, icon: Icon, cx: number, cy: number, fg: Rgb = WHITE): void {
  doc.setDrawColor(...fg);
  doc.setFillColor(...fg);
  const s = 1.9;
  switch (icon) {
    case "food": {
      // A simple fork: three tines merging into one handle line.
      doc.setLineWidth(0.45);
      [-0.85, 0, 0.85].forEach((dx) => doc.line(cx + dx, cy - s, cx + dx, cy + s * 0.15));
      doc.line(cx - 0.85, cy + s * 0.15, cx + 0.85, cy + s * 0.15);
      doc.line(cx, cy + s * 0.15, cx, cy + s);
      break;
    }
    case "summary": {
      // A tiny bar chart: three bars of increasing height.
      doc.rect(cx - s * 0.95, cy + s * 0.15, s * 0.5, s * 0.65, "F");
      doc.rect(cx - s * 0.2, cy - s * 0.45, s * 0.5, s * 1.25, "F");
      doc.rect(cx + s * 0.55, cy - s * 0.95, s * 0.5, s * 1.75, "F");
      break;
    }
    case "weight": {
      // An upward trend arrow.
      doc.setLineWidth(0.55);
      doc.line(cx - s, cy + s * 0.8, cx + s * 0.9, cy - s * 0.7);
      doc.line(cx + s * 0.9, cy - s * 0.7, cx + s * 0.15, cy - s * 0.7);
      doc.line(cx + s * 0.9, cy - s * 0.7, cx + s * 0.9, cy + s * 0.05);
      break;
    }
    case "measurements": {
      // A ruler: an outlined rectangle with a few tick marks.
      doc.setLineWidth(0.4);
      doc.rect(cx - s, cy - s * 0.55, s * 2, s * 1.1, "S");
      [-0.62, -0.2, 0.22, 0.64].forEach((dx) => doc.line(cx + dx * s, cy - s * 0.55, cx + dx * s, cy - s * 0.05));
      break;
    }
    case "workouts": {
      // A barbell in cross-section: a thick bar through two tall plates —
      // not two dots + a thin line, which read as a face at badge scale.
      doc.setLineWidth(0.85);
      doc.line(cx - s * 0.55, cy, cx + s * 0.55, cy);
      doc.roundedRect(cx - s * 1.2, cy - s * 0.8, s * 0.55, s * 1.6, 0.3, 0.3, "F");
      doc.roundedRect(cx + s * 0.65, cy - s * 0.8, s * 0.55, s * 1.6, 0.3, 0.3, "F");
      break;
    }
    case "calories": {
      // A flame: an asymmetric main tongue + a smaller counter-tilted wisp
      // merged into one silhouette, deliberately not a symmetric
      // triangle+circle (that reads as a droplet — see "water" below).
      doc.circle(cx - s * 0.06, cy + s * 0.42, s * 0.6, "F");
      doc.triangle(cx + s * 0.32, cy - s * 1.15, cx - s * 0.6, cy + s * 0.4, cx + s * 0.5, cy + s * 0.4, "F");
      doc.triangle(cx - s * 0.42, cy - s * 0.15, cx - s * 0.05, cy + s * 0.55, cx - s * 0.62, cy + s * 0.5, "F");
      break;
    }
    case "protein": {
      // A bolt: a steep zigzag, wider strokes than a hairline so it
      // survives at badge scale instead of collapsing into a smudge.
      doc.triangle(cx + s * 0.5, cy - s * 1.05, cx - s * 0.75, cy + s * 0.1, cx + s * 0.02, cy + s * 0.1, "F");
      doc.triangle(cx + s * 0.02, cy + s * 0.1, cx - s * 0.5, cy + s * 1.05, cx + s * 0.75, cy - s * 0.1, "F");
      break;
    }
    case "water": {
      // A droplet: triangle top + circle bottom, symmetric on purpose (the
      // one shape here that SHOULD read as calm/liquid rather than dynamic).
      doc.triangle(cx, cy - s * 1.05, cx - s * 0.6, cy + s * 0.1, cx + s * 0.6, cy + s * 0.1, "F");
      doc.circle(cx, cy + s * 0.32, s * 0.6, "F");
      break;
    }
    case "streak": {
      // A small pennant flag on a pole.
      doc.setLineWidth(0.45);
      doc.line(cx - s * 0.75, cy - s, cx - s * 0.75, cy + s);
      doc.triangle(cx - s * 0.75, cy - s * 0.9, cx - s * 0.75, cy - s * 0.05, cx + s * 0.85, cy - s * 0.48, "F");
      break;
    }
  }
}

/** A ringed circle with its icon, the title, how much is in it, and a rule. */
export function drawSectionHeader(doc: Doc, section: Section, title: string, count: string, y: number): void {
  const radius = 3.6;
  const color = SECTION_COLORS[section];
  const [cx, cy] = [SIDE + radius, y - 2.4];
  doc.setDrawColor(...color);
  doc.setLineWidth(0.5);
  doc.circle(cx, cy, radius, "S");
  doc.setFillColor(...color);
  doc.circle(cx, cy, radius * 0.65, "F");
  drawIcon(doc, section, cx, cy);
  write(doc, 11.5, TEXT, "bold");
  doc.text(title, SIDE + radius * 2 + 4, y);
  write(doc, 8.2, MUTED);
  doc.text(count, pageWidth(doc) - SIDE, y, { align: "right" });
  doc.setDrawColor(...HAIRLINE);
  doc.setLineWidth(0.25);
  doc.line(SIDE, y + 2.6, pageWidth(doc) - SIDE, y + 2.6);
}

export interface CardContent {
  card: Card;
  label: string;
  value: string;
  sub?: string;
  /** Of the target, 0 to 1: a bar instead of `sub`. */
  progress?: number;
}

const CARD_H = 27;
const CARD_GAP = 5;

function drawCard(doc: Doc, { card, label, value, sub, progress }: CardContent, x: number, y: number, w: number): void {
  const color = CARD_COLORS[card];
  doc.setFillColor(...SHADOW);
  doc.roundedRect(x + 0.6, y + 0.9, w, CARD_H, 2.6, 2.6, "F");
  doc.setFillColor(...PAPER);
  doc.setDrawColor(...PAPER_BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, CARD_H, 2.6, 2.6, "FD");
  doc.setFillColor(...color);
  doc.circle(x + 8.5, y + 8.6, 4.4, "F");
  drawIcon(doc, card, x + 8.5, y + 8.6);
  write(doc, 13.5, TEXT, "bold");
  doc.text(value, x + 16, y + 10.6);
  write(doc, 7.4, MUTED);
  doc.text(label.toUpperCase(), x + 16, y + 15.4, { charSpace: 0.4 });
  if (progress !== undefined) {
    const barW = w - 17;
    doc.setFillColor(...PAPER_BORDER);
    doc.roundedRect(x + 8.5, y + 19.4, barW, 1.7, 0.85, 0.85, "F");
    doc.setFillColor(...color);
    doc.roundedRect(x + 8.5, y + 19.4, barW * Math.min(1, Math.max(0.04, progress)), 1.7, 0.85, 0.85, "F");
  } else if (sub) {
    write(doc, 7.8, color);
    doc.text(sub, x + 8.5, y + 21.8);
  }
}

/** Three to a row. Returns where the next thing starts. */
export function drawCards(doc: Doc, y: number, cards: readonly CardContent[]): number {
  const w = (pageWidth(doc) - SIDE * 2 - CARD_GAP * 2) / 3;
  cards.forEach((card, i) => {
    drawCard(doc, card, SIDE + (i % 3) * (w + CARD_GAP), y + Math.floor(i / 3) * (CARD_H + CARD_GAP), w);
  });
  return y + Math.ceil(cards.length / 3) * (CARD_H + CARD_GAP) + 6;
}

/** The dark band on top: brand, title, when it was made, and what it covers. */
export function drawCover(doc: Doc, title: string, eyebrow: string, made: string, chips: readonly string[]): number {
  const [w, h, steps] = [pageWidth(doc), 46, 32];
  // jsPDF has no gradient: thin strips, each a little lighter.
  for (let i = 0; i < steps; i++) {
    const at = (channel: 0 | 1 | 2) => Math.round(INK[channel] + ((INK_2[channel] - INK[channel]) * i) / (steps - 1));
    doc.setFillColor(at(0), at(1), at(2));
    doc.rect(0, (h * i) / steps, w, h / steps + 0.5, "F");
  }
  doc.setFillColor(...BRASS);
  doc.rect(0, h - 0.9, w, 0.9, "F");

  const [cx, cy] = [SIDE + 5.2, 13.5];
  doc.setDrawColor(...BRASS);
  doc.setLineWidth(0.5);
  doc.circle(cx, cy, 5.2, "S");
  doc.setFillColor(...BRASS);
  doc.circle(cx, cy, 3.2, "F");
  drawIcon(doc, "workouts", cx, cy, INK);

  write(doc, 8.4, BRASS_SOFT);
  doc.text("IRON LOG", cx + 9, cy - 1.3, { charSpace: 1.1 });
  write(doc, 19, WHITE, "bold");
  doc.text(title, cx + 9, cy + 5.6);
  write(doc, 7.6, BRASS_SOFT);
  // jsPDF aligns right without counting the extra space between letters.
  const spacing = 1;
  doc.text(eyebrow, w - SIDE - doc.getTextWidth(eyebrow) - spacing * (eyebrow.length - 1), 10.5, { charSpace: spacing });
  write(doc, 9, [210, 213, 222]);
  doc.text(made, w - SIDE, 16, { align: "right" });

  let x = SIDE;
  write(doc, 8.4, [224, 226, 232]);
  for (const chip of chips) {
    const chipW = doc.getTextWidth(chip) + 9;
    doc.setFillColor(...INK_2);
    doc.roundedRect(x, h - 10, chipW, 7, 3.5, 3.5, "F");
    doc.text(chip, x + chipW / 2, h - 5.2, { align: "center" });
    x += chipW + 4;
  }
  return h + 14;
}

export function drawFooters(doc: Doc, w: Words): void {
  const pages = doc.getNumberOfPages();
  const y = pageHeight(doc);
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...BRASS);
    doc.setLineWidth(0.5);
    doc.line(SIDE, y - 13, pageWidth(doc) - SIDE, y - 13);
    write(doc, 8, MUTED);
    doc.text("IRON LOG", SIDE, y - 8, { charSpace: 0.6 });
    doc.text(w.page(i, pages), pageWidth(doc) - SIDE, y - 8, { align: "right" });
  }
}

/** The text, or as much of it as fits, with the pen already set. */
function fitted(doc: Doc, text: string, maxW: number): string {
  if (doc.getTextWidth(text) <= maxW) return text;
  let out = text;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxW) out = out.slice(0, -1);
  return `${out}…`;
}

/** A cell autoTable has laid out, to draw in. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the widest source badge needs: autoTable cannot measure a cell whose
 *  text is drawn by hand. */
export function sourceColumnWidth(doc: Doc, w: Words): number {
  write(doc, 7, WHITE, "bold");
  return Math.max(...Object.values(w.source).map((label) => doc.getTextWidth(label))) + 6 + CELL_PADDING * 2;
}

export function drawSource(doc: Doc, cell: Box, source: string, w: Words): void {
  write(doc, 7, WHITE, "bold");
  const label = fitted(doc, w.source[source] ?? source, cell.width - CELL_PADDING * 2 - 6);
  const badgeW = doc.getTextWidth(label) + 6;
  const [x, y] = [cell.x + CELL_PADDING, cell.y + (cell.height - 5) / 2];
  doc.setFillColor(...(SOURCE_COLORS[source] ?? MUTED));
  doc.roundedRect(x, y, badgeW, 5, 2.5, 2.5, "F");
  doc.text(label, x + badgeW / 2, y + 3.5, { align: "center" });
}

const ARROW_GAP = 3.4;

/** An arrow and a signed number, ending at `right`. The colour says which way,
 *  never whether that is good: a growing arm and a growing waist are the same
 *  sum. Returns its width. */
function drawChange(doc: Doc, value: number, unit: string, right: number, middle: number, lang: Lang, size = 8.4): number {
  const way = Math.sign(rounded(value));
  const color = way === 0 ? MUTED : way < 0 ? DOWN : UP;
  const text = `${signed(value, lang)}${unit ? ` ${unit}` : ""}`;
  write(doc, size, color, "bold");
  doc.text(text, right, middle + 1.1, { align: "right" });
  const textW = doc.getTextWidth(text);
  if (way === 0) return textW;
  const [x, y] = [right - textW - ARROW_GAP, middle - 0.3];
  doc.setFillColor(...color);
  if (way < 0) doc.triangle(x - 1.1, y - 0.9, x + 1.1, y - 0.9, x, y + 1.1, "F");
  else doc.triangle(x - 1.1, y + 1.1, x + 1.1, y + 1.1, x, y - 0.9, "F");
  return textW + ARROW_GAP + 1.1;
}

export function drawChangeCell(doc: Doc, cell: Box, value: number, unit: string, lang: Lang): void {
  drawChange(doc, value, unit, cell.x + cell.width - CELL_PADDING, cell.y + cell.height / 2, lang);
}

/** Effort from 1 to 10, warmer as it climbs. */
export function drawRpe(doc: Doc, cell: Box, rpe: number, lang: Lang): void {
  write(doc, 8, rpe >= 9 ? HARD : rpe >= 7 ? UP : EASY, "bold");
  doc.text(num(rpe, lang, 1), cell.x + cell.width - CELL_PADDING, cell.y + cell.height / 2 + 1.2, { align: "right" });
}

function drawLine(doc: Doc, values: readonly number[], x: number, y: number, w: number, h: number): void {
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const at = (i: number): [number, number] => {
    const share = max === min ? 0.5 : ((values[i] ?? min) - min) / (max - min);
    return [x + (i / (values.length - 1)) * w, y + h - share * h];
  };
  doc.setDrawColor(...SECTION_COLORS.measurements);
  doc.setLineWidth(0.45);
  for (let i = 1; i < values.length; i++) doc.line(...at(i - 1), ...at(i));
  doc.setFillColor(...SECTION_COLORS.measurements);
  doc.circle(...at(values.length - 1), 0.75, "F");
}

/** The row that starts a measurement: its name and since when, and on the
 *  right its line, where it is now and how far it has come. Laid out from the
 *  right, so a long name is what gives way. */
export function drawMeasurementGroup(doc: Doc, cell: Box, group: MeasurementGroup, unitOf: (unit: string) => string, w: Words, lang: Lang): void {
  const middle = cell.y + cell.height / 2;
  doc.setFillColor(...SECTION_COLORS.measurements);
  doc.roundedRect(cell.x + 1.6, cell.y + 1.6, 1.3, cell.height - 3.2, 0.65, 0.65, "F");
  const left = cell.x + 6;
  let right = cell.x + cell.width - 3.5;
  const unit = unitOf(group.latest.unit);

  if (group.change !== null) {
    write(doc, 8, TEXT, "bold");
    const arrow = rounded(group.change) === 0 ? 0 : ARROW_GAP + 2.2;
    const pillW = doc.getTextWidth(`${signed(group.change, lang)} ${unit}`) + arrow + 6;
    doc.setFillColor(...WHITE);
    doc.roundedRect(right - pillW, middle - 3, pillW, 6, 3, 3, "F");
    drawChange(doc, group.change, unit, right - 3, middle, lang, 8);
    right -= pillW + 3;
  }

  const latest = `${num(group.latest.value, lang, 1, 1)} ${unit}`;
  write(doc, 9.2, TEXT, "bold");
  doc.text(latest, right, middle + 1.2, { align: "right" });
  right -= doc.getTextWidth(latest) + 5;

  // Two readings are a step, not a line.
  if (group.sameUnit && group.entries.length >= 3) {
    const lineW = Math.min(46, Math.max(24, cell.width * 0.16));
    drawLine(
      doc,
      group.entries.map((m) => m.value),
      right - lineW,
      middle - 3,
      lineW,
      6,
    );
    right -= lineW + 6;
  }

  const n = group.entries.length;
  const about = n === 1 ? w.firstReading : `${w.readings(n)} · ${w.since} ${dayLabel(dayOf(group.first.logged_at), lang)}`;
  write(doc, 7.6, MUTED);
  const aboutW = doc.getTextWidth(about) + 4;
  const room = right - left;
  // Dropped rather than cut short: half of it says nothing.
  const withAbout = room - aboutW >= 26;
  write(doc, 9.2, TEXT, "bold");
  const name = fitted(doc, group.name, withAbout ? room - aboutW : room);
  doc.text(name, left, middle + 1.2);
  if (!withAbout) return;
  const nameW = doc.getTextWidth(name);
  write(doc, 7.6, MUTED);
  doc.text(about, left + nameW + 4, middle + 1.1);
}
