// The dashboard's "Your first week" card: seven small goals, each one a part
// of the app, a new one on each day it is opened. A day away costs nothing
// and is not mentioned. Kept per account on this device; a goal stays done
// once done, because the data that proved it does not last (water resets at
// midnight, logs leave the 7-day window).
export type FirstStep = "meal" | "water" | "favourite" | "ollie" | "progress" | "discover" | "train";
export const FIRST_STEPS: FirstStep[] = ["meal", "water", "favourite", "ollie", "progress", "discover", "train"];
/** The first day's: what the app is for. */
const FIRST_DAY: FirstStep[] = ["meal", "water"];
/** Opened on this many days, the card goes by itself, done or not. */
const DAYS_SHOWN = 9;
/** Goals passed by do not pile up. */
const MOST_LISTED = 3;

export interface FirstStepsRecord {
  done: FirstStep[];
  hidden: boolean;
  /** The goals offered so far. */
  open: FirstStep[];
  /** The last day the app was opened on, and which day that was. */
  day: string;
  days: number;
  /** Done on that day. */
  doneToday: FirstStep[];
}

const key = (userId: string) => `ironlog_first_steps:${userId}`;

export function readFirstSteps(userId: string): FirstStepsRecord | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key(userId)) ?? "null") as Partial<FirstStepsRecord> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const steps = (list: unknown) => (Array.isArray(list) ? FIRST_STEPS.filter((s) => list.includes(s)) : []);
    return {
      done: steps(parsed.done),
      hidden: parsed.hidden === true,
      open: steps(parsed.open),
      day: typeof parsed.day === "string" ? parsed.day : "",
      days: Number(parsed.days) || 0,
      doneToday: steps(parsed.doneToday),
    };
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

const NOTHING_YET: FirstStepsRecord = { done: [], hidden: false, open: [], day: "", days: 0, doneToday: [] };

/** Turns the card on for an account that has just been onboarded. */
export function activateFirstSteps(userId: string): void {
  if (!readFirstSteps(userId)) write(userId, NOTHING_YET);
}

export function showsFirstSteps(userId: string): boolean {
  const record = readFirstSteps(userId);
  return record !== null && !record.hidden;
}

/** Not offered yet, nor done of one's own accord. */
export const nextStep = ({ open, done }: FirstStepsRecord): FirstStep | undefined => FIRST_STEPS.find((s) => !open.includes(s) && !done.includes(s));

/** The card as it is on `today`, with what has been done by now: a new day
 *  opens the next goal. */
export function firstStepsOn(userId: string, today: string, proven: readonly FirstStep[] = []): FirstStepsRecord {
  const before = readFirstSteps(userId) ?? NOTHING_YET;
  const fresh = proven.filter((s) => !before.done.includes(s));
  const next = { ...before, done: FIRST_STEPS.filter((s) => before.done.includes(s) || fresh.includes(s)) };
  if (before.day !== today) {
    Object.assign(next, { day: today, days: before.days + 1, doneToday: [] });
    if (!before.open.length) next.open = FIRST_DAY;
    const step = nextStep(next);
    if (step && (before.open.length || FIRST_DAY.every((s) => before.done.includes(s)))) next.open = [...next.open, step];
    if (next.days > DAYS_SHOWN) next.hidden = true;
  }
  next.doneToday = [...next.doneToday, ...fresh];
  if (before.day !== today || fresh.length) write(userId, next);
  return next;
}

/** What the card lists: to do, and done today. */
export function listedSteps({ open, done, doneToday }: FirstStepsRecord): FirstStep[] {
  return FIRST_STEPS.filter((s) => (done.includes(s) ? doneToday.includes(s) : open.includes(s))).slice(-MOST_LISTED);
}

export function hideFirstSteps(userId: string): void {
  write(userId, { ...(readFirstSteps(userId) ?? NOTHING_YET), hidden: true });
}

/** The undo for a hide: the card comes back with what was already done. */
export function unhideFirstSteps(userId: string): void {
  const record = readFirstSteps(userId);
  if (record) write(userId, { ...record, hidden: false });
}

export interface DashboardSignals {
  logCount: number;
  waterMl: number;
  savedMealCount: number;
}

/** What today's data proves has been done. The places are done by going there. */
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

// ------------------------------------------------------------ what's new
// Accounts that predate the onboarding never see it (the migration that added it
// stamped them done). They get one card instead, offering what it added
// without assuming anything: recalculate the targets (nothing changes unless
// they pick the new numbers) or turn on the tab tips. Shown once per device.

/** Accounts finished before this went live are the existing ones. The
 *  migration stamped them with their sign-up time; anyone onboarded through
 *  the new flow is stamped after it. */
export const WHATS_NEW_CUTOFF = Date.parse("2026-12-02T15:00:00Z");
const whatsNewKey = (userId: string) => `ironlog_whats_new:${userId}`;

export interface WhatsNewRecord {
  recalc: boolean;
  tips: boolean;
  closed: boolean;
}

export function readWhatsNew(userId: string): WhatsNewRecord {
  try {
    const raw = JSON.parse(window.localStorage.getItem(whatsNewKey(userId)) ?? "null") as Partial<WhatsNewRecord> | null;
    return { recalc: raw?.recalc === true, tips: raw?.tips === true, closed: raw?.closed === true };
  } catch {
    return { recalc: false, tips: false, closed: false };
  }
}

/** Records one of the card's actions; the card is done once both are, or
 *  once dismissed. */
export function rememberWhatsNew(userId: string, patch: Partial<WhatsNewRecord>): WhatsNewRecord {
  const next = { ...readWhatsNew(userId), ...patch };
  try {
    window.localStorage.setItem(whatsNewKey(userId), JSON.stringify(next));
  } catch {
    /* private mode: shown again next visit, which is harmless */
  }
  return next;
}

export function showsWhatsNew(userId: string, onboardingCompletedAt: string | null | undefined): boolean {
  const done = onboardingCompletedAt ? Date.parse(onboardingCompletedAt) : Number.NaN;
  if (!Number.isFinite(done) || done >= WHATS_NEW_CUTOFF) return false;
  // Came through the new flow on this device after all: it has already
  // seen everything this card offers.
  if (readFirstSteps(userId) !== null) return false;
  const record = readWhatsNew(userId);
  return !record.closed && !(record.recalc && record.tips);
}
