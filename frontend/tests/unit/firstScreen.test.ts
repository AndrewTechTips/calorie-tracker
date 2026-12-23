// index.html names the home screen's files, so they arrive beside main.js
// rather than after it (UPGRADE_PLAN.md 6.5).
import { expect, test } from "vitest";
import { filesFor, firstScreenPlugin } from "../../scripts/first-screen.mjs";

const chunk = (fileName: string, moduleIds: string[], imports: string[] = []) => ({ type: "chunk", fileName, moduleIds, imports });
const bundle = {
  a: chunk("assets/island.js", ["/app/src/react/island.tsx"], ["assets/react.js"]),
  b: chunk("assets/react.js", ["/app/node_modules/react/index.js"]),
  c: chunk("assets/shell.js", ["/app/src/shell/Header.tsx", "/app/src/shell/mountShell.tsx"], ["assets/island.js", "assets/main.js"]),
  d: chunk("assets/mount.js", ["/app/src/dashboard/mount.tsx"], ["assets/island.js", "assets/journal.js"]),
  e: chunk("assets/journal.js", ["/app/src/dashboard/JournalList.tsx"]),
  f: chunk("assets/main.js", ["/app/src/main.ts"]),
  g: chunk("assets/train.js", ["/app/src/train/mount.tsx"]),
  h: { type: "asset", fileName: "assets/x.css" },
};

test("a module's file comes with everything it imports, each once", () => {
  expect(filesFor(bundle, ["/src/dashboard/mount.tsx"])).toEqual(["assets/mount.js", "assets/island.js", "assets/react.js", "assets/journal.js"]);
});

test("the right mount.tsx: a file of the same name elsewhere is not it", () => {
  expect(filesFor(bundle, ["/src/dashboard/mount.tsx"])).not.toContain("assets/train.js");
});

test("a module that was renamed fails the build instead of being dropped", () => {
  expect(() => filesFor(bundle, ["/src/dashboard/gone.tsx"])).toThrow(/gone\.tsx/);
});

type Handler = (html: string, ctx: { filename: string; bundle?: typeof bundle }) => { attrs: Record<string, string> }[] | undefined;
const { handler } = firstScreenPlugin({ servers: ["https://api.example"] }).transformIndexHtml as unknown as { handler: Handler };
const page = '<link rel="modulepreload" href="./assets/main.js"><div id="hero-root"></div>';

test("the app's page gets its servers and files, without what it already names", () => {
  const tags = handler(page, { filename: "/app/index.html", bundle })?.map((tag) => `${tag.attrs.rel} ${tag.attrs.href}`);
  expect(tags).toEqual([
    "preconnect https://api.example",
    "modulepreload ./assets/island.js",
    "modulepreload ./assets/react.js",
    "modulepreload ./assets/shell.js",
    "modulepreload ./assets/mount.js",
    "modulepreload ./assets/journal.js",
  ]);
});

test("the legal pages and the test harness get nothing", () => {
  expect(handler("<p>Privacy</p>", { filename: "/app/privacy.html", bundle })).toBeUndefined();
  expect(handler("<p>Harness</p>", { filename: "/app/e2e/harness/index.html", bundle })).toBeUndefined();
});

test("on the dev server there are no files to name yet", () => {
  expect(handler(page, { filename: "/app/index.html" })?.map((tag) => tag.attrs.rel)).toEqual(["preconnect"]);
});
