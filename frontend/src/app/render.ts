// Draws what changed in the state (src/data/appState.ts), everywhere it
// shows (was js/app.js's render). Every change to the state ends here.
import { ollieTaps } from "../coach/ollieTaps";
import { PetHud } from "../coach/petModel";
import { checkBadges } from "../coach/wardrobe";
import { fadeOutSkeleton } from "../components/skeleton";
import { biggest, weekAdherence } from "../dashboard/adherence";
import { openedBefore, wasAway } from "../dashboard/comeback";
import { showDay } from "../dashboard/day";
import { showJournal } from "../dashboard/journal";
import { paintLogAgain } from "../dashboard/logAgain";
import { bestStreak, dayTotals, streakOn } from "../dashboard/streak";
import { showWater } from "../dashboard/water";
import { calorieTarget, state, todayDate, todaysLogs, todaysTotals } from "../data/appState";
import { publishState } from "../data/cacheBridge";
import { logsPainted } from "../log/dayDetail";
import { syncFoodNames } from "../log/foodNames";
import { setDayLockContext } from "../log/scan";
import { feedReadyNow, renderPantry } from "../pantry/library";
import { showHeader } from "../shell/whoIsIn";
import { getSessions } from "../train/sessionsStore";
import { coachContext, discoverContext, progress, suggesterContext, suggesterDayLock } from "./lazy";

/** What a change can touch. */
export type Changed = "logs" | "water" | "targets" | "savedMeals";

/** The ring and the macros. */
export function paintDay(): void {
  const targets = state.targets && { ...state.targets, daily_calories: calorieTarget() };
  showDay({ targets, logs: todaysLogs(), ended: !!state.dayState?.ended, comeback: isComeback() });
}
function isComeback(): boolean {
  const { targets, logs } = state;
  const opened = openedBefore(todayDate());
  // A server from before 6.13 does not say which days have food in them.
  if (!targets?.recent_days) return false;
  const food = [...targets.recent_days.map((day) => day.date), ...logs.map((log) => log.log_date)].reduce((last, date) => (date > last ? date : last), "");
  return wasAway({ food: food || null, opened, joined: targets.created_at?.slice(0, 10) ?? null }, todayDate());
}
export function paintJournal(highlight?: string): void {
  showJournal(todaysLogs(), highlight);
}

/** `highlight` is the log to point out. `changed` is what may have: leave it
 *  out and everything is drawn, which is only slower. Name it only where it
 *  is plain that nothing else did, or a screen stays out of date. */
export function render(highlight?: string, changed?: readonly Changed[]): void {
  publishState(state);
  if (!state.targets) return; // signed out, or nothing has loaded yet
  const touched = (...parts: Changed[]) => !changed || parts.some((part) => changed.includes(part));
  fadeOutSkeleton("dashboard-skeleton");

  if (touched("logs", "targets")) paintDay();
  if (touched("water", "targets")) showWater(state.water);
  if (touched("logs")) {
    paintJournal(highlight);
    logsPainted(highlight);
    progress?.syncLiveTotals(state.logs);
  }
  if (touched("savedMeals")) {
    renderPantry();
    syncFoodNames();
  }
  if (touched("logs", "savedMeals")) paintLogAgain();
  showHeader(state.targets, currentStreak());
  tellOthers(touched("logs", "targets", "savedMeals"));
}

/** Everyone who works with today's numbers without holding them. */
function tellOthers(foodChanged: boolean): void {
  const { targets, water, dayState } = state;
  if (!targets) return;
  const logs = todaysLogs();
  const eaten = todaysTotals();
  const budget = calorieTarget();
  const left = {
    calories: budget - eaten.calories,
    protein: (targets.daily_protein || 0) - eaten.protein,
    carbs: (targets.daily_carbs || 0) - eaten.carbs,
    fats: (targets.daily_fats || 0) - eaten.fats,
  };
  const week = weekAdherence(state.logs, targets, pastDays());
  const top = biggest(logs);

  // Ollie. Past the target is only full; with no target there is nothing to
  // measure, which is not the same as empty.
  const share = (amount: number, target: number) => (target ? Math.min(100, (amount / target) * 100) : null);
  PetHud.render({ caloriesPct: share(eaten.calories, budget), waterPct: share(water.total_ml, water.target_ml) });
  // His face, on Progress too: not state.pet's, which is the hearts' alone.
  progress?.setPulsePet({ ...state.pet, mood: PetHud.getMood() });
  if (foodChanged) checkBadges({ taps: ollieTaps(), workouts: getSessions().length, savedMeals: state.savedMeals.length, meals: state.logs.length, bestStreak: bestStreak(streakDays(), todayDate()) });

  coachContext.push({
    caloriesLeft: left.calories,
    targetCalories: budget,
    streak: currentStreak(),
    weekAdherentDays: week.adherentDays,
    weekLoggedDays: week.loggedDays,
    waterMl: water.total_ml,
    waterTargetMl: water.target_ml,
    topFoodName: top?.food_name ?? null,
    topFoodCalories: top?.calories ?? 0,
    proteinLeft: left.protein,
    proteinTarget: targets.daily_protein || 0,
    loggedToday: logs.length > 0,
  });
  discoverContext.push({
    remaining: left,
    goalType: targets.goal_type || "maintain",
    // A meal marked as before or after a workout is the sign of one here.
    trainedToday: logs.some((log) => log.workout_tag && log.workout_tag !== "regular"),
    loggedToday: logs.length > 0,
  });
  suggesterContext.push({ remainingCalories: left.calories, remainingProtein: left.protein, remainingCarbs: left.carbs, remainingFats: left.fats });
  if (foodChanged) feedReadyNow(left); // ranks the saved meals again

  setDayLockContext(dayState);
  suggesterDayLock.push(!!dayState?.ended);
}

/** The days behind, but not today: it is judged by the target it has now. */
const pastDays = () => (state.targets?.recent_days ?? []).filter((day) => day.date < todayDate());

/** The day streak: Ollie's, the header's and the one in Settings. */
export const currentStreak = (): number => streakOn(streakDays(), todayDate()).days;
const streakDays = () => dayTotals(pastDays(), state.logs, state.targets, todayDate());
