// Opens the report, loaded the first time one is asked for. The view comes
// after the Settings sheet in the page, so it opens over it.
import "../../css/report.css";
import { mountIsland } from "../react/island";
import { reportContents, type ReportOptions } from "./contents";
import type { ReportData } from "./model";
import { ReportView } from "./ReportView";
import { openReport } from "./reportStore";

export function showReport(data: ReportData, options: ReportOptions): void {
  const report = reportContents(data, options);
  if (!document.getElementById("report-root")) {
    const host = document.createElement("div");
    host.id = "report-root";
    document.body.append(host);
    mountIsland(host, ReportView, {});
  }
  openReport({ report, days: options.days, today: options.today });
}
