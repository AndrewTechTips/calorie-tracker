// Logging food, from any form that does (was in js/app.js): whether the day
// still takes any, what is said about it, and what follows from it. Sending
// it is foodLogs.ts's.
import { api } from "../api/api";
import { maybeTriggerDamageControl } from "../coach/damageModel";
import { showToast } from "../components/toast";
import { landQuietly } from "../dashboard/journal";
import { thisVisit } from "../data/accountStorage";
import { calorieTarget, isDayLocked, type SavedMeal, state, todayDate, todaysTotals } from "../data/appState";
import { t } from "../i18n";
import { fireConfetti } from "../lib/confetti";
import { reloadSavedMeals } from "../pantry/library";
import { recordSavedMealUse } from "../pantry/savedMealStats";
import { isDayOpen, openDay, shortDate } from "./dayDetail";
import { type FoodLog, logFood, type NewLog, unlog } from "./foodLogs";
import { oneServing, servingsIn } from "./servings";

/** True, and says so, if `date` (today) was ended. Asked first, before any
 *  sheet, camera, AI request or "Logged!": the server refuses it too. */
export function blockIfDayLocked(date?: string): boolean {
  if (!isDayLocked(date)) return false;
  showToast(t("day.addBlockedToast"), "error");
  return true;
}

/** Shows and sends an entry, and offers Damage Control if today went over.
 *  Its card can show at once; the plan it asks for waits until the server
 *  has this meal. */
export function logNow(entry: NewLog, send?: Parameters<typeof logFood>[1]): ReturnType<typeof logFood> {
  const logged = logFood(entry, send);
  if (logged.log.log_date === todayDate()) {
    maybeTriggerDamageControl({
      mealCalories: logged.log.calories,
      todayTotalCalories: todaysTotals().calories,
      targetCalories: calorieTarget(),
      whenPersisted: logged.sent,
    });
  }
  return logged;
}

export interface FavoriteOptions {
  /** Also keep it as a saved meal under this name. */
  favoriteName?: string;
  favoriteType?: "meal" | "product";
  /** Called once, whatever happens, when there is a `favoriteName`: the scan
   *  waits for it to attach its photo. Null if it was not saved. */
  onFavoriteSaved?: (meal: SavedMeal | null) => unknown;
}

async function saveFavorite(payload: NewLog, name: string, { favoriteType, onFavoriteSaved }: FavoriteOptions): Promise<void> {
  const here = thisVisit();
  const { weight_g, calories, protein, carbs, fats, fiber, sugar, sodium, ingredients } = payload;
  let saved: SavedMeal | null = null;
  try {
    saved = await api.saveMeal({ name, weight_g, calories, protein, carbs, fats, fiber, sugar, sodium, ingredients: ingredients || undefined, type: favoriteType || "meal" });
  } catch (err) {
    if (here()) showToast((err as Error).message || t("toast.loggedButFavoriteFailed"), "error");
  }
  // Before the list is read again, so that its card is drawn with the photo.
  await onFavoriteSaved?.(saved);
  if (saved && here()) await reloadSavedMeals(saved);
}

/** The saved row; undefined if it was refused, or waits for the network. */
export async function submitNewLog(payload: NewLog, options: FavoriteOptions = {}): Promise<FoodLog | undefined> {
  if (blockIfDayLocked(payload.log_date)) return undefined;
  const { sent } = logNow(payload);
  const [log] = await Promise.all([sent, options.favoriteName ? saveFavorite(payload, options.favoriteName, options) : undefined]);
  return log;
}

// ------------------------------------------------------------- saying so
/** "Logged!", or better: the entry that takes today's protein (or fiber) to
 *  its goal says that. Asked before the entry is added. */
function loggedMessage(entry: Pick<NewLog, "protein" | "fiber">): string {
  const totals = todaysTotals();
  const reaches = (macro: "protein" | "fiber", goal: number | undefined) =>
    !!goal && totals[macro] < goal && totals[macro] + (entry[macro] || 0) >= goal;
  const celebrate = (id: string) => {
    const bar = document.getElementById(id);
    if (bar) fireConfetti(bar);
  };
  if (reaches("protein", state.targets?.daily_protein)) {
    celebrate("bar-protein");
    return t("toast.proteinGoalReached");
  }
  if (reaches("fiber", state.targets?.daily_fiber)) {
    celebrate("bar-fiber");
    return t("toast.fiberGoalReached");
  }
  return t("toast.loggedSuccess");
}

/** For the forms that can log to a past day. That says which, and offers to
 *  show it (it is not the day on screen), unless its sheet is open under the
 *  form. Not loggedMessage: a past day does not reach today's goals. */
export function announceLoggedFood(entry: NewLog): void {
  const date = entry.log_date;
  if (!date || date === todayDate()) {
    showToast(loggedMessage(entry), "success");
    return;
  }
  const viewDay = { label: t("logDay.viewDay"), onClick: () => openDay({ date }) };
  showToast(t("dayDetail.loggedToDate", { date: shortDate(date) }), "success", isDayOpen(date) ? null : viewDay);
}

// ------------------------------------------------- without a form of their own
/** A meal suggestion, as the user sized it. */
export function logMealSuggestion(suggestion: Omit<NewLog, "food_name"> & { name: string }): void {
  if (blockIfDayLocked()) return;
  const { name, weight_g, calories, protein, carbs, fats, fiber, sugar, sodium, ingredients } = suggestion;
  const entry: NewLog = { food_name: name, weight_g, calories, protein, carbs, fats, fiber: fiber || 0, sugar: sugar || 0, sodium: sodium || 0, source: "ai", ingredients };
  showToast(loggedMessage(entry), "success");
  void submitNewLog(entry);
}

/** A saved meal tapped in the Pantry: one portion of it, with an Undo. A tap
 *  on a card is easy to make by mistake; but it is sent at once and undone by
 *  a delete, not held back, or a phone locked now would lose it.
 *  The calories logged; null when the day takes no more. */
export function logSavedItem(meal: SavedMeal): number | null {
  if (blockIfDayLocked()) return null;
  const entry = { ...oneServing(meal), saved_meal_id: meal.id };
  // Before it is logged, which draws the Pantry again.
  recordSavedMealUse(meal.id, new Date());
  // The server logs a saved meal whole: a recipe's one portion is sent as an
  // ordinary entry.
  logWithUndo(entry, servingsIn(meal) > 1 ? undefined : () => api.logSavedMeal(meal.id));
  return Math.round(entry.calories);
}

function logWithUndo(entry: NewLog, send?: Parameters<typeof logFood>[1]): void {
  const message = loggedMessage(entry);
  const { log } = logNow(entry, send);
  landQuietly(log);
  showToast(message, "success", {
    // Not common.undo, which in Romanian undoes a deletion.
    label: t("common.undoAction"),
    onClick: () => void unlog(log),
  });
}

/** An entry of the past week, now: the same food and portion. What was only
 *  true of that one stays behind (its day, "before training", the recipe it
 *  counted as cooked for the week's challenge). False if the day takes no more. */
export function logEntryAgain(log: FoodLog): boolean {
  if (blockIfDayLocked()) return false;
  const { food_name, weight_g, calories, protein, carbs, fats, fiber, sugar, sodium, ingredients } = log;
  const source = log.source === "ai" ? "ai" : "manual";
  logWithUndo({ food_name, weight_g, calories, protein, carbs, fats, fiber, sugar, sodium, ingredients: ingredients ?? undefined, source });
  return true;
}
