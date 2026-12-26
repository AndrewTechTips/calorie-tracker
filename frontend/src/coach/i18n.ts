// Typed t() for the coach's sheet. Its words are the lazy `coach` chunk, which
// src/app/lazy.ts registers before the sheet is mounted.
import { useCallback } from "react";
import type { TranslateArgs } from "../i18n";
import { useLanguage } from "../i18n";
import type { ChunkKeys } from "../i18n/keys.generated";
import { translate } from "../i18n/runtime";

type Keys = ChunkKeys["coach"];
export type CoachKey = keyof Keys & string;
export type CoachT = <K extends CoachKey>(key: K, ...vars: TranslateArgs<Keys[K]>) => string;

/** For components: re-renders with the language. */
export function useCT(): CoachT {
  const lang = useLanguage();
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is the reason to rebuild
  return useCallback<CoachT>((key, ...vars) => translate(key, vars[0]), [lang]);
}
