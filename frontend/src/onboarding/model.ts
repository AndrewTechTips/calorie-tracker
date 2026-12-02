// The first-run onboarding's logic, kept free of React and the DOM so every
// rule here is unit-tested on its own (tests/unit/onboardingModel.test.ts).
import { calculateTargets } from "../../js/nutritionMath.js";

export type Goal = "cut" | "maintain" | "bulk";
export type Sex = "female" | "male";
export type Activity = "sedentary" | "light" | "moderate" | "active" | "very_active";
export const ACTIVITIES: Activity[] = ["sedentary", "light", "moderate", "active", "very_active"];
export type Step = "hello" | "goal" | "about" | "activity" | "payoff" | "log" | "logged" | "reminder";
export const STEPS: Step[] = ["hello", "goal", "about", "activity", "payoff", "log", "logged", "reminder"];
/** Steps after the targets are saved: they only move forward, and a draft
 *  parked on one of them resumes even though the account now has targets
 *  (and maybe a log). */
export const AFTER_SAVE: Step[] = ["log", "logged", "reminder"];

/** The first-log step's offline (and no-AI) fallback: six common foods,
 *  priced from USDA FoodData Central for the portion named. */
export interface QuickFood {
  key: "banana" | "eggs" | "oats" | "chicken" | "bread" | "yogurt";
  weight_g: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  fiber: number;
}
export const QUICK_FOODS: QuickFood[] = [
  { key: "banana", weight_g: 118, calories: 105, protein: 1.3, carbs: 27, fats: 0.4, fiber: 3.1 },
  { key: "eggs", weight_g: 100, calories: 155, protein: 12.6, carbs: 1.1, fats: 10.6, fiber: 0 },
  { key: "oats", weight_g: 234, calories: 166, protein: 5.9, carbs: 28.1, fats: 3.6, fiber: 4 },
  { key: "chicken", weight_g: 150, calories: 248, protein: 46.5, carbs: 0, fats: 5.4, fiber: 0 },
  { key: "bread", weight_g: 64, calories: 161, protein: 8, carbs: 27.4, fats: 2.2, fiber: 3.9 },
  { key: "yogurt", weight_g: 170, calories: 100, protein: 17.3, carbs: 6.1, fats: 0.7, fiber: 0 },
];

export interface Answers {
  goal?: Goal;
  sex?: Sex;
  /** Kept as typed, so a half-typed "1" survives a reload as "1". */
  age?: string;
  height?: string;
  weight?: string;
  activity?: Activity;
  /** Set only when the user chose to type their own calorie target. */
  manualCalories?: string;
}

export interface Draft {
  step: Step;
  answers: Answers;
}

export interface Targets {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
}

// Same bounds as the backend's TargetsUpdate where it has them, and the
// plausible human range where it does not; outside these Mifflin-St Jeor is
// not a meaningful estimate.
export const RANGES = {
  age: [13, 100],
  height: [120, 230],
  weight: [30, 300],
  manualCalories: [1000, 6000],
} as const;
type RangeField = keyof typeof RANGES;

/** The number in a field, or null when it is empty, not a number, or out of range. */
export function valid(answers: Answers, field: RangeField): number | null {
  const raw = answers[field];
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw.replace(",", "."));
  const [min, max] = RANGES[field];
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
}

/** Typed something, and it is not usable: the field shows its range. */
export function invalid(answers: Answers, field: RangeField): boolean {
  const raw = answers[field];
  return raw !== undefined && raw.trim() !== "" && valid(answers, field) === null;
}

/** The six answers the ring heats up for, in order. A typed calorie target
 *  replaces all of them, so it heats the whole ring. */
export function answered(answers: Answers): boolean[] {
  if (answers.manualCalories !== undefined && valid(answers, "manualCalories") !== null) return Array(6).fill(true);
  return [
    answers.goal !== undefined,
    answers.sex !== undefined,
    valid(answers, "age") !== null,
    valid(answers, "height") !== null,
    valid(answers, "weight") !== null,
    answers.activity !== undefined,
  ];
}

/** The day's targets, or null while something they need is missing. A typed
 *  calorie target wins; the macros are then split the way calculateTargets
 *  splits them (protein from bodyweight when it is known). */
export function targetsFor(answers: Answers): Targets | null {
  const goal = answers.goal ?? "maintain";
  const weight = valid(answers, "weight");
  if (answers.manualCalories !== undefined) {
    const calories = valid(answers, "manualCalories");
    if (calories === null) return null;
    return splitMacros(calories, weight, goal);
  }
  const age = valid(answers, "age");
  const height = valid(answers, "height");
  if (!answers.sex || !answers.activity || age === null || height === null || weight === null) return null;
  return calculateTargets({
    weightKg: weight,
    heightCm: height,
    age,
    sex: answers.sex,
    activityLevel: answers.activity,
    goal,
  });
}

const PROTEIN_PER_KG: Record<Goal, number> = { cut: 2.2, maintain: 1.8, bulk: 1.8 };

