// Local-calendar date helpers shared by the boot modules and the lazily loaded
// pdfExport.js. "Local" means the device's own time zone, the same day the
// user sees on the dashboard.
export const pad2 = (n: number | string): string => String(n).padStart(2, "0");

/** YYYY-MM-DD for `d` in the device's local time zone. */
export const localDateStr = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
