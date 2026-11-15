// Translation integrity (Phase 0.8). Runs with Node's built-in test runner —
// `npm test` — so it adds no dependency.
//
// i18n.js already checks en/ro key parity at runtime, but only as a
// console.error in a browser nobody is watching, and t() then falls back to
// English (or to the raw key) without complaint. These tests turn the same
// drift into a failed build:
//   1. every dictionary — the core one and each lazy chunk — has the same
//      keys in both languages;
//   2. both languages use the same {{placeholders}} for a given key, so a
//      translated string can never show a literal "{{count}}";
//   3. every key the app actually asks for (a literal t("…") in the JS, a
//      data-i18n* attribute in the HTML) exists in both languages.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const chunkDir = join(root, "js", "i18n-chunks");

// i18n.js reads the saved language at import time and touches the document
// when the language changes. Only what it actually uses is stubbed.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.document = { documentElement: {}, querySelectorAll: () => [] };
// Node defines `navigator` as a read-only getter; i18n.js only reads
// navigator.language, which Node already provides.

const parityErrors = [];
const realConsoleError = console.error;
console.error = (...args) => {
  const text = args.join(" ");
  if (text.includes("[i18n]")) parityErrors.push(text);
  else realConsoleError(...args);
};

let i18n;
const chunks = [];

before(async () => {
  i18n = await import(join(root, "js", "i18n.js"));
  for (const file of readdirSync(chunkDir).filter((f) => f.endsWith(".js")).sort()) {
    const chunk = await import(join(chunkDir, file));
    chunks.push({ file, en: chunk.en, ro: chunk.ro });
    i18n.registerDictionary({ en: chunk.en, ro: chunk.ro });
  }
});

function leaves(obj, prefix = "") {
  const out = new Map();
  for (const [k, v] of Object.entries(obj || {})) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") for (const [p, s] of leaves(v, path)) out.set(p, s);
    else out.set(path, v);
  }
  return out;
}

const placeholders = (text) => [...String(text).matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();

function inBoth(key) {
  const result = {};
  for (const lang of ["en", "ro"]) {
    i18n.setLanguage(lang);
    result[lang] = i18n.t(key);
  }
  return result;
}

test("en and ro have exactly the same keys, in the core dictionary and every chunk", () => {
  assert.deepEqual(parityErrors, []);
});

test("every lazy chunk uses the same placeholders in both languages", () => {
  const mismatched = [];
  for (const { file, en, ro } of chunks) {
    const roLeaves = leaves(ro);
    for (const [key, enText] of leaves(en)) {
      if (!roLeaves.has(key)) continue; // reported by the parity test above
      if (placeholders(enText).join() !== placeholders(roLeaves.get(key)).join()) {
        mismatched.push(`${file}: ${key}`);
      }
    }
  }
  assert.deepEqual(mismatched, []);
});

function sourceFiles(dir, ext) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full, ext));
    else if (entry.name.endsWith(ext)) found.push(full);
  }
  return found;
}

function keysTheAppAsksFor() {
  const keys = new Map(); // key -> first place it was seen
  const note = (key, where) => {
    if (!keys.has(key)) keys.set(key, where);
  };
  for (const file of sourceFiles(join(root, "js"), ".js")) {
    if (file.includes("i18n")) continue; // the dictionaries themselves
    const text = readFileSync(file, "utf8");
    // Only whole string literals: t("a.b") and t('a.b'). A template literal
    // or a concatenated key is built at runtime and cannot be checked here.
    for (const m of text.matchAll(/(?<![\w.$])t\(\s*(["'])([A-Za-z][\w]*(?:\.[\w]+)+)\1\s*[,)]/g)) {
      note(m[2], file.slice(root.length + 1));
    }
  }
  for (const file of readdirSync(root).filter((f) => f.endsWith(".html"))) {
    const text = readFileSync(join(root, file), "utf8");
    for (const m of text.matchAll(/data-i18n(?:-placeholder|-aria-label|-title)?="([^"]+)"/g)) {
      note(m[1], file);
    }
  }
  return keys;
}

test("every key used in the JS and HTML exists in both languages", () => {
  const missing = [];
  for (const [key, where] of keysTheAppAsksFor()) {
    const { en, ro } = inBoth(key);
    // t() returns the key itself when nothing is found in either language.
    if (en === key || ro === key) missing.push(`${key} (${where})`);
  }
  assert.deepEqual(missing, []);
});

test("keys used in the JS and HTML carry the same placeholders in both languages", () => {
  const mismatched = [];
  for (const [key] of keysTheAppAsksFor()) {
    const { en, ro } = inBoth(key);
    if (en === key || ro === key) continue; // reported by the test above
    if (placeholders(en).join() !== placeholders(ro).join()) mismatched.push(key);
  }
  assert.deepEqual(mismatched, []);
});

test("a chunk that shares a namespace with the core adds to it instead of replacing it", () => {
  // The bug this pins: registerDictionary() used to Object.assign whole
  // namespaces, so a chunk carrying its own small copy of "nutrients" erased
  // the core's other nutrients.* keys the moment it loaded.
  i18n.registerDictionary({ en: { common: { probeKey: "probe" } }, ro: { common: { probeKey: "probă" } } });
  const cancel = inBoth("common.cancel");
  assert.notEqual(cancel.en, "common.cancel");
  assert.notEqual(cancel.ro, "common.cancel");
  assert.deepEqual(inBoth("common.probeKey"), { en: "probe", ro: "probă" });
});
