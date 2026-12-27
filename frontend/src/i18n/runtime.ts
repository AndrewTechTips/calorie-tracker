// The words on screen, in English and Romanian, and which of the two it is.
// No React here: start.ts loads this before anything else. Components use index.ts, which
// adds the hooks and the screens' own words.
//
// The compiler checks t(): a key that does not exist, or lives in a chunk that
// may not be here yet, or a missing {{placeholder}}, does not build. The keys
// are generated from the dictionaries (`npm run i18n:types`).
import type { Chunk, Strings } from "./dictionary";
import type { CoreKeys } from "./keys.generated";

export type Lang = "en" | "ro";
export type CoreKey = keyof CoreKeys & string;
/** A key whose text takes nothing. */
export type PlainKey = { [K in CoreKey]: [CoreKeys[K]] extends [never] ? K : never }[CoreKey];
export type Vars = Record<string, string | number>;
/** The values a key's {{placeholders}} need: none, or exactly these names. */
export type TranslateArgs<P> = [P] extends [never] ? [] : [vars: Record<P & string, string | number>];
export type Translate<Keys> = <K extends keyof Keys & string>(key: K, ...vars: TranslateArgs<Keys[K]>) => string;

const STORAGE_KEY = "ironlog_lang";
const dict: Record<Lang, Strings> = { en: {}, ro: {} };
/** Only the language in use is downloaded before the first screen. The other
 *  comes once nothing else is going on (warmUp), or when it is chosen. */
const CORE: Record<Lang, () => Promise<Strings>> = {
  en: async () => (await import("./core/en")).en,
  ro: async () => (await import("./core/ro")).ro,
};
const here = new Set<Lang>();
const isLang = (value: unknown): value is Lang => value === "en" || value === "ro";

function startLanguage(): Lang {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage is blocked: the device's language, then.
  }
  if (isLang(stored)) return stored;
  return (navigator.language || "").toLowerCase().startsWith("ro") ? "ro" : "en";
}

let current: Lang = startLanguage();
const listeners = new Set<(lang: Lang) => void>();

/** Downloads a language's words, once. */
export async function bringLanguage(lang: Lang): Promise<void> {
  if (here.has(lang)) return;
  const words = await CORE[lang]();
  if (here.has(lang)) return; // two asked at once
  merge(dict[lang], words);
  here.add(lang);
}

export const otherLanguage = (): Lang => (current === "ro" ? "en" : "ro");

/** start.ts: the words the app opens with. */
export async function bringFirstLanguage(): Promise<void> {
  try {
    await bringLanguage(current);
  } catch {
    // Offline, with only the other one kept on the device.
    await bringLanguage(otherLanguage());
    current = otherLanguage();
  }
}

let wanted: Lang | null = null;
/** A switch asked for by the user. False when the words could not be
 *  downloaded: nothing has changed then. */
export async function changeLanguage(lang: Lang): Promise<boolean> {
  wanted = lang;
  try {
    await bringLanguage(lang);
  } catch {
    return false;
  }
  if (wanted === lang) setLanguage(lang); // or another was chosen meanwhile
  return true;
}

function lookup(lang: Lang, key: string): string | undefined {
  let node: Strings | string | undefined = dict[lang];
  for (const part of key.split(".")) node = typeof node === "object" ? node[part] : undefined;
  return typeof node === "string" ? node : undefined;
}

/** t() for a key only known while running (built from data, or a chunk's). A
 *  key nobody has comes back as it is. */
export function translate(key: string, vars?: Vars, lang: Lang = current): string {
  const text = lookup(lang, key) ?? lookup("en", key) ?? key;
  if (!vars) return text;
  // In one pass and through a function: a food's name can hold "$&" or
  // "{{count}}", and must come out as it was typed.
  return text.replace(/{{(\w+)}}/g, (whole, name: string) => (Object.hasOwn(vars, name) ? String(vars[name]) : whole));
}

export const t: Translate<CoreKeys> = (key, ...vars) => translate(key, vars[0]);

export const getLanguage = (): Lang => current;

/** For dates and numbers, as BCP 47. */
export const localeOf = (lang: Lang): string => (lang === "ro" ? "ro-RO" : "en-US");
export const getLocale = (): string => localeOf(current);

/** At once; its words must be here (changeLanguage brings them). */
export function setLanguage(lang: Lang): void {
  if (!isLang(lang)) return;
  current = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Not remembered, but still switched.
  }
  document.documentElement.lang = lang;
  applyStaticTranslations();
  for (const fn of listeners) fn(lang);
}

/** Returns how to stop being told. */
export function onLanguageChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Adds a screen's words. MERGED into what is there: a chunk that shares a
 *  namespace with core must not take core's other keys with it. */
export function registerDictionary(chunk: Chunk): void {
  merge(dict.en, chunk.en);
  merge(dict.ro, chunk.ro);
}

function merge(target: Strings, source: Strings): void {
  for (const [key, value] of Object.entries(source)) {
    const existing = target[key];
    if (typeof value === "object" && typeof existing === "object") merge(existing, value);
    else target[key] = value;
  }
}

/** Everything registered so far, for the key generator and the tests. */
export const dictionaryFor = (lang: Lang): Strings => dict[lang];

/** The words written in index.html itself. What the code also writes must not
 *  carry data-i18n: a dictionary arriving late would write over it. */
export function applyStaticTranslations(root: ParentNode = document): void {
  for (const node of root.querySelectorAll("[data-i18n]")) node.textContent = translate(node.getAttribute("data-i18n") ?? "");
  for (const node of root.querySelectorAll("[data-i18n-aria-label]"))
    node.setAttribute("aria-label", translate(node.getAttribute("data-i18n-aria-label") ?? ""));
}

export function initI18n(): void {
  document.documentElement.lang = current;
  applyStaticTranslations();
}
