// Bundle-size budget (UPGRADE_PLAN.md Phase 1.6). Fails the build when the
// first-load payload grows past what it was when the migration started, so
// the React migration has to pay for itself instead of quietly adding weight.
//
// Budgets are gzip sizes of the files every visitor downloads before the app
// can render: the HTML entry, the main stylesheet and the main script. Lazy
// chunks (Progress, Discover, settings, PDF fonts…) are reported but not
// budgeted. Baseline measured 2026-11-15: index.html 86.3 kB, main.css
// 54.0 kB, main.js 96.5 kB — each budget is that plus ~5% headroom.
// Lower a budget whenever a change brings the real size well under it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url).pathname;
const BUDGETS_KB = {
  "index.html": 91,
  "main.css": 57,
  "main.js": 102,
};

const gzKb = (file) => gzipSync(readFileSync(file)).length / 1024;
const assets = readdirSync(join(dist, "assets"));
const find = (prefix, ext) => assets.find((f) => f.startsWith(`${prefix}-`) && f.endsWith(ext));

const firstLoad = {
  "index.html": join(dist, "index.html"),
  "main.css": find("main", ".css") && join(dist, "assets", find("main", ".css")),
  "main.js": find("main", ".js") && join(dist, "assets", find("main", ".js")),
};

let failed = false;
let total = 0;
for (const [name, file] of Object.entries(firstLoad)) {
  if (!file) {
    console.error(`✗ ${name}: not found in dist/ — did the build change its output names?`);
    failed = true;
    continue;
  }
  const kb = gzKb(file);
  total += kb;
  const budget = BUDGETS_KB[name];
  const ok = kb <= budget;
  if (!ok) failed = true;
  console.log(`${ok ? "✓" : "✗"} ${name.padEnd(11)} ${kb.toFixed(1).padStart(6)} kB gz  (budget ${budget} kB)`);
}
console.log(`  first load  ${total.toFixed(1).padStart(6)} kB gz`);

const lazy = assets.filter((f) => f.endsWith(".js") && !f.startsWith("main-"));
const lazyKb = lazy.reduce((sum, f) => sum + gzKb(join(dist, "assets", f)), 0);
console.log(`  lazy chunks ${lazyKb.toFixed(1).padStart(6)} kB gz across ${lazy.length} files (not budgeted)`);

if (failed) {
  console.error("\nBundle budget exceeded. Split the new code into a lazy chunk, or raise the budget in a reviewed change.");
  process.exit(1);
}
