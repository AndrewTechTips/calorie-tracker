// Typed t() for Discover's strings (UPGRADE_PLAN.md Phase 3.3a). They live in
// the lazy `discover` chunk; mount.tsx loads it before anything renders, so
// unlike useChunkT() this never has a "still loading" state to handle.
import { useCallback } from "react";
import { t as legacyT } from "../../js/i18n.js";
import { loadChunk, type TranslateArgs, useLanguage } from "../i18n";
import type { ChunkKeys } from "../i18n/keys.generated";

type Keys = ChunkKeys["discover"];
export type DiscoverKey = keyof Keys & string;
export type DiscoverT = <K extends DiscoverKey>(key: K, ...vars: TranslateArgs<Keys[K]>) => string;

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

/** Discover's t(), outside React. Only valid once ensureDiscoverStrings()
 *  has resolved. */
export const dt: DiscoverT = (key, ...vars) => translate(key, vars[0]);

export function ensureDiscoverStrings(): Promise<void> {
  return loadChunk("discover");
}

/** dt() for components: re-renders the component when the language changes. */
export function useDT(): DiscoverT {
  const lang = useLanguage();
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is the reason to rebuild
  return useCallback<DiscoverT>((key, ...vars) => translate(key, vars[0]), [lang]);
}
