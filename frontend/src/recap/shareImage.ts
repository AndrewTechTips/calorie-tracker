// Draws the picture of the week, 1080x1920: a phone's screen, which is what
// stories and statuses are. Always dark, whichever theme the app is in: it is
// seen outside it.
import { getWardrobe } from "../coach/wardrobe";
import { getLocale, t } from "../i18n/runtime";
import type { ShareCard } from "./shareCard";

const W = 1080;
const H = 1920;
const MID = W / 2;
const DISPLAY = '"Space Grotesk", sans-serif';
const BODY = "Inter, sans-serif";
const INK = "#f5f7fa";
const MUTED = "#9aa3b2";
const EMBER = ["#ffb199", "#ff6b4a"] as const;
const GREEN = "#33d6a6";

type Ctx = CanvasRenderingContext2D;

function glow(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(10, 12, 16, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** Centred on `x`, made smaller if it would not fit in `max`. */
function text(ctx: Ctx, words: string, x: number, y: number, { size, weight = 600, family = BODY, color = INK, max = W - 160 }: { size: number; weight?: number; family?: string; color?: string; max?: number }): void {
  const at = (px: number) => `${weight} ${px}px ${family}`;
  ctx.font = at(size);
  const wide = ctx.measureText(words).width;
  if (wide > max) ctx.font = at(Math.floor((size * max) / wide));
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.fillText(words, x, y);
}

function ring(ctx: Ctx, y: number, share: number): void {
  const r = 270;
  ctx.lineWidth = 46;
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
  ctx.beginPath();
  ctx.arc(MID, y, r, 0, Math.PI * 2);
  ctx.stroke();
  const fill = ctx.createLinearGradient(MID - r, y - r, MID + r, y + r);
  fill.addColorStop(0, EMBER[0]);
  fill.addColorStop(1, EMBER[1]);
  ctx.strokeStyle = fill;
  ctx.shadowColor = "rgba(255, 107, 74, 0.45)";
  ctx.shadowBlur = 50;
  ctx.beginPath();
  ctx.arc(MID, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(share, 1));
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function days(ctx: Ctx, week: ShareCard["days"], y: number): void {
  const step = 130;
  const r = 42;
  week.forEach(({ date, state }, i) => {
    const x = MID + (i - (week.length - 1) / 2) * step;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = state === "hit" ? GREEN : state === "logged" ? "rgba(255, 255, 255, 0.16)" : "rgba(255, 255, 255, 0.05)";
    ctx.fill();
    if (state === "hit") {
      ctx.strokeStyle = "#0a0c10";
      ctx.lineWidth = 9;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(x - 17, y + 1);
      ctx.lineTo(x - 4, y + 14);
      ctx.lineTo(x + 18, y - 13);
      ctx.stroke();
    }
    text(ctx, new Date(`${date}T00:00:00`).toLocaleDateString(getLocale(), { weekday: "narrow" }), x, y + 98, { size: 34, color: MUTED });
  });
}

function facts(ctx: Ctx, list: ShareCard["facts"], y: number): void {
  const gap = 28;
  const width = list.length === 1 ? 460 : (W - 160 - gap * (list.length - 1)) / list.length;
  const left = MID - (list.length * width + (list.length - 1) * gap) / 2;
  list.forEach(({ label, value }, i) => {
    const x = left + i * (width + gap);
    ctx.beginPath();
    ctx.roundRect(x, y, width, 176, 36);
    ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
    ctx.fill();
    text(ctx, value, x + width / 2, y + 88, { size: 68, weight: 700, family: DISPLAY, max: width - 48 });
    text(ctx, t(label), x + width / 2, y + 138, { size: 32, color: MUTED, max: width - 40 });
  });
}

/** Happy and in his clothes, from the same drawings as everywhere (index.html's
 *  #ollie-2d and #wear-). With room around him, for a hat or a balloon. */
async function ollie(ctx: Ctx, x: number, y: number, height: number): Promise<void> {
  const drawing = (id: string) => document.getElementById(id)?.innerHTML ?? "";
  const part = (id: string) => drawing(`ollie-2d${id}`);
  const { head, face, body, hand } = getWardrobe().worn;
  const cape = body === "cape";
  const clothes = [body && (cape ? "cape-collar" : body), face, head, hand].map((id) => (id ? drawing(`wear-${id}`) : "")).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="768" viewBox="-20 -32 160 192">${cape ? drawing("wear-cape") : ""}${part("-wing-l")}${part("-wing-r")}${part("")}${part("-eyes-happy")}${clothes}</svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  const unit = height / 152;
  ctx.drawImage(image, x - 20 * unit, y - 32 * unit, 160 * unit, 192 * unit);
}

export async function drawShareImage(card: ShareCard, dates: string): Promise<File> {
  // Asked for by name: a canvas does not wait for a font.
  const sample = `${t("recap.shareTitle")}${dates}0123456789/`;
  await Promise.all([document.fonts.load(`700 10px ${DISPLAY}`, sample), document.fonts.load(`600 10px ${BODY}`, sample)]);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d") as Ctx;
  ctx.fillStyle = "#0a0c10";
  ctx.fillRect(0, 0, W, H);
  glow(ctx, MID, 740, 760, "rgba(255, 107, 74, 0.2)");
  glow(ctx, 120, 1820, 700, "rgba(51, 214, 166, 0.13)");

  text(ctx, t("recap.shareTitle"), MID, 236, { size: 92, weight: 700, family: DISPLAY });
  text(ctx, dates, MID, 310, { size: 42, color: MUTED });

  ring(ctx, 720, card.of ? card.value / card.of : 1);
  text(ctx, card.of ? `${card.value}/${card.of}` : String(card.value), MID, 756, { size: 190, weight: 700, family: DISPLAY, max: 400 });
  text(ctx, t(card.label), MID, 856, { size: 44, color: MUTED, max: 380 });

  days(ctx, card.days, 1150);
  if (card.facts.length) facts(ctx, card.facts, 1330);

  await ollie(ctx, 300, 1590, 230);
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = `700 76px ${DISPLAY}`;
  ctx.fillText("Iron Log", 520, 1734);

  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("no picture");
  return new File([blob], "iron-log.png", { type: "image/png" });
}
