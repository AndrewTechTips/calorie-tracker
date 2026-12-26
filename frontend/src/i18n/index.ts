// The words for components: hooks that draw again when the language changes,
// and the screens' own words (chunks/), downloaded with the screen. What has
// no React in it is runtime.ts.
//
// A chunk's keys go through useChunkT() / loadChunk(), which bring it first:
// before it is here t() can only answer with the raw key, so asking core's
// t() for one does not compile.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Chunk } from "./dictionary";
import type { ChunkKeys, CoreKeys } from "./keys.generated";
import { getLanguage, type Lang, onLanguageChange, registerDictionary, type Translate, translate } from "./runtime";

export { type CoreKey, getLanguage, type Lang, setLanguage, t, type TranslateArgs } from "./runtime";
export type ChunkName = keyof ChunkKeys & string;
export type ChunkKey<C extends ChunkName> = keyof ChunkKeys[C] & string;

/** The current language; the component re-renders when it changes. */
export function useLanguage(): Lang {
  return useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
}

/** t() for components: re-renders the component when the language changes. */
export function useT(): Translate<CoreKeys> {
  const lang = useLanguage();
  // A new function per language, so memoised children see the change too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is the reason to rebuild
  return useCallback<Translate<CoreKeys>>((key, ...vars) => translate(key, vars[0]), [lang]);
}

// Same dynamic import()s src/app/lazy.ts uses for these chunks, so Vite emits each
// chunk once whichever side loads it first; registering twice is a no-op merge.
const CHUNK_LOADERS: Record<ChunkName, () => Promise<Chunk>> = {
  analytics: () => import("./chunks/analytics"),
  coach: () => import("./chunks/coach"),
  discover: () => import("./chunks/discover"),
  mealSuggester: () => import("./chunks/mealSuggester"),
  onboarding: () => import("./chunks/onboarding"),
  progress: () => import("./chunks/progress"),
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
