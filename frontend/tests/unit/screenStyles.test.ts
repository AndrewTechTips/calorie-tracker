// Every screen but the home one is loaded through styled() (UPGRADE_PLAN.md
// 6.6): without it, a screen opened first would be drawn with no styles.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { expect, test } from "vitest";

const SRC = resolve(__dirname, "../../src");
// The home screen itself: its styles are in style.css.
const HOME = new Set(["dashboard/mount.tsx", "shell/mountShell.tsx"]);

const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".d.ts"));
const code = (file: string) => readFileSync(join(SRC, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
function target(from: string, spec: string): string | null {
  const path = resolve(SRC, dirname(from), spec);
  const found = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((e) => path + e).find((f) => /\.tsx?$/.test(f) && existsSync(f));
  return found ? relative(SRC, found) : null;
}
/** Whether loading `file` brings a component with it. */
function draws(file: string, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  if (file.endsWith(".tsx")) return true;
  return [...code(file).matchAll(/^(?:import|export) (?!type)[^;]*?from "(\.[^"]+)"/gm)].some((m) => {
    const next = target(file, m[1] ?? "");
    return next !== null && draws(next, seen);
  });
}

test("no screen is loaded without its styles", () => {
  const bare: string[] = [];
  let through = 0;
  for (const file of files) {
    for (const m of code(file).matchAll(/(styled\(|typeof )?import\("(\.[^"]+)"\)(\.[A-Z])?/g)) {
      if (m[1] === "typeof " || m[3]) continue; // a type
      const to = target(file, m[2] ?? "");
      if (m[1]) through++;
      else if (to && !HOME.has(to) && draws(to)) bare.push(`${file} -> ${to}`);
    }
  }
  expect(bare).toEqual([]);
  expect(through).toBeGreaterThan(15);
});
