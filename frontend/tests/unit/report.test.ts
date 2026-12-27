// The PDF report: what it says (model.ts), and where its pages break.
import { beforeEach, describe, expect, test, vi } from "vitest";

const bands: { page: number; bottom: number }[] = [];
vi.mock("../../src/report/draw", async (original) => {
  const draw = await original<typeof import("../../src/report/draw")>();
  return {
    ...draw,
    drawMeasurementGroup: (...args: Parameters<typeof draw.drawMeasurementGroup>) => {
      const [doc, cell] = args;
      bands.push({ page: doc.getCurrentPageInfo().pageNumber, bottom: cell.y + cell.height });
      draw.drawMeasurementGroup(...args);
    },
  };
});

import { buildReport } from "../../src/report/build";
import {
  dailyTotals,
  dayLabel,
  type FoodLog,
  firstDay,
  type Measurement,
  measurementGroups,
  num,
  printable,
  readingChange,
  type ReportData,
  reportStats,
  type Session,
  signed,
  withinDays,
  workoutBlocks,
} from "../../src/report/model";
import { counted } from "../../src/i18n/counted";
import { WORDS } from "../../src/report/words";

/** A local time on a day of December 2026. */
const at = (day: number, h = 12, m = 0) => new Date(2026, 11, day, h, m).toISOString();
const date = (day: number) => `2026-12-${String(day).padStart(2, "0")}`;
const food = (day: number, calories = 500, x: Partial<FoodLog> = {}) =>
  ({ id: "f", food_name: "Soup", weight_g: 100, calories, protein: 10, carbs: 5, fats: 5, source: "ai", log_date: date(day), logged_at: at(day), ...x }) as FoodLog;
const water = (day: number, amount_ml = 250) => ({ id: "w", amount_ml, log_date: date(day), logged_at: at(day) }) as ReportData["water"][number];
const weigh = (day: number, weight_kg: number, h = 8) => ({ id: "k", weight_kg, logged_at: at(day, h) }) as ReportData["weight"][number];
const measure = (name: string, day: number, value: number, unit = "cm") => ({ id: "m", name, value, unit, logged_at: at(day) }) as Measurement;
const session = (day: number, x: object = {}) =>
  ({ id: "s", name: null, session_date: date(day), started_at: at(day), calories_burned: null, sets: [], cardio: [], ...x }) as unknown as Session;
const set = (n: number, h = 18) => ({ exercise_name: "Squat", set_number: n, reps: 5, weight_kg: 100, rpe: 8, logged_at: at(20, h) });
const ride = (x: object = {}) => ({ machine: "treadmill", params: { speed_kmh: 10 }, duration_minutes: 30, calories_burned: 320, is_estimate: false, logged_at: at(20, 19), ...x });
const data = (x: Partial<ReportData> = {}): ReportData => ({ logs: [], water: [], weight: [], measurements: [], workouts: [], ...x });

describe("words", () => {
  test("count one, a few, and Romanian's twenty and up", () => {
    const { sets } = WORDS.en;
    expect([1, 2, 0].map(sets)).toEqual(["1 set", "2 sets", "0 sets"]);
    expect([0, 1, 2, 19, 20, 25, 100, 101, 119, 120].map((n) => counted(n, "set", "seturi", "ro"))).toEqual([
      "0 seturi", "1 set", "2 seturi", "19 seturi", "20 de seturi", "25 de seturi", "100 de seturi", "101 seturi", "119 seturi", "120 de seturi",
    ]);
  });
});

describe("as printed", () => {
  test("numbers follow the report's language, not the device's", () => {
    expect([num(2870.4, "en"), num(2870.4, "ro")]).toEqual(["2,870", "2.870"]);
    expect([num(12.345, "en", 1), num(12.345, "ro", 1)]).toEqual(["12.3", "12,3"]);
    expect([signed(2.5, "en"), signed(-2.5, "ro"), signed(-0.04, "en"), signed(0.04, "en")]).toEqual(["+2.5", "-2,5", "0.0", "0.0"]);
    expect(num(-0.4, "en")).toBe("0");
  });

  test("dates put the day first", () => {
    expect([dayLabel("2026-07-01", "en"), dayLabel("2026-07-01", "ro")]).toEqual(["1 Jul 2026", "1 iul. 2026"]);
  });

  test("a name keeps its accents, loses what the font cannot draw, and is never blank", () => {
    expect(printable("S\u0326orici cu ma\u0306ma\u0306liga\u0306")).toBe("Șorici cu mămăligă");
    expect(printable("Omletă 🍳 cu\nbrânză")).toBe("Omletă cu brânză");
    for (const name of ["寿司", "🍕", "🍕 !", "", null, undefined]) expect(printable(name)).toBe("—");
  });
});

describe("the chosen days", () => {
  test("start on a calendar day, across a month too", () => {
    expect([firstDay("2026-12-22", 2), firstDay("2026-03-01", 3), firstDay("2026-01-01", 7)]).toEqual(["2026-12-21", "2026-02-27", "2025-12-26"]);
  });

  test("leave out the part of an earlier day the server sends along", () => {
    const cut = withinDays(
      data({ logs: [food(20), food(21), food(22)], water: [water(20), water(22)], weight: [weigh(20, 80, 23), weigh(21, 81, 0)], measurements: [measure("Waist", 1, 80)] }),
      date(21),
    );
    expect(cut.logs.map((l) => l.log_date)).toEqual([date(21), date(22)]);
    expect(cut.water).toHaveLength(1);
    expect(cut.weight.map((w) => w.weight_kg)).toEqual([81]);
    expect(cut.measurements).toHaveLength(1);
  });
});

