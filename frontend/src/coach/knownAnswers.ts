// What Ollie answers to a question he knows, with the person's own numbers.
// Null when he had better ask the AI after all: the day is not loaded yet, or
// the prepared words would not be true of them.
import { getLocale, translate } from "../i18n/runtime";
import { type CoachContext, getContext, QUESTIONS } from "./coachInsight";
import type { Place } from "./goThere";
import { KNOWN, type KnownId, type KnownQuestion } from "./knownQuestions";

export interface KnownAnswer {
  text: string;
  go?: { label: string; place: Place };
}

/** Losing at least this, in kg a week, can be told from standing still. */
const LOSING_KG = 0.1;
/** Faster than what he calls a good pace (`kHowFast`): not his to praise. */
const TOO_FAST_KG = 0.8;

const capitalised = (word: string) => `${word[0]?.toUpperCase()}${word.slice(1)}`;
const number = (n: number) => Math.round(n).toLocaleString(getLocale());
const words = (id: string, vars?: Record<string, string | number>) => translate(`coach.k${capitalised(id)}`, vars);

/** The ones whose words depend on the person. */
const OWN: Partial<Record<KnownId, (c: CoachContext) => string | null>> = {
  howMuchWater: (c) => {
    if (c.targetCalories <= 0 || c.waterTargetMl <= 0) return null;
    const target = number(c.waterTargetMl);
    return c.waterMl > 0 ? words("howMuchWater", { target, drunk: number(c.waterMl) }) : words("howMuchWaterNone", { target });
  },
  protein: (c) => {
    if (c.proteinTarget <= 0) return null;
    const target = number(c.proteinTarget);
    return c.proteinLeft >= 1 ? words("protein", { target, left: number(c.proteinLeft) }) : words("proteinDone", { target });
  },
  notLosing: (c) => {
    const rate = c.weightForecast?.ratePerWeek ?? 0;
    if (rate < -TOO_FAST_KG) return null;
    if (rate > -LOSING_KG) return words("notLosing");
    return words("notLosingDown", { rate: (-rate).toLocaleString(getLocale(), { maximumFractionDigits: 1 }) });
  },
};

export function answerKnown(id: KnownId, c: CoachContext = getContext()): KnownAnswer | null {
  const quick = QUESTIONS.find((q) => q.key === id);
  if (quick) return c.targetCalories > 0 ? { text: quick.answer(c) } : null;
  const own = OWN[id];
  const text = own ? own(c) : words(id);
  if (text === null) return null;
  const { place } = KNOWN.find((q) => q.id === id) as KnownQuestion;
  return place ? { text, go: { place, label: translate(`coach.go${capitalised(place.split("-")[0] as string)}`) } } : { text };
}
