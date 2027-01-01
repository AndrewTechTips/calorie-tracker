// The report: what it says (model.ts, contents.ts), and how its pages are laid
// out (pdf.ts), read back from what was written on them.
import { describe, expect, test, vi } from "vitest";

interface Written {
  page: number;
  text: string;
  left: number;
  right: number;
  y: number;
}
const written: Written[] = [];
vi.mock("jspdf", async (original) => {
  const real = await original<typeof import("jspdf")>();
  function jsPDF(options: object) {
    const doc = new real.jsPDF(options);
    const write = doc.text.bind(doc);
    doc.text = ((text: string, x: number, y: number, how?: { align?: string }) => {
      const width = doc.getTextWidth(text);
      const left = how?.align === "right" ? x - width : how?.align === "center" ? x - width / 2 : x;
      written.push({ page: doc.getCurrentPageInfo().pageNumber, text, left, right: left + width, y });
      return write(text, x, y, how as object);
    }) as typeof doc.text;
    return doc;
  }
  return { ...real, jsPDF };
});

import { counted } from "../../src/i18n/counted";
import { type Block, type Report, reportContents, type ReportOptions, type SectionId } from "../../src/report/contents";
import {
  bestSet,
  dailyTotals,
  dayLabel,
  type FoodLog,
  firstDay,
  type Measurement,
  measurementGroups,
  num,
  period,
  printable,
  type ReportData,
  type Session,
  signed,
  weekday,
  withinDays,
} from "../../src/report/model";
import { drawReport } from "../../src/report/pdf";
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
    expect([signed(2.5, "en"), signed(-2.5, "ro"), signed(-0.04, "en"), signed(0.04, "en")]).toEqual(["+2.5", "−2,5", "0.0", "0.0"]);
    expect(num(-0.4, "en")).toBe("0");
  });

  test("dates put the day first", () => {
    expect([dayLabel("2026-07-01", "en"), dayLabel("2026-07-01", "ro")]).toEqual(["1 Jul 2026", "1 iul. 2026"]);
    expect([weekday("2026-12-31", "ro"), weekday("2026-12-27", "en")]).toEqual(["Joi", "Sunday"]);
  });

  test("a period says only what its ends do not share", () => {
    expect(period("2026-12-25", "2026-12-31", "ro")).toBe("25–31 dec. 2026");
    expect(period("2026-11-28", "2026-12-04", "en")).toBe("28 Nov – 4 Dec 2026");
    expect(period("2026-12-26", "2027-01-01", "ro")).toBe("26 dec. 2026 – 1 ian. 2027");
    expect(period("2026-12-26", "2027-01-01", "ro", false)).toBe("26 dec. – 1 ian.");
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

describe("measurements", () => {
  test("one group per thing, whatever its case, current ones first", () => {
    const groups = measurementGroups([measure("waist", 1, 90), measure("Arm", 2, 35), measure("Waist ", 20, 85), measure("Zone", 20, 1)]);
    expect(groups.map((g) => [g.name, g.entries.length, g.first.value])).toEqual([["Waist", 2, 90], ["Zone", 1, 1], ["Arm", 1, 35]]);
  });
});

const targets: NonNullable<ReportOptions["targets"]> = {
  daily_calories: 2000,
  daily_protein: 150,
  daily_carbs: 200,
  daily_fats: 70,
  daily_fiber: 30,
  daily_water_ml: 2500,
  recent_days: [],
};
const say = (d: Partial<ReportData>, x: Partial<ReportOptions> = {}) => reportContents(data(d), { days: 7, lang: "en", today: date(22), targets, ...x });
const blocksOf = <K extends Block["kind"]>(report: Report, id: SectionId, kind: K) =>
  (report.sections.find((s) => s.id === id)?.blocks ?? []).filter((b): b is Extract<Block, { kind: K }> => b.kind === kind);
const plain = (text: string | undefined) => text?.replaceAll("\u00a0", " ");
const lead = (report: Report) => plain(blocksOf(report, "summary", "lead")[0]?.text);
const figures = (report: Report) => blocksOf(report, "summary", "figures")[0]?.items.map((f) => `${f.value} ${f.label}`);

describe("the summary", () => {
  test("averages the finished days with food: not today, nor a day with only water", () => {
    const report = say({ logs: [food(20, 2000), food(20, 500), food(21, 1500), food(22, 100)], water: [water(19, 1000), water(20, 2000), water(22, 100)] });
    expect(figures(report)).toEqual(["2,000 kcal a day on average", "15 g protein a day", "1.5 L water a day"]);
    expect(blocksOf(report, "nutrition", "heading")[0]?.note).toBe(WORDS.en.nutrition.withoutToday);
  });

  test("today counts when it is all there is", () => {
    const report = say({ logs: [food(22, 1900)] });
    expect(figures(report)?.[0]).toBe("1,900 kcal a day on average");
    expect(blocksOf(report, "nutrition", "heading")[0]?.note).toBeUndefined();
  });

  test("says what was logged and what went well, never what did not", () => {
    expect(lead(say({ logs: [food(20, 2000), food(21, 900)] }))).toBe("Meals logged on 2 days. Calories on target on 1 day.");
    expect(lead(say({ logs: [food(20, 900)] }, { lang: "ro" }))).toBe("Mese notate în 1 zi.");
  });

  test("an account with nothing logged gets one kind sentence and no empty tables", () => {
    const report = say({});
    expect(report.sections.map((s) => s.id)).toEqual(["summary"]);
    expect(lead(report)).toBe(WORDS.en.nothing);
  });

  test("a day's bar keeps the target it had, and the caption then names none", () => {
    const report = say({ logs: [food(21, 1700), food(22, 1800)] }, { targets: { ...targets, recent_days: [{ date: date(21), calories: 1700, target: 1700 }] } });
    const [bars] = blocksOf(report, "summary", "bars");
    expect(bars?.bars.slice(-2).map((b) => [b.calories, b.target])).toEqual([[1700, 1700], [1800, 2000]]);
    expect(bars?.caption).toBe(WORDS.en.band(null));
    expect(bars?.bars).toHaveLength(7);
  });
});

describe("thirty and ninety days", () => {
  const recent_days = Array.from({ length: 60 }, (_, i) => ({ date: firstDay(date(22), i + 1), calories: 2000, target: 2000 }));
  test("take the calories from the days' totals, by week, and no meals", () => {
    const report = say({ logs: recent_days.slice(0, 7).map((_, i) => food(22 - i, 2000)) }, { days: 30, targets: { ...targets, recent_days } });
    expect(lead(report)).toBe("Meals logged on 30 days. Calories on target on 30 days.");
    const [weeks] = blocksOf(report, "nutrition", "table");
    expect(weeks?.rows.map((r) => r[1])).toEqual(["2", "7", "7", "7", "7"]);
    expect(weeks?.rows[0]?.[0]).toBe("23–24 Nov");
    expect(report.sections.some((s) => s.id === "meals")).toBe(false);
  });

  test("an exercise is one row, under either of its names, with its heaviest set", () => {
    const bench = (day: number, name: string, weight_kg: number) => session(day, { sets: [{ ...set(1), exercise_name: name, weight_kg, reps: 6 }] });
    const report = say({ workouts: [bench(1, "Bench Press", 60), bench(5, "Bench press", 70), bench(9, "bench press", 65)] }, { days: 30 });
    expect(blocksOf(report, "training", "rows")[0]?.rows).toEqual([{ name: "Bench press", about: "3 workouts, 3 sets", value: "70 kg × 6", note: "heaviest set" }]);
    expect(blocksOf(report, "training", "table")[0]?.rows).toHaveLength(3);
  });
});

describe("weight", () => {
  test("the line goes back ninety days, the weigh-ins listed are the period's", () => {
    const old = { ...weigh(1, 85), logged_at: new Date(2026, 9, 10, 8).toISOString() };
    const report = say({ weight: [weigh(22, 81), weigh(20, 82), old] });
    expect(blocksOf(report, "body", "heading")[0]).toMatchObject({ text: "Weight: 81.0 kg", note: "−4.0 kg since 10 Oct" });
    expect(blocksOf(report, "body", "line")[0]?.points.map((p) => p.value)).toEqual([85, 82, 81]);
    expect(blocksOf(report, "body", "readings")[0]?.items.map((i) => i.value)).toEqual(["82.0 kg", "81.0 kg"]);
  });
  test("one reading is a fact, not a line", () => {
    const report = say({ weight: [weigh(20, 82)] });
    expect(blocksOf(report, "body", "line")).toEqual([]);
    expect(blocksOf(report, "body", "heading")[0]).toMatchObject({ text: "Weight: 82.0 kg", note: "20 Dec 2026" });
  });
});

describe("workouts", () => {
  const groups = (workouts: Session[], lang: "en" | "ro" = "en") => blocksOf(say({ workouts }, { lang }), "training", "groups")[0]?.groups;

  test("one row per exercise, newest workout first, each with how it was done", () => {
    const sets = [set(2, 20), { ...set(1, 18), weight_kg: 80, reps: 8 }];
    const shown = groups([session(20, { sets, cardio: [ride()] }), session(21, { name: "Push 💪", calories_burned: 300 }), session(22)], "ro");
    expect(shown?.map((g) => [g.title, g.value])).toEqual([["Push", "Luni, 21 dec."], ["Antrenament", "Duminică, 20 dec."]]);
    expect(shown?.[0]?.rows).toEqual([{ name: "Activitate", value: "300 kcal", note: "consumate, estimare" }]);
    expect(shown?.[1]?.rows).toEqual([
      { name: "Genuflexiuni cu bara", about: "2 seturi: 8, 5 repetări, 80–100 kg", value: "100 kg × 5", note: "cel mai greu set" },
      { name: "Bandă", about: "30 min, 10km/h", value: "320 kcal", note: "consumate" },
    ]);
  });

  test("without a weight the most repetitions stand out, and a held one is in seconds", () => {
    const of = (exercise_name: string, reps: number) => ({ ...set(1), exercise_name, reps, weight_kg: 0 });
    const shown = groups([session(20, { sets: [of("Push-up", 15), of("Push-up", 12), of("Plank", 60)] })]);
    expect(shown?.[0]?.rows.map((r) => [r.about, r.value])).toEqual([["2 sets: 15, 12 reps", "15 reps"], ["1 set: 60 seconds", "60 s"]]);
    expect(bestSet([])).toBeNull();
  });

  test("those of the chosen days, and a typed activity keeps its name", () => {
    const shown = groups([session(1, { sets: [set(1)] }), session(20, { cardio: [ride({ machine: "Kayak", params: {}, is_estimate: true })] })]);
    expect(shown).toHaveLength(1);
    expect(shown?.[0]?.rows[0]).toEqual({ name: "Kayak", about: "30 min", value: "320 kcal", note: "burned, estimate" });
  });
});

test("the last page says how many foods the AI priced", () => {
  const report = say({ logs: [food(20), food(20, 300, { source: "manual" })] });
  expect(blocksOf(report, "about", "text")[0]?.text).toContain("1 of the 2 foods was");
  expect(blocksOf(say({ logs: [food(20)] }, { days: 30 }), "about", "text")[0]?.text).toContain("1 of the 1 foods of the last 7 days");
  expect(dailyTotals([food(20), food(20, 300)], [])[0]?.meals).toBe(2);
});

describe("the pages", () => {
  const draw = (report: Report) => {
    written.length = 0;
    return drawReport(report);
  };
  const LONG = "Piept de pui la grătar cu orez basmati, salată de varză și sos de iaurt cu usturoi";
  const full = (meals: number): Partial<ReportData> => ({
    logs: Array.from({ length: meals }, (_, i) => food(16 + (i % 7), 400, { food_name: i % 3 ? "Supă" : LONG, logged_at: at(16 + (i % 7), 8 + (i % 12)) })),
    water: [water(20)],
    weight: [weigh(16, 82), weigh(19, 81.5), weigh(22, 81)],
    measurements: ["Talie", "Piept", "Circumferința coapsei drepte la jumătatea distanței"].map((name) => measure(name, 20, 90)),
    workouts: Array.from({ length: 7 }, (_, i) =>
      session(16 + i, { name: i % 2 ? LONG : "Picioare", ended_at: at(16 + i, 13), sets: ["Squat", "Bench Press", "Exercițiul meu cu un nume foarte lung, de la sală"].flatMap((exercise_name) => [1, 2, 3, 4, 5, 6].map((n) => ({ ...set(n), exercise_name }))) }),
    ),
  });

  test("nothing is written over the edge, over the foot, or over something else", () => {
    for (const lang of ["ro", "en"] as const) {
      for (const days of [7, 30, 90]) {
        for (const meals of [1, 9, 30, 31, 32, 33]) {
          draw(say(full(meals), { days, lang }));
          for (const a of written) {
            expect(a.left, a.text).toBeGreaterThan(10.5);
            expect(a.right, a.text).toBeLessThan(137.5);
            expect(a.y, a.text).toBeLessThan(202);
          }
          for (const a of written) {
            const over = written.find((b) => b !== a && b.page === a.page && Math.abs(b.y - a.y) < 2.4 && a.left < b.right - 0.1 && b.left < a.right - 0.1);
            expect(over?.text, `over "${a.text}", ${lang} ${days} ${meals}`).toBeUndefined();
          }
        }
      }
    }
  });

  test("a day's name is never the last thing on its page", () => {
    for (let meals = 1; meals <= 40; meals++) {
      draw(say(full(meals), { lang: "ro" }));
      written.forEach((a, i) => {
        if (!/^(Luni|Marți|Miercuri|Joi|Vineri|Sâmbătă|Duminică), \d+ dec\./.test(a.text)) return;
        const after = written.slice(i + 1).find((b) => b.y > a.y + 3 || b.page !== a.page);
        expect(after?.page, `${a.text}, ${meals} meals`).toBe(a.page);
      });
    }
  });

  test("an account with nothing logged gets one page", () => {
    expect(draw(say({})).getNumberOfPages()).toBe(1);
  });
});