describe("the cards", () => {
  const stats = (d: ReportData, from = date(1)) => reportStats(d, dailyTotals(d.logs, d.water), from);

  test("average over days with food: a day with only water is active, not fasted", () => {
    const s = stats(data({ logs: [food(20, 2000), food(20, 500), food(21, 1500)], water: [water(22)] }));
    expect(s).toMatchObject({ calories: 2000, protein: 15, water: 250, activeDays: 3 });
  });

  test("nothing logged is no data, never zero", () => {
    expect(stats(data({ water: [water(22)] }))).toMatchObject({ calories: null, protein: null, weightChange: null });
    expect(stats(data({ weight: [weigh(20, 80)] })).weightChange).toBeNull();
  });

  test("weight goes from the first reading to the last, whatever order they came in", () => {
    expect(stats(data({ weight: [weigh(22, 81), weigh(20, 83), weigh(21, 90)] })).weightChange).toBe(-2);
  });

  test("workouts are those of the chosen days that had something in them", () => {
    const workouts = [
      session(1, { sets: [set(1), set(2)] }),
      session(20, { sets: [set(1)] }),
      session(21, { cardio: [ride()] }),
      session(21, { calories_burned: 200 }),
      session(22),
    ];
    expect(stats(data({ workouts }), date(20))).toMatchObject({ workouts: 3, sets: 1, cardioMinutes: 30 });
  });
});

describe("measurements", () => {
  test("one group per thing, whatever its case, current ones first", () => {
    const groups = measurementGroups([measure("waist", 1, 90), measure("Arm", 2, 35), measure("Waist ", 20, 85), measure("Zone", 20, 1)]);
    expect(groups.map((g) => [g.name, g.entries.length, g.change])).toEqual([["Waist", 2, -5], ["Zone", 1, null], ["Arm", 1, null]]);
  });

  test("readings in different units are never subtracted", () => {
    const [g] = measurementGroups([measure("Waist", 1, 90), measure("Waist", 2, 35, "in"), measure("Waist", 3, 34, "in")]);
    expect(g).toMatchObject({ sameUnit: false, change: null });
    expect([0, 1, 2].map((i) => g && readingChange(g, i))).toEqual([
      { step: null, total: null },
      { step: null, total: null },
      { step: -1, total: null },
    ]);
  });
});

describe("workouts", () => {
  test("cardio and burn-only sessions are in the log, in the order things happened", () => {
    const blocks = workoutBlocks(
      [session(22, { name: "Push 💪", calories_burned: 300 }), session(20, { sets: [set(2, 20), set(1, 18)], cardio: [ride()] }), session(21)],
      "ro",
      WORDS.ro,
    );
    expect(blocks.map((b) => b.label)).toEqual(["Antrenament  ·  20 dec. 2026", "Push  ·  22 dec. 2026  ·  300 kcal"]);
    expect(blocks[0]?.rows.map((r) => [r.time, r.name])).toEqual([["18:00", "Squat"], ["19:00", "Bandă"], ["20:00", "Squat"]]);
    expect(blocks[0]?.rows[1]).toMatchObject({ detail: "30 min  ·  10km/h  ·  320 kcal" });
    expect(blocks[1]?.rows).toEqual([]);
  });

  test("an estimate says it is one, and a typed activity keeps its name", () => {
    const [b] = workoutBlocks([session(20, { cardio: [ride({ machine: "Kayak", params: {}, is_estimate: true })] })], "en", WORDS.en);
    expect(b?.rows[0]).toMatchObject({ name: "Kayak", detail: "30 min  ·  320 kcal (estimate)" });
  });
});

describe("the pages", () => {
  beforeEach(() => {
    bands.length = 0;
  });
  const options = { days: 7, lang: "ro", today: date(22), targetCalories: 2200, now: new Date(2026, 11, 22, 15) } as const;

  test("an account with nothing logged still gets its cover", () => {
    expect(buildReport(data(), options).getNumberOfPages()).toBe(1);
  });

  test("a measurement never starts at the foot of a page with its readings on the next", () => {
    // Every number of readings before it, so some land exactly on the edge.
    for (let before = 1; before <= 24; before++) {
      const measurements = [
        ...Array.from({ length: before }, (_, i) => measure("Waist", 1, 80 + i)),
        ...["Arm", "Hip", "Neck"].map((name) => measure(name, 1, 40)),
      ];
      const doc = buildReport(data({ measurements }), options);
      // Page height 210 mm, 18 kept for the footer, one reading's row 9.
      for (const band of bands) expect(band.bottom + 9, `${before} readings, page ${band.page}`).toBeLessThan(210 - 18 + 0.5);
      expect(bands).toHaveLength(4);
      expect(doc.getNumberOfPages()).toBeLessThanOrEqual(3);
      bands.length = 0;
    }
  });
});
