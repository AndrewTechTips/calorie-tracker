// Settings → Export data: everything the report needs, the PDF, the download
// and a copy for the archive. The PDF code and its library (src/report/) are
// loaded the first time.
import { api } from "../api/api";
import { calorieTarget, todayDate } from "../data/appState";
import { thisVisit } from "../data/accountStorage";
import { type Lang, t } from "../i18n/runtime";
import { saveFile } from "../lib/shareFile";
import { refreshArchiveUsage } from "./archiveStore";
import { archivePdfReport } from "./pdfArchive";

async function reportData(days: number) {
  const [logs, water, weight, measurements, workouts] = await Promise.all([
    api.listLogs(days),
    api.listWaterHistory(days),
    api.listWeight(days),
    api.listMeasurements(),
    api.listWorkoutSessions(),
  ]);
  return { logs, water, weight, measurements, workouts };
}

/** False if someone else is signed in by the time it is ready: nothing is
 *  saved. Fails with a message to show. */
export async function exportReport(days: number, lang: Lang): Promise<boolean> {
  const here = thisVisit();
  const today = todayDate();
  const targetCalories = calorieTarget();
  const [{ buildReport }, data] = await Promise.all([
    // The browser's own words for this name a file, not the problem.
    import("../report/build").catch(() => {
      throw new Error(t("api.unreachable"));
    }),
    reportData(days),
  ]);
  if (!here()) return false;
  let blob: Blob;
  try {
    blob = buildReport(data, { days, lang, today, targetCalories }).output("blob");
  } catch (error) {
    console.error("The report could not be made", error);
    throw new Error(t("export.exportFailed"));
  }
  const filename = `iron-log-export-${today}.pdf`;
  saveFile(blob, filename);
  // Kept if it can be; the download above is what was asked for.
  void archivePdfReport({ blob, filename, days, lang }).then((kept) => {
    if (kept) void refreshArchiveUsage();
  });
  return true;
}
