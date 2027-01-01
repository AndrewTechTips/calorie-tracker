// Settings → Your report: everything it needs, then the report on the screen.
// Its code (src/report/) is loaded the first time.
import { api } from "../api/api";
import { styled } from "../app/screenStyles";
import { state, todayDate } from "../data/appState";
import { thisVisit } from "../data/accountStorage";
import { type Lang, t } from "../i18n/runtime";
import { addDays } from "../lib/dates";

/** The server's "last N days" goes by the hour: one more, and the report cuts
 *  by the calendar. Meals and water are kept for a week. */
const MEAL_DAYS = 7;
const WEIGHT_DAYS = 91;

async function reportData(from: string) {
  const [logs, water, weight, measurements, workouts] = await Promise.all([
    api.listLogs(MEAL_DAYS),
    api.listWaterHistory(MEAL_DAYS),
    api.listWeight(WEIGHT_DAYS),
    api.listMeasurements(),
    api.listWorkoutSessions({ start: from }),
  ]);
  return { logs, water, weight, measurements, workouts };
}

/** Nothing opens if someone else is signed in by the time it is ready. Fails
 *  with a message to show. */
export async function viewReport(days: number, lang: Lang): Promise<void> {
  const here = thisVisit();
  const today = todayDate();
  const targets = state.targets;
  const [{ showReport }, data] = await Promise.all([
    // The browser's own words for this name a file, not the problem.
    styled(import("../report/mount")).catch(() => {
      throw new Error(t("api.unreachable"));
    }),
    reportData(addDays(today, 1 - days)),
  ]);
  if (!here()) return;
  try {
    showReport(data, { days, lang, today, targets });
  } catch (error) {
    console.error("The report could not be made", error);
    throw new Error(t("export.exportFailed"));
  }
}
