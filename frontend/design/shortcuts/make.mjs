// The pictures beside the shortcuts on the app's icon (public/manifest.json).
// From frontend/: node design/shortcuts/make.mjs
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 192, height: 192 } });
for (const name of ["scan", "water"]) {
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${readFileSync(new URL(`${name}.svg`, import.meta.url))}`);
  await page.screenshot({ path: `public/icons/shortcut-${name}.png` });
}
await browser.close();
