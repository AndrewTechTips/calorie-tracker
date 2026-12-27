// The page a workout is filled in on: its rows, what the picker offers, and
// the names Discover's plans go by.
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../src/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("../../src/lib/haptics", () => ({ vibrate: vi.fn() }));

import { dayName, schemeLabel } from "../../src/discover/labels";
import * as discover from "../../src/i18n/chunks/discover";
import * as chunk from "../../src/i18n/chunks/train";
import { bringLanguage, registerDictionary, setLanguage } from "../../src/i18n/runtime";
import { EXERCISES } from "../../src/train/exercises/catalogue";
import { exerciseById, keyOf } from "../../src/train/exercises/find";
import type { Sessions } from "../../src/train/history";
import { hintOf, schemeOf } from "../../src/train/i18n";
import { addOwn, askAboutOwn, asPlan, canAddOwn, eachOf, getPicker, isChosen, pickToAdd, sectionsFor, setQuery, setTab, suggested, toggle } from "../../src/train/pickerStore";
import { forField, newKey, type Row, settleRows, stepped, typed } from "../../src/train/rows";
import type { LoggedSet } from "../../src/train/sessionModel";

const at = (date: string, i = 0) => `${date}T10:${String(i).padStart(2, "0")}:00Z`;
const logged = (id: string, weight_kg: number, reps: number, exercise_name = "Bench press", date = "2026-12-24", i = 0): LoggedSet => ({
  id, exercise_name, weight_kg, reps, rpe: null, set_number: i + 1, category: null, logged_at: at(date, i),
});
const workout = (id: string, date: string, names: string[]): Sessions[number] => ({
  id, session_date: date, started_at: at(date), ended_at: at(date, 50), sets: names.map((name, i) => logged(`${id}-${i}`, 10, 10, name, date, i)),
});
const row = (w: string, r: string, setId: string | null = null): Row => ({ key: newKey(), w, r, setId });

beforeAll(async () => {
  await bringLanguage("en");
  await bringLanguage("ro");
  registerDictionary(chunk);
  registerDictionary(discover);
  Object.assign(globalThis, { document: { documentElement: {}, querySelectorAll: () => [] } });
});
beforeEach(() => setLanguage("ro"));

describe("numbers as they are typed", () => {
  test("a comma or a point, and nothing for nothing", () => {
    expect([typed("62,5"), typed("62.5"), typed("12."), typed(""), typed(",")]).toEqual([62.5, 62.5, 12, null, null]);
    expect([forField(62.5, true), forField(62.5, false), forField(null, true)]).toEqual(["62,5", "62.5", ""]);
  });
  test("a tap stays within its bounds, and starts from nothing on an empty field", () => {
    expect([stepped("", 2.5, 0, 499, true), stepped("1", -1, 1, 200, true), stepped("498", 2.5, 0, 499, true)]).toEqual(["2,5", "1", "499"]);
  });
});

describe("rows and logged sets", () => {
  const noIds = () => null;
  test("a row follows its set to the server's id", () => {
    const rows = [row("60", "8", "temp-1"), row("60", "8")];
    const next = settleRows(rows, [logged("real", 60, 8)], true, (id) => (id === "temp-1" ? "real" : null));
    expect(next.map((r) => r.setId)).toEqual(["real", null]);
    expect(next.map((r) => r.key)).toEqual(rows.map((r) => r.key));
  });
  test("a set that is gone leaves its row to do again", () => {
    expect(settleRows([row("60", "8", "a")], [], true, noIds)).toMatchObject([{ w: "60", r: "8", setId: null }]);
  });
  test("one logged elsewhere takes the row that fits it, or gets its own", () => {
    const one = settleRows([row("60", "8"), row("60", "7")], [logged("x", 60, 7)], true, noIds);
    expect(one.filter((r) => r.setId)).toMatchObject([{ setId: "x", r: "7" }]);
    expect(one).toHaveLength(2);
    expect(settleRows([], [logged("a", 62.5, 5), logged("b", 0, 9)], true, noIds)).toMatchObject([{ w: "62,5", r: "5", setId: "a" }, { w: "", r: "9", setId: "b" }]);
  });
  test("nothing changed is the same list, so nothing is drawn again", () => {
    const rows = [row("60", "8", "a"), row("60", "8")];
    expect(settleRows(rows, [logged("a", 60, 8)], true, noIds)).toBe(rows);
  });
});