function splitMacros(calories: number, weight: number | null, goal: Goal): Targets {
  // Without a bodyweight, protein takes 30% of calories, a common default.
  const rawProtein = weight !== null ? weight * PROTEIN_PER_KG[goal] : (calories * 0.3) / 4;
  // Never more than 40% of the day, whatever the bodyweight.
  const protein = Math.round(Math.min(rawProtein, (calories * 0.4) / 4));
  const fats = Math.round((calories * 0.25) / 9);
  const carbs = Math.max(Math.round((calories - protein * 4 - fats * 9) / 4), 0);
  return { calories: Math.round(calories), protein, carbs, fats };
}

/** Where Back goes from each step. A typed calorie target never saw the
 *  activity question, so its payoff steps back to the form it came from. */
export function previousStep(step: Step, answers: Answers): Step | null {
  if (AFTER_SAVE.includes(step)) return null;
  if (step === "payoff" && answers.manualCalories !== undefined) return "about";
  const index = STEPS.indexOf(step);
  return index > 0 ? (STEPS[index - 1] ?? null) : null;
}

/** A day's water from bodyweight: 35 ml/kg, in whole glasses (250 ml),
 *  kept between 1.5 and 4 litres. Null without a weight. */
export function waterFor(answers: Answers): number | null {
  const weight = valid(answers, "weight");
  if (weight === null) return null;
  return Math.min(Math.max(Math.round((weight * 35) / 250) * 250, 1500), 4000);
}

/** Each macro's share of the day's calories, for the payoff ring. */
export function macroShares(targets: Targets): { protein: number; carbs: number; fats: number } {
  const kcal = { protein: targets.protein * 4, carbs: targets.carbs * 4, fats: targets.fats * 9 };
  const total = kcal.protein + kcal.carbs + kcal.fats || 1;
  return { protein: kcal.protein / total, carbs: kcal.carbs / total, fats: kcal.fats / total };
}

// ------------------------------------------------------------ who sees it

export interface AccountSignals {
  /** From GET /targets. Undefined on a project without the column. */
  onboardingCompletedAt: string | null | undefined;
  daysLogged: number;
  hasLogs: boolean;
  /** This device's own record that this account finished it. */
  completedOnDevice: boolean;
  /** A draft on this device parked after the targets were saved. */
  resumable?: boolean;
}

/** The server's record wins. Without one (the column is missing, or the
 *  completion call never landed), an account that has ever logged food is
 *  not new, and this device's own record covers the rest. */
export function needsOnboarding(signals: AccountSignals): boolean {
  if (signals.completedOnDevice) return false;
  if (signals.resumable) return true;
  if (signals.onboardingCompletedAt) return false;
  return signals.daysLogged === 0 && !signals.hasLogs;
}

// ------------------------------------------------------------ persistence

const draftKey = (userId: string) => `ironlog_onboarding:${userId}`;
const doneKey = (userId: string) => `ironlog_onboarding_done:${userId}`;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const GOALS: Goal[] = ["cut", "maintain", "bulk"];
const SEXES: Sex[] = ["female", "male"];

/** Only what this flow could have written: a draft is local storage, which
 *  anything on the device can edit, and it ends up in PUT /targets. */
function cleanAnswers(raw: Record<string, unknown>): Answers {
  const answers: Answers = {};
  const pick = <T extends string>(value: unknown, allowed: T[]) =>
    allowed.includes(value as T) ? (value as T) : undefined;
  const text = (value: unknown) => (typeof value === "string" ? value.replace(/[^\d.,]/g, "").slice(0, 5) : undefined);
  const goal = pick(raw.goal, GOALS);
  const sex = pick(raw.sex, SEXES);
  const activity = pick(raw.activity, ACTIVITIES);
  if (goal) answers.goal = goal;
  if (sex) answers.sex = sex;
  if (activity) answers.activity = activity;
  for (const field of ["age", "height", "weight", "manualCalories"] as const) {
    const value = text(raw[field]);
    if (value !== undefined) answers[field] = value;
  }
  return answers;
}

export function loadDraft(userId: string): Draft {
  try {
    const parsed = JSON.parse(storage()?.getItem(draftKey(userId)) ?? "null") as { step?: unknown; answers?: unknown } | null;
    if (parsed && STEPS.includes(parsed.step as Step) && parsed.answers && typeof parsed.answers === "object") {
      return { step: parsed.step as Step, answers: cleanAnswers(parsed.answers as Record<string, unknown>) };
    }
  } catch {
    /* a corrupt draft just starts over */
  }
  return { step: "hello", answers: {} };
}

export function saveDraft(userId: string, draft: Draft): void {
  try {
    storage()?.setItem(draftKey(userId), JSON.stringify(draft));
  } catch {
    /* private mode: the flow still works, it just does not resume */
  }
}

export function markDoneOnDevice(userId: string): void {
  try {
    storage()?.removeItem(draftKey(userId));
    storage()?.setItem(doneKey(userId), "1");
  } catch {
    /* see saveDraft */
  }
}

/** A draft on this device that stopped after the targets were saved. */
export function resumableDraft(userId: string): boolean {
  try {
    if (!storage()?.getItem(draftKey(userId))) return false;
  } catch {
    return false;
  }
  return AFTER_SAVE.includes(loadDraft(userId).step);
}

export function doneOnDevice(userId: string): boolean {
  try {
    return storage()?.getItem(doneKey(userId)) === "1";
  } catch {
    return false;
  }
}
