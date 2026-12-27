// What the home screen needs, asked for as soon as index.html arrives.
// Its React parts are loaded with import(), so that
// main.js starts without them, and the browser only learnt of them once
// main.js had arrived and run: React itself was the last of 59 files to come
// in before the first screen. Named in the page, they come in beside it.
//
// The two servers it talks to are named as well: finding one, and agreeing on
// a secure connection, takes several trips on a phone line, and can be done
// while the code is still on its way.

/** main.ts, and the modules it imports to draw the first screen, by the end of
 *  their path. The words are not here: which language is not known yet. */
const FIRST_SCREEN = ["/src/main.ts", "/src/react/island.tsx", "/src/shell/mountShell.tsx", "/src/dashboard/mount.tsx"];

/**
 * The files `modules` end up in, with everything they import.
 * @param {Record<string, { type: string, fileName: string, moduleIds?: string[], imports?: string[] }>} bundle
 * @param {string[]} modules
 * @returns {string[]}
 */
export function filesFor(bundle, modules) {
  const chunks = Object.values(bundle).filter((file) => file.type === "chunk");
  /** @type {Set<string>} */
  const files = new Set();
  /** @param {string} name */
  const add = (name) => {
    if (files.has(name)) return;
    const chunk = chunks.find((c) => c.fileName === name);
    if (!chunk) return;
    files.add(name);
    for (const next of chunk.imports ?? []) add(next);
  };
  for (const module of modules) {
    const chunk = chunks.find((c) => c.moduleIds?.some((id) => id.replaceAll("\\", "/").endsWith(module)));
    if (!chunk) throw new Error(`first-screen: no built file has ${module}. Was it renamed?`);
    add(chunk.fileName);
  }
  return [...files];
}

/**
 * The Vite plugin. `servers`: the origins index.html's app talks to.
 * @param {{ servers: string[] }} options
 * @returns {import("vite").Plugin}
 */
export function firstScreenPlugin({ servers }) {
  return {
    name: "first-screen",
    transformIndexHtml: {
      order: "post",
      handler(html, { filename, bundle }) {
        if (!/[\\/]index\.html$/.test(filename) || !html.includes('id="hero-root"')) return;
        const links = servers.map((href) => ({ rel: "preconnect", crossorigin: "", href }));
        const files = bundle ? filesFor(/** @type {Parameters<typeof filesFor>[0]} */ (bundle), FIRST_SCREEN) : [];
        const preloads = files
          .map((file) => `./${file}`)
          .filter((href) => !html.includes(`"${href}"`)) // start.js's own, which Vite has named
          .map((href) => ({ rel: "modulepreload", crossorigin: "", href }));
        return [...links, ...preloads].map((attrs) => ({ tag: "link", attrs, injectTo: /** @type {const} */ ("head") }));
      },
    },
  };
}
