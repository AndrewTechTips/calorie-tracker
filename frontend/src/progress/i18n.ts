// Typed t() for the Progress tab's strings (UPGRADE_PLAN.md Phase 3.4a). They
// live in the lazy `progress` chunk, which src/app/lazy.ts registers before
// the tab's index.ts even starts, so there is no "still loading" state here.
import { useCallback } from "react";
import { getLocale } from "../../js/i18n.js";
import { t as legacyT } from "../../js/i18n.js";
import { type TranslateArgs, useLanguage } from "../i18n";
import type { ChunkKeys } from "../i18n/keys.generated";

type Keys = ChunkKeys["progress"];
export type ProgressKey = keyof Keys & string;
export type ProgressT = <K extends ProgressKey>(key: K, ...vars: TranslateArgs<Keys[K]>) => string;

const translate = legacyT as (key: string, vars?: Record<string, string | number>) => string;

/** pt() for components: re-renders the component when the language changes. */
export function usePT(): ProgressT {
  const lang = useLanguage();
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is the reason to rebuild
  return useCallback<ProgressT>((key, ...vars) => translate(key, vars[0]), [lang]);
}

/** The BCP 47 locale for dates, following the current language. */
export function useLocale(): string {
  useLanguage();
  return getLocale() as string;
}

type AnalyticsKeys = ChunkKeys["analytics"];
export type AnalyticsKey = keyof AnalyticsKeys & string;
export type AnalyticsT = <K extends AnalyticsKey>(key: K, ...vars: TranslateArgs<AnalyticsKeys[K]>) => string;

/** at() for the analytics blocks. Their `analytics` chunk is registered by
 *  src/app/lazy.ts together with the `progress` one, before the tab starts. */
export function useAT(): AnalyticsT {
  const lang = useLanguage();
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is the reason to rebuild
  return useCallback<AnalyticsT>((key, ...vars) => translate(key, vars[0]), [lang]);
}
