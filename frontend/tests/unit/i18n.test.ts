// The words themselves. That both languages have the same keys, and that t()
// is asked for one that exists, is the compiler's to check; here is what it
// cannot see: placeholders, index.html, and keys built while running.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as analytics from "../../src/i18n/chunks/analytics";
import * as coach from "../../src/i18n/chunks/coach";
import * as discover from "../../src/i18n/chunks/discover";
import * as mealSuggester from "../../src/i18n/chunks/mealSuggester";
import * as onboarding from "../../src/i18n/chunks/onboarding";
import * as progress from "../../src/i18n/chunks/progress";
import * as train from "../../src/i18n/chunks/train";
import { en } from "../../src/i18n/core/en";
import { ro } from "../../src/i18n/core/ro";
import type { Strings } from "../../src/i18n/dictionary";
import { CHUNK_NAMES } from "../../src/i18n/keys.generated";

const root = new URL("../..", import.meta.url).pathname;
const chunks = { analytics, coach, discover, mealSuggester, onboarding, progress, train };
const all = { core: { en, ro }, ...chunks };

function leaves(node: Strings, prefix = ""): [string, string][] {
  return Object.entries(node).flatMap(([k, v]) => (typeof v === "string" ? [[prefix + k, v] as [string, string]] : leaves(v, `${prefix}${k}.`)));
}
const words = (lang: "en" | "ro") => new Map(Object.values(all).flatMap((d) => leaves(d[lang])));
const placeholders = (text = "") => [...text.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return e.name === "i18n" ? [] : sources(full);
    return /\.tsx?$/.test(e.name) ? [readFileSync(full, "utf8")] : [];
  });

async function runtime(stored: string | null = "en") {
  vi.resetModules();
  vi.stubGlobal("localStorage", { getItem: () => stored, setItem: vi.fn() });
  vi.stubGlobal("document", { documentElement: {}, querySelectorAll: () => [] });
  return import("../../src/i18n/runtime");
}

describe("the dictionaries", () => {
  it("cover every chunk there is", () => expect(Object.keys(chunks)).toEqual([...CHUNK_NAMES]));

  it("take the same placeholders in both languages, and leave nothing empty", () => {
    const roWords = words("ro");
    for (const [key, text] of words("en")) {
      expect(placeholders(roWords.get(key)), key).toEqual(placeholders(text));
      expect(text.trim() && roWords.get(key)?.trim(), key).toBeTruthy();
    }
  });

  it("have every key index.html asks for", () => {
    const keys = [...readFileSync(join(root, "index.html"), "utf8").matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(keys.length).toBeGreaterThan(3);
    const core = new Map(leaves(en));
    expect(keys.filter((k) => !core.has(k))).toEqual([]);
  });

  it("have every key written in the code, also where the compiler does not look", () => {
    const known = words("en");
    const spaces = new Set([...known.keys()].map((k) => k.split(".")[0]));
    const missing = new Set<string>();
    for (const text of sources(join(root, "src")))
      for (const [, key = ""] of text.matchAll(/\btranslate\(\s*"([\w.]+)"/g)) if (spaces.has(key.split(".")[0] ?? "") && !known.has(key)) missing.add(key);
    expect([...missing]).toEqual([]);
  });
});

describe("t()", () => {
  it("puts in a food's name exactly as it was typed", async () => {
    const { translate, registerDictionary } = await runtime();
    registerDictionary({ en: { probe: { added: "{{name}} added, {{count}} left" } }, ro: { probe: { added: "{{name}}" } } });
    expect(translate("probe.added", { name: "Cash $& Carry $1 $$", count: 2 })).toBe("Cash $& Carry $1 $$ added, 2 left");
    expect(translate("probe.added", { name: "{{count}}", count: 2 })).toBe("{{count}} added, 2 left");
    expect(translate("probe.added", { count: 0 })).toBe("{{name}} added, 0 left");
  });

  it("answers in Romanian, falls back to English, then to the key", async () => {
    const { translate, registerDictionary, getLocale } = await runtime("ro");
    registerDictionary({ en: { probe: { only: "only here" } }, ro: {} });
    expect(translate("common.cancel")).toBe(ro.common.cancel);
    expect(translate("common.cancel", undefined, "en")).toBe(en.common.cancel);
    expect(translate("probe.only")).toBe("only here");
    expect(translate("probe.nowhere")).toBe("probe.nowhere");
    expect(translate("common")).toBe("common");
    expect(getLocale()).toBe("ro-RO");
  });

  it("adds a chunk to a namespace core has, without taking core's keys away", async () => {
    const { translate, registerDictionary } = await runtime();
    registerDictionary({ en: { common: { probe: "probe" } }, ro: { common: { probe: "probă" } } });
    expect([translate("common.cancel"), translate("common.probe")]).toEqual([en.common.cancel, "probe"]);
  });
});

describe("the language", () => {
  it("is the device's when nothing usable is stored, and works with storage blocked", async () => {
    vi.stubGlobal("navigator", { language: "ro-MD" });
    expect((await runtime("de")).getLanguage()).toBe("ro");
    vi.resetModules();
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    const { getLanguage, setLanguage, onLanguageChange } = await import("../../src/i18n/runtime");
    const told = vi.fn();
    const stop = onLanguageChange(told);
    setLanguage("en");
    expect(getLanguage()).toBe("en");
    expect(told).toHaveBeenCalledWith("en");
    stop();
    setLanguage("ro");
    expect(told).toHaveBeenCalledTimes(1);
  });
});
