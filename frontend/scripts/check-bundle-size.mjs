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
//
// main.js alone is not the whole download: Rollup splits modules that main
// shares with lazy chunks into their own files, which index.html preloads and
// every visitor fetches anyway. Which side of that line a module lands on
// moves as lazy chunks change (deleting js/settings.js moved ui/db/
// nutritionMath into main.js: +15 kB there, while the JS and CSS actually
// downloaded went down 2.7 kB, three requests fewer).
// So the real first load — index.html plus every script and stylesheet it
// references — has a budget of its own. Baseline 2026-12-02: 261.6 kB before
// that change (253.2 after), so 274 kB is ~5% over the baseline.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url).pathname;
// Lowered in Phase 3.9c, when the build stopped shipping index.html's HTML
// comments (scripts/strip-html-comments.mjs): index.html 3.2 kB, main.js
// 54.5 kB, first load 159.9 kB. Each is now that plus some headroom; the
// 10 kB on index.html is Phase 3.9's own target.
const BUDGETS_KB = {
  "index.html": 10,
  "main.css": 57,
  "main.js": 60,
};
const FIRST_LOAD_BUDGET_KB = 170;

const gzKb = (file) => gzipSync(readFileSync(file)).length / 1024;
const assets = readdirSync(join(dist, "assets"));
const find = (prefix, ext) => assets.find((f) => f.startsWith(`${prefix}-`) && f.endsWith(ext));

const firstLoad = {
  "index.html": join(dist, "index.html"),
  "main.css": find("main", ".css") && join(dist, "assets", find("main", ".css")),
  "main.js": find("main", ".js") && join(dist, "assets", find("main", ".js")),
};

let failed = false;
for (const [name, file] of Object.entries(firstLoad)) {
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
const referenced = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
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
