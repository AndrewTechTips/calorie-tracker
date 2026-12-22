// Bundle-size budget: fails the build when what every visitor downloads before
// the app can start grows past it. Lazy chunks are printed, not budgeted.
//
// main.js alone is not the whole download: modules it shares with lazy chunks
// are files of their own, which index.html preloads, and which side of that
// line one lands on moves as chunks change. Hence a budget for index.html plus
// everything it references. Lower a budget when the real size drops well under
// it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url).pathname;
// Gzip kB.
const BUDGETS_KB = {
  "index.html": 10,
  "main.css": 57,
  "main.js": 60,
};
const FIRST_LOAD_BUDGET_KB = 170;

/** @param {string} file */
const gzKb = (file) => gzipSync(readFileSync(file)).length / 1024;
const assets = readdirSync(join(dist, "assets"));
/** @param {string} ext */
const main = (ext) => {
  const name = assets.find((f) => f.startsWith("main-") && f.endsWith(ext));
  return name && join(dist, "assets", name);
};

const firstLoad = {
  "index.html": join(dist, "index.html"),
  "main.css": main(".css"),
  "main.js": main(".js"),
};

let failed = false;
for (const name of /** @type {(keyof typeof BUDGETS_KB)[]} */ (Object.keys(BUDGETS_KB))) {
  const file = firstLoad[name];
  if (!file) {
    console.error(`✗ ${name}: not found in dist/ — did the build change its output names?`);
    failed = true;
    continue;
  }
  const kb = gzKb(file);
  const budget = BUDGETS_KB[name];
  const ok = kb <= budget;
  if (!ok) failed = true;
  console.log(`${ok ? "✓" : "✗"} ${name.padEnd(11)} ${kb.toFixed(1).padStart(6)} kB gz  (budget ${budget} kB)`);
}
const html = readFileSync(join(dist, "index.html"), "utf8");
const referenced = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1] ?? "");
const fetched = [...new Set(referenced)];
const realKb = gzKb(join(dist, "index.html")) + fetched.reduce((sum, f) => sum + gzKb(join(dist, f)), 0);
const realOk = realKb <= FIRST_LOAD_BUDGET_KB;
if (!realOk) failed = true;
console.log(
  `${realOk ? "✓" : "✗"} first load  ${realKb.toFixed(1).padStart(6)} kB gz  (budget ${FIRST_LOAD_BUDGET_KB} kB; index.html + ${fetched.length} files it loads)`,
);
const lazy = assets.filter((f) => f.endsWith(".js") && !fetched.includes(`assets/${f}`));
const lazyKb = lazy.reduce((sum, f) => sum + gzKb(join(dist, "assets", f)), 0);
console.log(`  lazy chunks ${lazyKb.toFixed(1).padStart(6)} kB gz across ${lazy.length} files (not budgeted)`);

if (failed) {
  console.error("\nBundle budget exceeded. Split the new code into a lazy chunk, or raise the budget in a reviewed change.");
  process.exit(1);
}
