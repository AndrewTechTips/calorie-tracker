// A number and its word: "1 set", "5 sets".
import { getLanguage, type Lang, t } from "./runtime";

/** Romanian adds "de" from 20 on: "20 de seturi". */
export function counted(n: number, one: string, many: string, lang: Lang): string {
  if (n === 1) return `1 ${one}`;
  const lastTwo = n % 100;
  const de = lang === "ro" && n !== 0 && (lastTwo === 0 || lastTwo >= 20);
  return `${n} ${de ? "de " : ""}${many}`;
}

export const countedSets = (n: number): string => counted(n, t("train.set"), t("train.sets"), getLanguage());
export const countedExercises = (n: number): string => counted(n, t("train.exercise"), t("train.exercises"), getLanguage());
