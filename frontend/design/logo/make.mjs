// Draws every icon of the app from src/components/logoShapes.ts.
//
//     node design/logo/make.mjs        (from frontend/)
//
//   icon-48               the browser tab
//   icon-192, icon-512    rounded, for places that show an icon as it is
//   icon-maskable-512     to the edges: Android cuts its own shape out of it
//   icon-apple-180        to the edges: iOS rounds it, and paints holes black
//   icon-mono-512         the outline alone, for Android's themed icons
//   icon-badge-96         the same, for the status bar
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { LOGO_GROUND, LOGO_SHAPES } from "../../src/components/logoShapes.ts";

const out = new URL("../../public/icons/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const face = LOGO_SHAPES.map((s) =>
  "path" in s ? `<path d="${s.path}" fill="${s.fill}"/>` : `<ellipse cx="${s.x}" cy="${s.y}" rx="${s.rx}" ry="${s.ry}" fill="${s.fill}"/>`,
).join("");
const full = (/** @type {number} */ radius) =>
  `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${LOGO_GROUND[0]}"/><stop offset="1" stop-color="${LOGO_GROUND[1]}"/></linearGradient><clipPath id="c"><rect width="512" height="512" rx="${radius}"/></clipPath></defs><g clip-path="url(#c)"><rect width="512" height="512" fill="url(#g)"/>${face}</g>`;

// One colour, so the face is a shape with holes in it: a whole head, because
// one that runs off the bottom edge reads as a box. `scale`: how much of the
// square it takes.
const mono = (/** @type {number} */ scale) =>
  `<mask id="m"><rect width="512" height="512" fill="#fff"/><circle cx="174" cy="282" r="84"/><circle cx="338" cy="282" r="84"/><circle cx="189" cy="288" r="45" fill="#fff"/><circle cx="323" cy="288" r="45" fill="#fff"/><path d="M256 342Q294 348 294 364Q286 398 256 414Q226 398 218 364Q218 348 256 342Z"/></mask><g transform="translate(256 256) scale(${scale}) translate(-256 -268)"><path mask="url(#m)" fill="#fff" d="M84 62C132 110 194 120 256 120C318 120 380 110 428 62C458 132 464 200 460 266C454 396 366 474 256 474C146 474 58 396 52 266C48 200 54 132 84 62Z"/></g>`;

const icons = [
  ["icon-48", 48, full(114)],
  ["icon-192", 192, full(114)],
  ["icon-512", 512, full(114)],
  ["icon-maskable-512", 512, full(0)],
  ["icon-apple-180", 180, full(0)],
  ["icon-mono-512", 512, mono(0.78)],
  ["icon-badge-96", 96, mono(1.1)],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, drawing] of icons) {
  await page.setViewportSize({ width: Number(size), height: Number(size) });
  await page.setContent(`<style>*{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">${drawing}</svg>`);
  writeFileSync(`${out}${name}.png`, await page.screenshot({ omitBackground: true }));
  console.log(name);
}
await browser.close();
