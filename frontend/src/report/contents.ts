// What the report says, in order, as plain blocks of text and figures. The
// screen (ReportView.tsx) and the PDF (pdf.ts) both draw exactly this. Pure.
import { dayTotals, type DayTotal, onTarget } from "../dashboard/streak";
import { type Lang, translate } from "../i18n/runtime";
import { machineLabelKey, paramsSummary } from "../train/cardioModel";
import { exerciseNamed, keyOf, nameOf } from "../train/exercises/find";
import {
  bestSet,
  byExercise,
  clock,
  dailyTotals,
  dayLabel,
  dayOf,
  type DayTotals,
  firstDay,
  measurementGroups,
  minutesOf,
  num,
  oldestFirst,
  period,
  printable,
  type ReportData,
  type Session,
  shortDay,
  signed,
  weekday,
  withinDays,
} from "./model";
import { WORDS } from "./words";

/** The days whose meals are kept (config.py's retention_days). */
export const MEAL_DAYS = 7;
/** How far back the weight's line goes, whatever the report's own days. */
export const WEIGHT_DAYS = 90;

export interface Figure {
  value: string;
  label: string;
}
export interface Row {
  name: string;
  about?: string;
  value?: string;
  note?: string;
}
export interface Group {
  title: string;
  value?: string;
  rows: Row[];
}
export interface Bar {
  /** The day's short name; nothing when there are too many to name. */
  label: string;
  date: string;
  /** Null: nothing logged that day. */
  calories: number | null;
  written: string;
  target: number | null;
}
export interface Meter {
  name: string;
  value: string;
  target?: string;
  /** How much of the target, 0 to 1. */
  part?: number;
}
export type Block =
  | { kind: "lead"; text: string }
  | { kind: "text"; text: string }
  | { kind: "heading"; text: string; note?: string }
  | { kind: "figures"; items: Figure[] }
  | { kind: "bars"; bars: Bar[]; caption: string; ends: [string, string] }
  | { kind: "meters"; rows: Meter[] }
  | { kind: "table"; head: string[]; rows: string[][]; /** Columns of words, on the left. */ words: number }
  | { kind: "line"; points: { day: number; value: number }[]; from: Figure; to: Figure }
  | { kind: "readings"; items: Figure[] }
  | { kind: "rows"; rows: Row[] }
  | { kind: "groups"; groups: Group[]; tone: "food" | "training" };

export type SectionId = "summary" | "nutrition" | "body" | "training" | "meals" | "about";
export interface Section {
  id: SectionId;
  title: string;
  note?: string;
  blocks: Block[];
}
export interface Report {
  lang: Lang;
  title: string;
  period: string;
  sections: Section[];
}

export interface ReportTargets {
  daily_calories: number;
  daily_protein: number;
  daily_carbs: number;
  daily_fats: number;
  daily_fiber: number;
  daily_water_ml: number;
  temp_calorie_override?: number | null;
  temp_override_date?: string | null;
  recent_days: readonly DayTotal[];
}
export interface ReportOptions {
  days: number;
  lang: Lang;
  /** Today, as the account's day (appState's), "YYYY-MM-DD". */
  today: string;
  targets?: ReportTargets | null;
}

const mean = (values: readonly number[]): number | null => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);
/** A number never ends a line, away from what it counts. */
const together = (text: string) => text.replace(/(\d) (?=\p{L})/gu, "$1\u00a0");
const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
const listed = (parts: readonly (string | null | undefined | false)[]) => parts.filter(Boolean).join(", ");

