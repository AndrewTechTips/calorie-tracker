// Drops the HTML comments from the pages Vite builds (UPGRADE_PLAN.md Phase
// 3.9c). index.html's comments are notes for whoever edits it, and they were
// most of the bytes every visitor downloaded before the app could start:
// 17.9 kB gzipped with them, about 3 kB without. They stay in the source.
//
// Text inside <script>, <style>, <textarea> and <pre> is left exactly as it
// is: there "<!--" is content, not a comment.

// One pass, left to right, so whichever starts first wins: a comment that
// mentions "<script>" is still a comment, and a script that holds "<!--" is
// still a script.
const TOKEN = /<!--[\s\S]*?-->|<(script|style|textarea|pre)\b[\s\S]*?<\/\1\s*>/gi;

/**
 * `html` without its comments, and without the blank lines they leave.
 * @param {string} html
 * @returns {string}
 */
export function stripHtmlComments(html) {
  /** @type {string[]} */
  const kept = [];
  const masked = html.replace(TOKEN, (match, /** @type {string | undefined} */ raw) => {
    if (!raw) return "";
    kept.push(match);
    return `\u0000${kept.length - 1}\u0000`;
  });
  const tidy = masked.replace(/[ \t]+$/gm, "").replace(/\n{2,}/g, "\n");
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the marks left above
  return tidy.replace(/\u0000(\d+)\u0000/g, (_, /** @type {string} */ i) => kept[Number(i)] ?? "");
}

/**
 * The Vite plugin: runs on every HTML entry, after Vite's own changes.
 * @returns {import("vite").Plugin}
 */
export function stripHtmlCommentsPlugin() {
  return {
    name: "strip-html-comments",
    transformIndexHtml: { order: "post", handler: stripHtmlComments },
  };
}
