// What the workout screens say: what to try today, and what went better.
import { beforeAll, describe, expect, test } from "vitest";
import * as chunk from "../../src/i18n/chunks/train";
import { bringLanguage, registerDictionary, setLanguage } from "../../src/i18n/runtime";
import { advise, step } from "../../src/train/advice";
import { exerciseById } from "../../src/train/exercises/find";
import { loadOfSession, strengthOverTime } from "../../src/train/history";
import { groupsTitle, say, setsInWords, titleOf } from "../../src/train/i18n";
import { forNextTime, whatWentBetter } from "../../src/train/review";
import { type LoggedSet, underWay } from "../../src/train/sessionModel";

let n = 0;
const at = (date: string, i = 0) => `${date}T10:${String(i).padStart(2, "0")}:00Z`;
const set = (exercise_name: string, weight_kg: number, reps: number, rpe: number | null = null, date = "2026-12-24", i = 0): LoggedSet => ({
  id: `s${++n}`, exercise_name, weight_kg, reps, rpe, set_number: i + 1, category: null, logged_at: at(date, i),
});
const workout = (id: string, date: string, sets: [string, number, number, (number | null)?][]) => ({
  id, session_date: date, started_at: at(date), ended_at: at(date, 50), sets: sets.map(([name, w, r, rpe], i) => set(name, w, r, rpe ?? null, date, i)),
});
const TODAY = "2026-12-28";
const past = (sets: [number, number, (number | null)?][], date = "2026-12-24") => ({ sessionId: "p", date, sets: sets.map(([w, r, rpe], i) => set("x", w, r, rpe ?? null, date, i)) });
const adv = (id: string, sets: [number, number, (number | null)?][], date?: string) => {
  const a = advise(exerciseById(id), past(sets, date), TODAY);
  return { say: say(a.say), rows: a.rows.map((r) => [r.w, r.r]), next: a.next && say(a.next) };
};

beforeAll(async () => {
  await bringLanguage("en");
  await bringLanguage("ro");
  registerDictionary(chunk);
  Object.assign(globalThis, { document: { documentElement: {}, querySelectorAll: () => [] } });
  setLanguage("ro");
});

describe("what to try today", () => {
  test("uneven sets even out first", () => {
    expect(adv("bench-press", [[60, 8], [60, 8], [60, 7]])).toEqual({
      say: "Data trecută ai făcut 8, 8, 7. Azi încearcă 8 la toate.",
      rows: [[60, 8], [60, 8], [60, 7]],
      next: "Rămâi la 60 kg și încearcă 8 la toate.",
    });
  });
  test("then a repetition more", () => {
    expect(adv("bench-press", [[60, 8], [60, 8]]).say).toBe("Data trecută ai făcut 8 la toate. Azi încearcă 9 la primul set.");
  });
  test("then a heavier weight, by the steps there are in a gym", () => {
    expect(adv("bench-press", [[60, 12], [60, 13]])).toMatchObject({ say: "Ai ajuns la 12 la toate seturile. Azi încearcă 62,5 kg.", rows: [[62.5, 8], [62.5, 8]] });
    expect(step(exerciseById("lateral-raise"), 8)).toBe(1);
    expect(step(exerciseById("db-bench-press"), 20)).toBe(2);
    expect(step(exerciseById("db-bench-press"), 22.5)).toBe(2.5);
  });
  test("how it felt speeds it up or holds it", () => {
    expect(adv("bench-press", [[60, 10], [60, 10, 5]]).rows[0]).toEqual([62.5, 8]);
    expect(adv("bench-press", [[60, 12], [60, 12, 9]])).toMatchObject({ say: "Rămâi azi la 60 kg. Când le simți mai ușoare, crești.", rows: [[60, 12], [60, 12]] });
  });
  test("with sets that climb, only the heaviest counts", () => {
    expect(adv("back-squat", [[40, 15], [60, 10], [80, 6]])).toMatchObject({ say: "Cel mai greu set a fost 80 kg × 6. Azi încearcă 7.", rows: [[40, 15], [60, 10], [80, 6]] });
    expect(adv("back-squat", [[40, 15], [80, 12]]).rows).toEqual([[40, 15], [82.5, 8]]);
  });
  test("after a long time away it begins lighter, and does not say why", () => {
    const a = adv("bench-press", [[60, 8], [60, 8]], "2026-10-01");
    expect(a).toMatchObject({ say: "Începe azi cu 52,5 kg și vezi cum se simte.", rows: [[52.5, 8], [52.5, 8]] });
  });
  test("no weight: repetitions, then slower", () => {
    expect(adv("push-up", [[0, 12], [0, 10]]).say).toBe("Data trecută ai făcut 12, 10. Azi încearcă 12 la toate.");
    expect(adv("push-up", [[0, 20], [0, 22]]).say).toContain("Coboară mai încet");
  });
  test("seconds", () => {
    expect(adv("plank", [[0, 30], [0, 25]]).say).toBe("Data trecută: 30 de secunde. Azi încearcă 35.");
    expect(adv("plank", [[0, 130]]).say).toContain("două minute");
  });
  test("on an assisted pull-up, better is less help", () => {
    expect(adv("assisted-pull-up", [[20, 12], [20, 12]])).toMatchObject({ say: "Lasă doar 17,5 kg ajutor.", rows: [[17.5, 8], [17.5, 8]] });
    expect(adv("assisted-pull-up", [[2.5, 12]])).toMatchObject({ say: "Încearcă una fără ajutor.", rows: [[null, 8]] });
  });
  test("the first time there is no weight to suggest", () => {
    const a = advise(exerciseById("bench-press"), null, TODAY);
    expect(a.rows).toEqual([{ w: null, r: 10 }, { w: null, r: 10 }, { w: null, r: 10 }]);
    expect(advise(exerciseById("plank"), null, TODAY).rows[0]).toEqual({ w: null, r: 30 });
  });
  test("a routine's number of sets is kept", () => {
    expect(advise(exerciseById("bench-press"), past([[60, 8]]), TODAY, 4, 10).rows).toHaveLength(4);
    expect(advise(null, null, TODAY, 5, 6).rows).toEqual(Array.from({ length: 5 }, () => ({ w: null, r: 6 })));
  });
});