describe("what the picker offers", () => {
  const history = [workout("old", "2026-12-20", ["Squat", "Leg press"]), workout("new", "2026-12-26", ["Bench press", "Zottman hold"])];
  test("for a group, what was done the last time it was trained; without a history, a first workout", () => {
    expect(suggested(history, ["chest"]).map((c) => keyOf(c.name))).toEqual([keyOf("Bench press")]);
    expect(suggested([], ["chest"])).toHaveLength(eachOf(1));
    const both = suggested([], ["chest", "triceps"]);
    expect(both).toHaveLength(2 * eachOf(2));
    expect(new Set(both.map((c) => keyOf(c.name))).size).toBe(both.length);
  });
  test("each exercise once, and never one that is there already", () => {
    const base = { tab: "today" as const, query: "", groups: [], pinned: [{ name: "Bench press", category: "Chest" }], there: new Set([keyOf("Squat")]) };
    const keys = sectionsFor(base, history).flatMap((s) => s.choices.map((c) => keyOf(c.name)));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain(keyOf("Bench press"));
    expect(keys).not.toContain(keyOf("Squat"));
  });
  test("ticking a row does not move it", () => {
    pickToAdd([], () => {});
    setTab("chest");
    const before = sectionsFor(getPicker(), []);
    toggle(before[1]?.choices[0] as { name: string; category: string });
    expect(sectionsFor(getPicker(), [])).toEqual(before);
  });
  test("somebody's own is found again by its name, and one of ours is not added twice", () => {
    pickToAdd([], () => {});
    setQuery("  zercher   march ");
    expect(canAddOwn(getPicker().query)).toBe(true);
    expect(canAddOwn("bench press")).toBe(false);
    askAboutOwn();
    addOwn("legs");
    expect(isChosen("Zercher march")).toBe(true);
    expect(asPlan(getPicker().chosen)).toEqual([{ exercise_name: "Zercher march", category: "Legs" }]);
    expect(sectionsFor({ ...getPicker(), query: "zott" }, history)[0]?.choices[0]?.name).toBe("Zottman hold");
  });
});

describe("words", () => {
  test("the line under a name says something the name does not", () => {
    for (const lang of ["ro", "en"] as const) {
      setLanguage(lang);
      for (const e of EXERCISES) {
        expect(hintOf(e), e.id).not.toBe("");
        expect(hintOf(e).toLowerCase(), e.id).not.toBe(e[lang].toLowerCase());
      }
    }
    expect(exerciseById("bench-press")).not.toBeNull();
  });
  test("a routine's figures: seconds are called so", () => {
    expect([
      schemeOf({ exercise_name: "Bench press", target_sets: 4, target_reps: 8 }),
      schemeOf({ exercise_name: "Plank", target_sets: 3, target_reps: 40 }),
      schemeOf({ exercise_name: "Plank", target_sets: 3, target_reps: null }),
    ]).toEqual(["4 × 8", "3 × 40 s", null]);
  });
  test("a plan's schemes and days read as people say them", () => {
    expect([schemeLabel(4, "8-10"), schemeLabel(3, "AMRAP"), schemeLabel(3, "10 per leg")]).toEqual(["4 × 8-10", "3 × câte poți", "3 × 10 pe picior"]);
    expect(dayName("Full Body (3 days)", "Day A (heavy)")).toBe("Full Body: Day A");
    expect(dayName("x".repeat(120), "A")).toHaveLength(100);
  });
});
