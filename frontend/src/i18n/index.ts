// Typed translations for TypeScript / React code (UPGRADE_PLAN.md Phase 2.4).
//
// The dictionaries and the runtime stay in js/i18n.js and js/i18n-chunks/,
// shared with the legacy app, so there is one current language and one
// setLanguage(). This module adds types on top, generated from those same
// dictionaries (keys.generated.ts, `npm run i18n:types`):
//
//   t("water.addedToast", { ml: 250 })   a misspelled key, a missing or an
//                                        extra {{placeholder}} is a compile
//                                        error, not a raw key on screen;
//   t("progress.someKey")                is ALSO a compile error: that key
//                                        lives in a lazy chunk, and before
//                                        the chunk loads t() returns the raw
//                                        key. Chunk keys go through
//                                        useChunkT() / loadChunk(), which
//                                        load it first. (The muscle map hit
//                                        exactly this, see CLAUDE.md.)
//
// The runtime checks in tests/i18n.test.mjs (en/ro parity, matching
// placeholders, every literal key in the JS and HTML exists) still cover the
// legacy JavaScript, which the type checker does not see.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  getLanguage as legacyGetLanguage,
  onLanguageChange as legacyOnLanguageChange,
  registerDictionary,
  setLanguage as legacySetLanguage,
  t as legacyT,
} from "../../js/i18n.js";
import type { ChunkKeys, CoreKeys } from "./keys.generated";

export type Lang = "en" | "ro";
export type CoreKey = keyof CoreKeys & string;
export type ChunkName = keyof ChunkKeys & string;
export type ChunkKey<C extends ChunkName> = keyof ChunkKeys[C] & string;

/** The values a key's {{placeholders}} need: none, or exactly these names. */
export type TranslateArgs<P> = [P] extends [never] ? [] : [vars: Record<P & string, string | number>];

type Translate<Keys> = <K extends keyof Keys & string>(key: K, ...vars: TranslateArgs<Keys[K]>) => string;

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

export const t: Translate<CoreKeys> = (key, ...vars) => translate(key, vars[0]);

export function getLanguage(): Lang {
  return legacyGetLanguage() as Lang;
}

export function setLanguage(lang: Lang): void {
  legacySetLanguage(lang);
}

const subscribe = legacyOnLanguageChange as (listener: () => void) => () => void;

/** The current language; the component re-renders when it changes. */
export function useLanguage(): Lang {
  return useSyncExternalStore(subscribe, getLanguage, getLanguage);
}

/** t() for components: re-renders the component when the language changes. */
export function useT(): Translate<CoreKeys> {
  const lang = useLanguage();
  // A new function per language, so memoised children see the change too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is the reason to rebuild
  return useCallback<Translate<CoreKeys>>((key, ...vars) => translate(key, vars[0]), [lang]);
}

// Same dynamic import()s app.js uses for these chunks, so Vite emits each
// chunk once whichever side loads it first; registering twice is a no-op merge.
const CHUNK_LOADERS: Record<ChunkName, () => Promise<{ en: object; ro: object }>> = {
  analytics: () => import("../../js/i18n-chunks/analytics-strings.js"),
  discover: () => import("../../js/i18n-chunks/discover-strings.js"),
  mealSuggester: () => import("../../js/i18n-chunks/mealSuggester-strings.js"),
  onboarding: () => import("../../js/i18n-chunks/onboarding-strings.js"),
  progress: () => import("../../js/i18n-chunks/progress-strings.js"),
  tutorial: () => import("../../js/i18n-chunks/tutorial-strings.js"),
};

const loaded = new Map<ChunkName, Promise<void>>();

/** Loads a lazy chunk's strings into the shared dictionary (once). */
export function loadChunk(name: ChunkName): Promise<void> {
  let promise = loaded.get(name);
  if (!promise) {
    // Typed callers cannot get here with a bad name; untyped JS can.
    const load = Object.hasOwn(CHUNK_LOADERS, name) ? CHUNK_LOADERS[name] : undefined;
    if (!load) return Promise.reject(new Error(`unknown translation chunk: ${name}`));
    promise = load().then((chunk) => registerDictionary(chunk));
    // A failed load (offline) may be retried by the next caller.
    promise.catch(() => loaded.delete(name));
    loaded.set(name, promise);
  }
  return promise;
}

/** Resolves to a t() for one chunk's keys once that chunk is loaded. */
export async function chunkT<C extends ChunkName>(name: C): Promise<Translate<ChunkKeys[C]>> {
  await loadChunk(name);
  return (key, ...vars) => translate(key, vars[0]);
}

/** A t() for one chunk's keys, or null while the chunk is loading. Re-renders
 *  on language change like useT(). */
export function useChunkT<C extends ChunkName>(name: C): Translate<ChunkKeys[C]> | null {
  const lang = useLanguage();
  const [ready, setReady] = useState<ChunkName | null>(null);
  useEffect(() => {
    let live = true;
    loadChunk(name).then(
      () => live && setReady(name),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [name]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is the reason to rebuild
  const chunkTranslate = useCallback<Translate<ChunkKeys[C]>>((key, ...vars) => translate(key, vars[0]), [lang]);
  return ready === name ? chunkTranslate : null;
}