export function reportContents(everything: ReportData, { days, lang, today, targets }: ReportOptions): Report {
  const w = WORDS[lang];
  const n = (value: number, max = 0, min = 0) => num(value, lang, max, min);
  const from = firstDay(today, days);
  const data = withinDays(everything, from);
  const week = withinDays(everything, firstDay(today, Math.min(days, MEAL_DAYS)));
  const sections: Section[] = [];

  /** Today is not over: it would pull every average down. Unless it is all
   *  there is. */
  const finished = <T extends { date: string }>(list: readonly T[]): T[] => {
    const past = list.filter((d) => d.date < today);
    return past.length ? past : [...list];
  };

  // --- Calories, day by day -------------------------------------------------
  const calories = [...dayTotals(targets?.recent_days ?? [], week.logs, targets, today).values()]
    .filter((d) => d.date >= from && d.date <= today && d.calories > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const calorieAverage = mean(finished(calories).map((d) => d.calories));
  const good = calories.filter((d) => onTarget(d.calories, d.target)).length;

  const bars = (): Extract<Block, { kind: "bars" }> => {
    const known = new Map(calories.map((d) => [d.date, d]));
    const list = Array.from({ length: days }, (_, i): Bar => {
      const date = firstDay(today, days - i);
      const day = known.get(date);
      return {
        date,
        label: days > MEAL_DAYS ? "" : weekday(date, lang).slice(0, 3),
        calories: day?.calories ?? null,
        written: day ? n(day.calories) : "",
        target: (day?.target ?? targets?.daily_calories) || null,
      };
    });
    const wanted = new Set(list.map((b) => b.target));
    const [only] = wanted;
    return { kind: "bars", bars: list, caption: w.band(wanted.size === 1 && only ? n(only) : null), ends: [shortDay(from, lang), shortDay(today, lang)] };
  };

  // --- Each day's food and water, for as long as they are kept --------------
  const totals = dailyTotals(week.logs, week.water);
  const fed = finished(totals.filter((d) => d.meals > 0));
  const drunk = finished(totals.filter((d) => d.water > 0));
  const average = (key: Exclude<keyof DayTotals, "date">) => mean(fed.map((d) => d[key]));
  const water = mean(drunk.map((d) => d.water));
  const liters = (ml: number) => `${n(ml / 1000, 1, 1)} L`;

  // --- Weight and measurements ----------------------------------------------
  const allWeights = oldestFirst(everything.weight).filter((x) => dayOf(x.logged_at) >= firstDay(today, WEIGHT_DAYS));
  const decimals = allWeights.some((x) => Math.abs(x.weight_kg * 10 - Math.round(x.weight_kg * 10)) > 1e-6) ? 2 : 1;
  const kg = (value: number) => `${n(value, decimals, decimals)} kg`;
  const weights = oldestFirst(data.weight);
  const [firstWeight, lastWeight] = [weights[0], weights.at(-1)];
  const weightChange = firstWeight && lastWeight && weights.length > 1 ? `${signed(lastWeight.weight_kg - firstWeight.weight_kg, lang)} kg` : null;

  // --- Training -------------------------------------------------------------
  const sessions = [...data.workouts].sort((a, b) => b.session_date.localeCompare(a.session_date) || Date.parse(b.started_at) - Date.parse(a.started_at));
  const sets = sessions.flatMap((s) => s.sets ?? []);
  const minutes = (total: number) => (total >= 60 ? `${Math.floor(total / 60)} h${total % 60 ? ` ${total % 60} min` : ""}` : `${total} min`);
  const nameOfSession = (s: Session) => {
    const name = printable(s.name);
    return name === "—" ? w.training.workout : name;
  };
  const best = (name: string, list: Session["sets"]): Pick<Row, "value" | "note"> => {
    const top = bestSet(list);
    if (!top) return {};
    if (exerciseNamed(name)?.unit === "time") return { value: `${n(top.reps)} s`, note: w.training.best };
    if (!top.weight_kg) return { value: w.training.repsOf(top.reps), note: w.training.best };
    return { value: `${n(top.weight_kg, 2)} kg × ${top.reps}`, note: w.training.heaviest };
  };
  const exerciseRow = ({ name, sets: list }: { name: string; sets: Session["sets"] }): Row => {
    const counts = list.map((s) => s.reps).join(", ");
    const loads = list.map((s) => s.weight_kg).filter((x) => x > 0);
    const [low, high] = [Math.min(...loads), Math.max(...loads)];
    const how = exerciseNamed(name)?.unit === "time" ? w.training.seconds(counts) : w.training.reps(counts);
    const load = loads.length ? `${low < high ? `${n(low, 2)}–` : ""}${n(high, 2)} kg` : null;
    return { name: printable(nameOf(name, lang)), about: `${w.sets(list.length)}: ${listed([how, load])}`, ...best(name, list) };
  };
  const machine = (id: string) => {
    const label = machineLabelKey(id);
    return label ? translate(label, undefined, lang) : printable(id);
  };
  const burned = (kcal: number | null | undefined, estimate: boolean): Pick<Row, "value" | "note"> =>
    kcal ? { value: `${n(kcal)} kcal`, note: estimate ? w.training.estimate : w.training.burned } : {};
  const inPeriod = (date: string) => `${weekday(date, lang)}, ${shortDay(date, lang)}`;

  // ------------------------------------------------------------ The summary
  const figures: Figure[] = [];
  if (calorieAverage !== null) figures.push({ value: `${n(calorieAverage)} kcal`, label: w.perDay.calories });
  if (days <= MEAL_DAYS) {
    const protein = average("protein");
    if (protein !== null) figures.push({ value: `${n(protein)} g`, label: w.perDay.protein });
    if (water !== null) figures.push({ value: liters(water), label: w.perDay.water });
  } else {
    if (calories.length) figures.push({ value: `${calories.length}`, label: w.daysLogged(calories.length) });
    if (weightChange) figures.push({ value: weightChange, label: w.weightChange(days) });
  }
  if (sessions.length) figures.push({ value: `${sessions.length}`, label: w.workoutsLabel(sessions.length) });

  const measured = measurementGroups(everything.measurements);
  const lead = [
    calories.length ? w.mealsIn(w.days(calories.length)) : "",
    good ? w.onTarget(w.days(good)) : "",
    sessions.length ? w.trained(listed([w.workouts(sessions.length), sets.length ? w.sets(sets.length) : null])) : "",
  ].filter(Boolean);
  const empty = !lead.length && !allWeights.length && !measured.length && !drunk.length;
  sections.push({
    id: "summary",
    title: w.title(days),
    blocks: [
      { kind: "lead", text: empty ? w.nothing : together(lead.join(" ")) },
      ...(calories.length ? [bars()] : []),
      ...(figures.length ? [{ kind: "figures" as const, items: figures }] : []),
    ],
  });

  // ------------------------------------------------------------- Nutrition
  const blocks: Block[] = [];
  if (fed.length || drunk.length) {
    const t = w.nutrition;
    const meter = (name: string, value: number | null, unit: string, target?: number | null): Meter[] =>
      value === null
        ? []
        : [{ name, value: `${n(value)} ${unit}`, ...(target ? { target: t.of(`${n(target)} ${unit}`), part: Math.min(1, value / target) } : {}) }];
    const leftToday = totals.some((d) => d.date === today) && [...fed, ...drunk].every((d) => d.date < today);
    blocks.push(
      { kind: "heading", text: days > MEAL_DAYS ? t.lastWeek : t.averages, note: leftToday ? t.withoutToday : undefined },
      {
        kind: "meters",
        rows: [
          ...meter(t.calories, average("calories"), "kcal", targets?.daily_calories),
          ...meter(t.protein, average("protein"), "g", targets?.daily_protein),
          ...meter(t.carbs, average("carbs"), "g", targets?.daily_carbs),
          ...meter(t.fats, average("fats"), "g", targets?.daily_fats),
          ...meter(t.fiber, average("fiber"), "g", targets?.daily_fiber),
          ...(water === null
            ? []
            : [
                {
                  name: t.water,
                  value: liters(water),
                  ...(targets?.daily_water_ml ? { target: t.of(liters(targets.daily_water_ml)), part: Math.min(1, water / targets.daily_water_ml) } : {}),
                },
              ]),
          ...meter(t.sugar, average("sugar") || null, "g"),
          ...meter(t.sodium, average("sodium") || null, "mg"),
        ],
      },
    );
  }
  if (days <= MEAL_DAYS && totals.length) {
    blocks.push(
      { kind: "heading", text: w.nutrition.byDay, note: w.nutrition.byDayNote },
      {
        kind: "table",
        head: w.nutrition.dayHead,
        words: 1,
        rows: totals.map((d) => [
          `${weekday(d.date, lang).slice(0, 3)} ${shortDay(d.date, lang)}`,
          ...(d.meals ? [d.calories, d.protein, d.carbs, d.fats, d.fiber].map((v) => n(v)) : ["", "", "", "", ""]),
          d.water ? n(d.water / 1000, 1, 1) : "",
        ]),
      },
    );
  } else if (calories.length) {
    const rows: string[][] = [];
    for (let back = Math.ceil(days / 7) * 7; back > 0; back -= 7) {
      const start = firstDay(today, Math.min(back, days));
      const end = firstDay(today, back - 6);
      const all = calories.filter((d) => d.date >= start && d.date <= end);
      const kcal = mean(finished(all).map((d) => d.calories));
      const target = mean(all.map((d) => d.target));
      if (kcal !== null && target !== null) rows.push([period(start, end, lang, false), `${all.length}`, n(kcal), n(target)]);
    }
    blocks.push({ kind: "heading", text: w.nutrition.byWeek }, { kind: "table", head: w.nutrition.weekHead, words: 1, rows });
  }
  if (blocks.length) sections.push({ id: "nutrition", title: w.nutrition.title, blocks });

  // ------------------------------------------------------------------ Body
  const body: Block[] = [];
  const [oldest, newest] = [allWeights[0], allWeights.at(-1)];
  if (oldest && newest) {
    const many = allWeights.length > 1;
    const change = `${signed(newest.weight_kg - oldest.weight_kg, lang)} kg`;
    body.push({
      kind: "heading",
      text: `${w.body.weight}: ${kg(newest.weight_kg)}`,
      note: many ? w.body.since(change, shortDay(dayOf(oldest.logged_at), lang)) : dayLabel(dayOf(newest.logged_at), lang),
    });
    if (many && dayOf(oldest.logged_at) !== dayOf(newest.logged_at)) {
      body.push({
        kind: "line",
        points: allWeights.map((x) => ({ day: dayNumber(dayOf(x.logged_at)), value: x.weight_kg })),
        from: { label: shortDay(dayOf(oldest.logged_at), lang), value: kg(oldest.weight_kg) },
        to: { label: shortDay(dayOf(newest.logged_at), lang), value: kg(newest.weight_kg) },
      });
    }
    if (weights.length > 1) {
      body.push(
        { kind: "heading", text: w.body.readings },
        { kind: "readings", items: weights.map((x) => ({ label: shortDay(dayOf(x.logged_at), lang), value: kg(x.weight_kg) })) },
      );
    }
  }
  if (measured.length) {
    body.push(
      { kind: "heading", text: w.body.measurements },
      {
        kind: "rows",
        rows: measured.map((g): Row => {
          const written = (m: { value: number; unit: string }) => `${n(m.value, 1, 1)} ${printable(m.unit)}`;
          const one = g.entries.length === 1;
          return {
            name: g.name,
            about: one ? dayLabel(dayOf(g.latest.logged_at), lang) : w.body.from(w.body.values(g.entries.length), dayLabel(dayOf(g.first.logged_at), lang)),
            value: written(g.latest),
            note: one ? undefined : w.body.was(written(g.first)),
          };
        }),
      },
    );
  }
  if (body.length) sections.push({ id: "body", title: w.body.title, blocks: body });

  // -------------------------------------------------------------- Training
  if (sessions.length) {
    const time = sessions.reduce((sum, s) => sum + (minutesOf(s) ?? 0), 0);
    const note = listed([w.workouts(sessions.length), sets.length ? w.sets(sets.length) : null, time ? minutes(time) : null]);
    const cardio = sessions.flatMap((s) => s.cardio ?? []);
    const training: Block[] = [];
    if (days <= MEAL_DAYS) {
      training.push({
        kind: "groups",
        tone: "training",
        groups: sessions.map((s): Group => {
          const rows: Row[] = [
            ...byExercise(s.sets ?? []).map(exerciseRow),
            ...oldestFirst(s.cardio ?? []).map((c) => {
              const how = printable(paramsSummary(c.params, (key) => translate(key, undefined, lang)));
              return {
                name: machine(c.machine),
                about: listed([`${n(c.duration_minutes)} min`, how !== "—" && how]),
                ...burned(c.calories_burned, c.is_estimate),
              };
            }),
          ];
          const long = minutesOf(s);
          return {
            title: nameOfSession(s),
            value: listed([inPeriod(s.session_date), long ? minutes(long) : null]),
            rows: rows.length ? rows : [{ name: w.training.activity, ...burned(s.calories_burned, true) }],
          };
        }),
      });
    } else {
      const met = new Map<string, number>();
      for (const s of sessions) for (const key of new Set((s.sets ?? []).map((x) => keyOf(x.exercise_name)))) met.set(key, (met.get(key) ?? 0) + 1);
      const times = (name: string) => met.get(keyOf(name)) ?? 0;
      const rows: Row[] = byExercise(sets)
        .sort((a, b) => times(b.name) - times(a.name) || b.sets.length - a.sets.length)
        .map(({ name, sets: list }) => ({
          name: printable(nameOf(name, lang)),
          about: listed([w.workouts(times(name)), w.sets(list.length)]),
          ...best(name, list),
        }));
      const machines = new Map<string, typeof cardio>();
      for (const c of cardio) machines.set(c.machine, [...(machines.get(c.machine) ?? []), c]);
      for (const [id, list] of machines) {
        rows.push({
          name: machine(id),
          about: listed([w.training.times(list.length), minutes(Math.round(list.reduce((sum, c) => sum + c.duration_minutes, 0)))]),
          ...burned(
            list.reduce((sum, c) => sum + (c.calories_burned ?? 0), 0),
            true,
          ),
        });
      }
      if (rows.length) training.push({ kind: "heading", text: w.training.exercises }, { kind: "rows", rows });
      training.push(
        { kind: "heading", text: w.training.sessions },
        {
          kind: "table",
          head: w.training.head,
          words: 2,
          rows: sessions.map((s) => {
            const long = minutesOf(s);
            return [shortDay(s.session_date, lang), nameOfSession(s), s.sets?.length ? `${s.sets.length}` : "", long ? minutes(long) : ""];
          }),
        },
      );
    }
    sections.push({ id: "training", title: w.training.title, note, blocks: training });
  }

  // ----------------------------------------------------------------- Meals
  if (days <= MEAL_DAYS && week.logs.length) {
    const [p, c, f] = w.meals.letters;
    const groups = totals
      .filter((d) => d.meals > 0)
      .reverse()
      .map((d): Group => ({
        title: `${weekday(d.date, lang)}, ${shortDay(d.date, lang)}`,
        value: `${n(d.calories)} kcal`,
        rows: oldestFirst(week.logs.filter((l) => l.log_date === d.date)).map((l) => ({
          name: printable(l.food_name),
          about: listed([clock(l.logged_at), `${n(l.weight_g)} g`, `${p} ${n(l.protein)}`, `${c} ${n(l.carbs)}`, `${f} ${n(l.fats)}`]),
          value: n(l.calories),
        })),
      }));
    sections.push({ id: "meals", title: w.meals.title, note: w.meals.note, blocks: [{ kind: "groups", tone: "food", groups }] });
  }

  if (!empty) {
    const ai = week.logs.filter((l) => l.source === "ai").length;
    sections.push({ id: "about", title: w.about.title, blocks: [{ kind: "text", text: w.about.text(ai, week.logs.length, days > MEAL_DAYS) }] });
  }
  return { lang, title: w.title(days), period: period(from, today, lang), sections };
}
