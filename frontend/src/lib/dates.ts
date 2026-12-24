// Local-calendar date helpers shared by the boot modules and the lazily loaded
// src/report/. "Local" means the device's own time zone, the same day the
// user sees on the dashboard.
export const pad2 = (n: number | string): string => String(n).padStart(2, "0");

/** YYYY-MM-DD for `d` in the device's local time zone. */
export const localDateStr = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const DAY_MS = 86_400_000;
const atUtc = (date: string) => Date.parse(`${date}T00:00:00Z`);
/** `n` days after a YYYY-MM-DD, whatever the clocks do in between. */
export const addDays = (date: string, n: number): string => new Date(atUtc(date) + n * DAY_MS).toISOString().slice(0, 10);
/** From one YYYY-MM-DD to a later one. */
export const daysBetween = (from: string, to: string): number => Math.round((atUtc(to) - atUtc(from)) / DAY_MS);
