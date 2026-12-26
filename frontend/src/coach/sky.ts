// What the sky over Ollie's grove is doing (Grove.tsx draws it): his place
// has the hour and the season of yours. No weather, no location: the length of
// the day comes from the date, for the middle of Europe.

export type Sky = "dawn" | "day" | "dusk" | "night";
export interface Heavens {
  sky: Sky;
  snow: boolean;
  /** Where the sun or the moon is, in % of the picture. */
  x: number;
  y: number;
}

/** Hours of the clock at which the sun comes up and goes down. */
export function sunHours(at: Date): { up: number; down: number } {
  const day = (Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) - Date.UTC(at.getFullYear(), 0, 1)) / 864e5;
  const half = (12.2 + 3.4 * Math.cos((2 * Math.PI * (day - 171)) / 365.25)) / 2;
  // Clocks an hour ahead move noon with them.
  const winter = new Date(at.getFullYear(), 0, 1).getTimezoneOffset();
  const noon = 12.3 + (winter - at.getTimezoneOffset()) / 60;
  return { up: noon - half, down: noon + half };
}

const BEFORE = 0.7;
const AFTER = 1.2;

export function heavensAt(at: Date): Heavens {
  const hour = at.getHours() + at.getMinutes() / 60;
  const { up, down } = sunHours(at);
  const snow = at.getMonth() === 11 || at.getMonth() < 2;
  const over = (from: number, to: number) => (hour - from) / (to - from);
  if (hour >= up - BEFORE && hour < up + AFTER) return { sky: "dawn", snow, x: 25, y: 55 - 16 * over(up - BEFORE, up + AFTER) };
  if (hour > down - AFTER && hour <= down + BEFORE) return { sky: "dusk", snow, x: 75, y: 39 + 16 * over(down - AFTER, down + BEFORE) };
  // Across, a little higher at noon, and never behind the hearts.
  if (hour >= up && hour <= down) {
    const along = over(up + AFTER, down - AFTER);
    return { sky: "day", snow, x: 22 + 56 * along, y: 27 - 5 * Math.sin(Math.PI * along) };
  }
  return { sky: "night", snow, x: 74, y: 22 };
}