describe("what went better", () => {
  const before = workout("a", "2026-12-24", [["Bench Press", 60, 8], ["Bench Press", 60, 8], ["Lat Pulldown", 50, 10], ["Plank", 0, 30], ["Push-Up", 0, 10]]);
  const older = workout("0", "2026-12-10", [["Bench Press", 70, 3]]);
  const today = (sets: [string, number, number][]) => workout("b", TODAY, sets);
  const told = (s: ReturnType<typeof today>, all = [before, older]) => whatWentBetter(s, [s, ...all]).map((b) => say(b.say));

  test("in the order that matters, each compared with its own last time", () => {
    expect(told(today([["Push-Up", 0, 12], ["Bench Press", 62.5, 8], ["Lat Pulldown", 55, 10]]))).toEqual([
      "Cel mai greu de până acum: 55 kg.",
      "Cu 2,5 kg mai mult decât joi.",
      "2 repetări în plus față de joi.",
    ]);
  });
  test("seconds are not repetitions", () => {
    expect(told(today([["Plank", 0, 45]]))).toEqual(["Cu 15 secunde mai mult decât joi."]);
  });
  test("an exercise under its old name is still the same one", () => {
    expect(told(today([["Împins la piept cu bara", 60, 9], ["Bench Press", 60, 8]]))).toEqual(["O repetare în plus față de joi.".replace("O repetare", "1 repetare")]);
  });
  test("a weaker day says nothing about it", () => {
    expect(told(today([["Bench Press", 50, 5], ["Lat Pulldown", 40, 8]]))).toEqual([]);
  });
  test("lighter with more repetitions is not more", () => {
    expect(told(today([["Bench Press", 40, 30]]))).toEqual([]);
  });
  test("a first workout does not say 'first time' at every line", () => {
    expect(told(today([["Bench Press", 60, 8], ["Plank", 0, 30]]), [])).toEqual([]);
    expect(told(today([["Bench Press", 62.5, 8], ["Hip Thrust", 60, 8]])).at(-1)).toBe("Prima dată. De aici pornești.");
  });
  test("longer ago than a week it is 'last time', not a day's name", () => {
    expect(told(today([["Bench Press", 65, 8]]), [workout("z", "2026-12-14", [["Bench Press", 60, 8], ["Bench Press", 70, 1]])])).toEqual([]);
    expect(told(today([["Bench Press", 60, 9]]), [workout("z", "2026-12-14", [["Bench Press", 60, 8]])])).toEqual(["1 repetare în plus față de data trecută."]);
  });
  test("next time: what is ready for more comes first, two at most", () => {
    const s = today([["Bench Press", 60, 8], ["Lat Pulldown", 50, 12], ["Push-Up", 0, 10]]);
    expect(forNextTime(s).map((b) => say(b.say))).toEqual(["Încearcă 52,5 kg.", "Rămâi la 60 kg și mai adaugă o repetare."]);
  });
});

describe("what a workout is", () => {
  test("kilograms lifted leave out seconds and help", () => {
    expect(loadOfSession(workout("a", TODAY, [["Bench Press", 60, 10], ["Plank", 10, 60], ["Assisted Pull-Up", 20, 10]]))).toBe(600);
  });
  test("a title says what was worked, in the order it is said", () => {
    expect(titleOf(workout("a", TODAY, [["Triceps Pushdown", 25, 10], ["Bench Press", 60, 8]]))).toBe("Piept și triceps");
    expect(titleOf(workout("a", TODAY, [["Plank", 0, 30], ["Bench Press", 60, 8], ["Lateral Raise", 8, 8]]))).toBe("Piept, umeri și abdomen");
    expect(titleOf({ name: "Push", sets: [] })).toBe("Push");
    expect(titleOf({ sets: [], cardio: [{}] })).toBe("Cardio");
    expect(groupsTitle(["chest", "back", "legs", "abs"])).toBe("Tot corpul");
  });
  test("sets in words", () => {
    expect(setsInWords(past([[60, 8], [60, 7]]).sets)).toBe("60 kg × 8, 7");
    expect(setsInWords(past([[60, 8], [62.5, 6]]).sets)).toBe("60 kg × 8 · 62,5 kg × 6");
    expect(setsInWords(past([[0, 12], [0, 10]]).sets, "reps")).toBe("12, 10 repetări");
    expect(setsInWords(past([[0, 30]]).sets, "time")).toBe("30 de secunde");
  });
  test("strength over time has a point per workout, oldest first", () => {
    expect(strengthOverTime([workout("b", TODAY, [["Bench Press", 60, 10]]), workout("a", "2026-12-20", [["Bench Press", 60, 1]])], "Bench Press")).toEqual([
      { date: "2026-12-20", est: 60 },
      { date: TODAY, est: 80 },
    ]);
  });
  test("a workout left open is under way for half a day", () => {
    const now = Date.parse("2026-12-28T12:00:00Z");
    expect(underWay({ started_at: "2026-12-28T03:00:00Z", ended_at: null }, now)).toBe(true);
    expect(underWay({ started_at: "2026-12-27T20:00:00Z", ended_at: null }, now)).toBe(false);
  });
});
