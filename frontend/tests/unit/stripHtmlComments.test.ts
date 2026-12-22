// The build drops HTML comments from the pages (UPGRADE_PLAN.md Phase 3.9c).
import { expect, test } from "vitest";
import { stripHtmlComments } from "../../scripts/strip-html-comments.mjs";

test("comments go, and the blank lines they leave", () => {
  const html = "<body>\n<!-- a note\n   over lines -->\n<div id=\"a\"></div>\n\n<!-- another --> <p>x</p>\n</body>";
  expect(stripHtmlComments(html)).toBe('<body>\n<div id="a"></div>\n <p>x</p>\n</body>');
});

test("text inside script, style, textarea and pre is content", () => {
  const html = '<script type="module">const s = "<!-- not a comment -->";</script>\n<style>/* <!-- */</style>\n<pre><!-- kept --></pre><textarea><!-- kept --></textarea><!-- gone -->';
  expect(stripHtmlComments(html)).toBe('<script type="module">const s = "<!-- not a comment -->";</script>\n<style>/* <!-- */</style>\n<pre><!-- kept --></pre><textarea><!-- kept --></textarea>');
});

test("dashes that are not a comment stay", () => {
  const html = '<p data-x="a--b">Me — you -- them</p>';
  expect(stripHtmlComments(html)).toBe(html);
});

test("the real index.html keeps every element and attribute", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const out = stripHtmlComments(source);
  expect(out).not.toContain("<!--");
  const tags = (s: string) => (s.replace(/<!--[\s\S]*?-->/g, "").match(/<[a-z][^>]*>/gi) ?? []).join("\n");
  expect(tags(out)).toBe(tags(source));
});

test("a comment that mentions a script tag is still only a comment", () => {
  const html = '<!-- loads <script type="module"> below -->\n<div id="a"></div>\n<script src="x.js"></script>';
  expect(stripHtmlComments(html)).toBe('\n<div id="a"></div>\n<script src="x.js"></script>');
});
