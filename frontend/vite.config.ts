import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { firstScreenPlugin } from "./scripts/first-screen.mjs";
import { stripHtmlCommentsPlugin } from "./scripts/strip-html-comments.mjs";
import { API_BASE_URL, SUPABASE_URL } from "./src/config.ts";

const root = fileURLToPath(new URL(".", import.meta.url));

// Several plain pages (rollupOptions.input), one of them the app. Everything
// Vite emits is named by its content, so a deploy never leaves a browser with
// half of an old version.
type ModuleInfo = (id: string) => { importedIds: readonly string[] } | null;
let mains: Set<string> | null = null;
/** Is it loaded by main.ts at once, by itself or through another? */
function startsWithMain(id: string, info: ModuleInfo): boolean {
  if (!mains) {
    const found = new Set<string>();
    const add = (one: string) => {
      if (found.has(one)) return;
      found.add(one);
      for (const next of info(one)?.importedIds ?? []) add(next);
    };
    const main = resolve(root, "src/main.ts");
    add(main);
    found.delete(main);
    mains = found;
  }
  return mains.has(id);
}

export default defineConfig(({ mode }) => ({
  root,

  // Fast Refresh in dev; the home screen's files are named in index.html; and
  // the pages ship without their HTML comments.
  plugins: [react(), firstScreenPlugin({ servers: [API_BASE_URL, SUPABASE_URL] }), stripHtmlCommentsPlugin()],

  // Relative, not "/" — this app has no fixed deployment domain. A relative
  // base makes every asset URL Vite emits resolve correctly regardless of
  // whether GitHub Pages ends up serving this from a root domain or a
  // project-page subpath (https://user.github.io/repo/) — the same
  // domain-agnostic posture the app's existing relative asset paths
  // (icons/, manifest.json, sw.js) already have today.
  base: "./",

  // Vite's default is already "public", named explicitly so it's obvious
  // this directory is deliberate, not an accident: it holds every static
  // file that must be copied byte-for-byte rather than bundled/hashed —
  // sw.js (a classic, non-module script the service-worker spec requires
  // at a stable, predictable URL — a hashed filename would break every
  // existing installed service worker's update check), manifest.json +
  // icons/ (referenced by exact filename from the OS/browser install
  // flow, not just this app's own HTML), and assets/ (Ollie's backdrop and the
  // profile covers, named in the code as plain strings).
  publicDir: "public",

  // What jsPDF would load to draw HTML, SVG and canvas, which the report never
  // does: see scripts/not-used/package.json. package.json's overrides keep them
  // from being installed; npm 10 leaves those links pointing nowhere, so the
  // build does not depend on them.
  resolve: {
    alias: Object.fromEntries(
      ["canvg", "core-js", "dompurify", "html2canvas"].map((name) => [name, resolve(root, "scripts/not-used/index.js")]),
    ),
  },

  build: {
    outDir: "dist",
    // Vite's production CSS minify step runs through lightningcss with NO
    // browser targets at all unless this is set (verified directly against
    // lightningcss's own transform() API, not guessed): `css.lightningcss`'s
    // own default targets only apply when `css.transformer` is explicitly
    // "lightningcss" (this app still uses Vite's default "postcss"
    // transformer for the dev/non-minify pass), and `build.cssTarget` is
    // what the separate minify step's own `convertTargets()` call reads —
    // with it unset (as it always has been here), that call is handed
    // `undefined` and lightningcss minifies with no target info whatsoever.
    // Without a target, lightningcss treats a hand-written
    // `backdrop-filter` + `-webkit-backdrop-filter` pair (same value, both
    // needed — see .bottom-nav::before in style.css) as one logical
    // property declared twice and silently keeps only whichever of the two
    // was written LAST in the source rule, discarding the other — not a
    // "vendor prefix gets stripped" story, the opposite: it's the STANDARD
    // `backdrop-filter` that was getting dropped from the shipped CSS,
    // since -webkit-backdrop-filter was always the second of the pair in
    // source. That's real, and reproduces on every `npm run build` — it has
    // nothing to do with the dev server (which never minifies, so both
    // properties always reached the browser there) and nothing to do with
    // mobile Safari specifically; it would just as easily have dropped
    // *either* property depending on which was written last. Setting an
    // explicit target here (the same "Baseline Widely Available" browser
    // set Vite itself defaults to for the transformer, so this isn't
    // inventing a new support floor) makes lightningcss fall back to its
    // normal, correct behavior instead: for a browser old enough to still
    // need -webkit-backdrop-filter (Safari/iOS Safari < 18, per
    // lightningcss's own compat table — live-verified against several
    // target versions), it emits BOTH the prefixed and the standard
    // declaration for a plain, single `backdrop-filter` rule, no manual
    // duplication needed in the source CSS at all. See style.css's
    // .bottom-nav::before comment for the other half of this fix (removing
    // the now-redundant hand-written -webkit- line there, since keeping
    // both is exactly what triggered the drop).
    cssTarget: ["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"],
    // Every real HTML entry point in this app — Vite's standard multi-page
    // pattern (each gets its own independent module graph / output
    // bundle). The legal pages' own inline `<script type="module">` blocks
    // and their `src/settings/legalPage.ts` import are picked up automatically as
    // part of each page's own entry, same as index.html's src/start.ts.
    rollupOptions: {
      input: {
        main: resolve(root, "index.html"),
        privacy: resolve(root, "privacy.html"),
        terms: resolve(root, "terms.html"),
        disclaimers: resolve(root, "disclaimers.html"),
        dataDeletion: resolve(root, "data-deletion.html"),
        // The primitive parity harness (e2e/parity.spec.ts). Only in the
        // Playwright build, which writes to dist-e2e/; dist/ never has it.
        ...(mode === "e2e"
          ? {
              parityHarness: resolve(root, "e2e/harness/index.html"),
              sheetHarness: resolve(root, "e2e/harness/sheet.html"),
            }
          : {}),
      },
      output: {
        // "main" is src/main.ts's file; index.html's own is the few lines
        // of src/start.ts.
        entryFileNames: ({ name }) => (name === "main" ? "assets/start-[hash].js" : "assets/[name]-[hash].js"),
        // A chunk of translations is named apart from the code it goes with.
        chunkFileNames: ({ facadeModuleId }) =>
          /\/src\/i18n\/(chunks|core)\//.test(facadeModuleId ?? "") ? "assets/words-[name]-[hash].js" : "assets/[name]-[hash].js",
        codeSplitting: {
          groups: [
            // Apart from the rest, which waits for it (src/start.ts).
            { name: "i18n", test: /\/src\/i18n\/runtime\.ts$/, priority: 3 },
            // These change when we update them, not when the app does.
            { name: "auth", test: /\/node_modules\/@supabase\//, priority: 2 },
            { name: "query", test: /\/node_modules\/(@tanstack|react)\//, priority: 2 },
            // All that main.ts needs to start, in one file: what it shares
            // with the screens would otherwise be some thirty small ones. Not
            // main.ts itself: loading any part of a file runs all of it.
            { name: (id, context) => (startsWithMain(id, (one) => context.getModuleInfo(one)) ? "app" : null), priority: 1 },
          ],
        },
      },
    },
  },

  server: {
    port: 5173,
  },
  preview: {
    port: 5173,
  },
}));
