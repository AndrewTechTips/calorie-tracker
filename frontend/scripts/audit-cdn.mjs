// Known vulnerabilities in what the pages load from a CDN. `npm audit` only
// sees package.json: jsPDF 3.0.1 sat on the CDN with eleven, two of them
// critical, and nothing said so. Same bar as the audit beside it in CI: high.
//
//   npm run audit:cdn
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const LOADED = /https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[\w.-]+\/)?[\w.-]+)(?:@([\w.-]+))?/g;

const files = [
  ...readdirSync(root).filter((f) => f.endsWith(".html")),
  ...readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => join("src", f)),
];
/** @type {Record<string, string[]>} */
const wanted = {};
for (const file of files) {
  for (const [, name = "", version] of readFileSync(join(root, file), "utf8").matchAll(LOADED)) {
    if (!version || !/^\d+\.\d+\.\d+/.test(version)) {
      console.error(`✗ ${file} loads ${name} without an exact version`);
      process.exit(1);
    }
    wanted[name] = [...new Set([...(wanted[name] ?? []), version])];
  }
}
if (!Object.keys(wanted).length) {
  console.log("✓ Nothing is loaded from the CDN");
  process.exit(0);
}

const answer = await fetch("https://registry.npmjs.org/-/npm/v1/security/advisories/bulk", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(wanted),
  signal: AbortSignal.timeout(30_000),
});
if (!answer.ok) throw new Error(`The npm registry answered ${answer.status}`);
/** @type {Record<string, { severity: string, title: string, url: string }[]>} */
const advisories = await answer.json();

let failed = false;
for (const [name, versions] of Object.entries(wanted)) {
  const found = advisories[name] ?? [];
  const serious = found.some((a) => a.severity === "high" || a.severity === "critical");
  failed ||= serious;
  console.log(`${serious ? "✗" : "✓"} ${name}@${versions.join(", ")}: ${found.length} known`);
  for (const a of found) console.log(`    ${a.severity}: ${a.title} ${a.url}`);
}
if (failed) process.exit(1);
