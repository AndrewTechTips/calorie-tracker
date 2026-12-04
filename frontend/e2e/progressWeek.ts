// The week the Progress e2e specs share (progressTrends, progressBento).
//
// The week is built FROM the food logs: app.js re-derives the trends' daily
// totals from state.logs on every render (src/progress/index.ts's syncLiveTotals), so a
// GET /trends answer that disagreed with the logs would be overwritten.
import type { components } from "../src/api/schema";

type Schemas = components["schemas"];

export const TARGET = 2200; // fixtures.targets.daily_calories
export const TODAY = new Date().toISOString().slice(0, 10);
/** n days before today, as YYYY-MM-DD. */
export const dateAgo = (n: number) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
export const shortDate = (date: string, locale = "en-US") =>
  new Date(`${date}T00:00:00`).toLocaleDateString(locale, { month: "short", day: "numeric" });
export const weekday = (date: string, locale = "en-US") => new Date(`${date}T00:00:00`).toLocaleDateString(locale, { weekday: "short" });

let logId = 0;
export const food = (
  name: string,
  daysAgo: number,
  calories: number,
  protein: number,
  carbs: number,
  fats: number,
  fiber: number,
): Schemas["DailyLogResponse"] => ({
  id: `l${++logId}`,
  food_name: name,
  weight_g: 100,
  calories,
  protein,
  carbs,
  fats,
  fiber,
  sodium: 0,
  sugar: 0,
  source: "manual",
  custom_food_saved: false,
  workout_tag: "regular",
  log_date: dateAgo(daysAgo),
  logged_at: `${dateAgo(daysAgo)}T12:00:00Z`,
});

/** Six days back to today: nothing 6 days ago, an over day, a short day the
 *  streak freeze bridges, three days on target, and nothing yet today. */
export function weekLogs() {
  return [
    food("Pizza", 5, 2600, 90, 300, 110, 5),
    food("Salad", 4, 1000, 40, 80, 50, 12),
    food("Chicken rice", 3, 1400, 110, 150, 30, 6),
    food("Oats", 3, 800, 30, 130, 15, 10),
    food("Chicken rice", 2, 1400, 110, 150, 30, 6),
    food("Pizza", 2, 750, 25, 90, 28, 2),
    food("Chicken rice", 1, 1400, 110, 150, 30, 6),
    food("Oats", 1, 700, 25, 110, 12, 9),
  ];
}

/** What GET /trends answers for those logs: the backend's own aggregation. */
export function trendsFor(logs: Schemas["DailyLogResponse"][]): Schemas["TrendsResponse"] {
  const days = [6, 5, 4, 3, 2, 1, 0].map((n) => {
    const date = dateAgo(n);
    const rows = logs.filter((l) => l.log_date === date);
    const sum = (k: "calories" | "protein" | "carbs" | "fats") => rows.reduce((s, l) => s + l[k], 0);
    const calories = sum("calories");
    return {
      date,
      calories,
      protein: sum("protein"),
      carbs: sum("carbs"),
      fats: sum("fats"),
      water_ml: 0,
      calories_burned: 0,
      adherent: rows.length > 0 && Math.abs(calories - TARGET) <= TARGET * 0.1,
    };
  });
  return { days, streak: 3 };
}

/** Serves `logs` (the week above by default) and the trends they make. */
export function seed(api: { logs: Schemas["DailyLogResponse"][]; trends: Schemas["TrendsResponse"] }, logs = weekLogs()) {
  api.logs = logs;
  api.trends = trendsFor(logs);
}

