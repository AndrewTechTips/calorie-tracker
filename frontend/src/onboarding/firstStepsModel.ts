// The dashboard's "First steps" card: which steps a new account has done,
// kept per account on this device. A step stays done once done, because
// the data that proved it does not last (water resets at midnight, logs
// leave the 7-day window).
export type FirstStep = "meal" | "water" | "favourite" | "ollie";
export const FIRST_STEPS: FirstStep[] = ["meal", "water", "favourite", "ollie"];

export interface FirstStepsRecord {
  done: FirstStep[];
  hidden: boolean;
}

const key = (userId: string) => `ironlog_first_steps:${userId}`;

export function readFirstSteps(userId: string): FirstStepsRecord | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key(userId)) ?? "null") as Partial<FirstStepsRecord> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const done = Array.isArray(parsed.done) ? parsed.done.filter((s): s is FirstStep => FIRST_STEPS.includes(s)) : [];
    return { done, hidden: parsed.hidden === true };
  } catch {
    return null;
  }
}

function write(userId: string, record: FirstStepsRecord): void {
  try {
    window.localStorage.setItem(key(userId), JSON.stringify(record));
  } catch {
    /* private mode: the card still works for this visit */
  }
}

/** Turns the card on for an account that has just been onboarded. */
export function activateFirstSteps(userId: string): void {
  if (!readFirstSteps(userId)) write(userId, { done: [], hidden: false });
}

export function showsFirstSteps(userId: string): boolean {
  const record = readFirstSteps(userId);
  return record !== null && !record.hidden;
}

export function rememberDone(userId: string, steps: FirstStep[]): FirstStepsRecord {
  const record = readFirstSteps(userId) ?? { done: [], hidden: false };
  const done = FIRST_STEPS.filter((s) => record.done.includes(s) || steps.includes(s));
  const next = { ...record, done };
  if (done.length !== record.done.length) write(userId, next);
  return next;
}

export function hideFirstSteps(userId: string): void {
  write(userId, { ...(readFirstSteps(userId) ?? { done: [] }), hidden: true });
}

export interface DashboardSignals {
  logCount: number;
  waterMl: number;
  savedMealCount: number;
}

/** What today's data proves has been done. Ollie is reported separately. */
export function provenSteps(signals: DashboardSignals): FirstStep[] {
  const proven: FirstStep[] = [];
  if (signals.logCount > 0) proven.push("meal");
  if (signals.waterMl > 0) proven.push("water");
  if (signals.savedMealCount > 0) proven.push("favourite");
  return proven;
}

// ------------------------------------------------------------ tab tips
// One tip the first time each of Progress, Discover and Train is opened, for
// an account that came through the first-run onboarding, or that asked for
// them again in Settings. Absent record = no tips (every account that
// predates the onboarding).
export type TipView = "progress" | "discover" | "train";
export const TIP_VIEWS: TipView[] = ["progress", "discover", "train"];
const tipsKey = (userId: string) => `ironlog_tips:${userId}`;

function readTips(userId: string): TipView[] | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(tipsKey(userId)) ?? "null") as { seen?: unknown } | null;
    if (!parsed || !Array.isArray(parsed.seen)) return null;
    return parsed.seen.filter((v): v is TipView => TIP_VIEWS.includes(v));
  } catch {
    return null;
  }
}

function writeTips(userId: string, seen: TipView[]): void {
  try {
    window.localStorage.setItem(tipsKey(userId), JSON.stringify({ seen }));
  } catch {
    /* private mode: no tips, which is harmless */
  }
}

export function enableTips(userId: string): void {
  if (readTips(userId) === null) writeTips(userId, []);
}

export function resetTips(userId: string): void {
  writeTips(userId, []);
}

export function tipPending(userId: string, view: string): view is TipView {
  const seen = readTips(userId);
  return seen !== null && TIP_VIEWS.includes(view as TipView) && !seen.includes(view as TipView);
}

export function markTipSeen(userId: string, view: TipView): void {
  const seen = readTips(userId) ?? [];
  if (!seen.includes(view)) writeTips(userId, [...seen, view]);
}
