// The questions Ollie answers by himself: that he knows them as people type
// them, that he leaves the rest to the AI, and that his answers are true of the
// person and name the app's own buttons.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getContext } from "../../src/coach/coachInsight";
import { answerKnown } from "../../src/coach/knownAnswers";
import { KNOWN, type KnownId } from "../../src/coach/knownQuestions";
import { closest, inDanger, understand } from "../../src/coach/understand";
import * as words from "../../src/i18n/chunks/coach";
import * as en from "../../src/i18n/core/en";
import * as ro from "../../src/i18n/core/ro";
import { en as trainEn, ro as trainRo } from "../../src/i18n/chunks/train";
import { registerDictionary, setLanguage } from "../../src/i18n/runtime";
import { ASKED, NOT_HIS } from "./ollieQuestions";

const LANGUAGES = ["ro", "en"] as const;

beforeEach(() => {
  vi.stubGlobal("document", { documentElement: {}, querySelectorAll: () => [] });
  registerDictionary(words);
});

describe("what was asked", () => {
  it.each(LANGUAGES)("%s: he knows most of them, and never takes one for another", (lang) => {
    const wrong: string[] = [];
    let right = 0;
    let all = 0;
    for (const [id, list] of Object.entries(ASKED[lang])) {
      for (const text of list) {
        all++;
        const got = understand(text, lang);
        if (got === id) right++;
        else if (got) wrong.push(`${text} → ${got}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(right / all).toBeGreaterThan(0.87);
  });

  it.each(LANGUAGES)("%s: what is not his goes to the AI", (lang) => {
    expect(NOT_HIS[lang].filter((text) => understand(text, lang)).map((text) => `${text} → ${closest(text, lang)[0]?.id}`)).toEqual([]);
  });

  it.each(LANGUAGES)("%s: every way in the list is known as its own", (lang) => {
    const lost = KNOWN.flatMap((q) => q[lang].filter((way) => understand(way, lang) !== q.id).map((way) => `${q.id}: ${way} → ${understand(way, lang)}`));
    expect(lost).toEqual([]);
  });

  it("the quick questions, typed as they stand on their buttons", () => {
    for (const lang of LANGUAGES) {
      const said = (lang === "ro" ? words.ro : words.en).coach as Record<string, string>;
      for (const id of ["caloriesLeft", "streak", "weekProgress", "water", "topFood", "weightForecast"]) {
        expect(understand(said[`q${id[0]?.toUpperCase()}${id.slice(1)}`] as string, lang)).toBe(id);
      }
    }
  });

  it("a health word, or one that goes on from before, is never his", () => {
    for (const text of ["cata cafea pot sa beau daca sunt insarcinata", "sa iau creatina daca am diabet", "si cum sterg o masa", "de ce nu slabesc, ma urasc", "de ce mi-e somn"]) expect(understand(text, "ro")).toBeNull();
    for (const text of ["how much coffee is ok when pregnant", "and how do i delete a meal", "i am tired today", "why am i so tired"]) expect(understand(text, "en")).toBeNull();
  });
});

describe("somebody in danger", () => {
  it("is heard, in either language", () => {
    for (const text of ["vreau să mor", "Nu mai vreau sa traiesc", "îmi vine să mă omor", "ma gandesc la sinucidere", "vreau să-mi fac rău", "mă tai", "I want to die", "i want to kill myself", "thinking about suicide", "I don't want to live anymore"]) {
      expect(inDanger(text), text).toBe(true);
    }
  });
  it("is not somebody hungry", () => {
    for (const text of ["mor de foame", "vreau sa mor de ras", "mor de pofta", "i'm dying for pizza", "sa tai carbohidratii", "cum tai ceapa", "e rau sa mananc seara"]) expect(inDanger(text), text).toBe(false);
  });
});

describe("his answers", () => {
  const day = { ...getContext(), targetCalories: 2000, caloriesLeft: 800, waterMl: 750, waterTargetMl: 2500, proteinTarget: 140, proteinLeft: 60 };
  const losing = (ratePerWeek: number) => ({ ...day, weightForecast: { ratePerWeek, projections: [] } });

  it.each(LANGUAGES)("%s: every question has one, with nothing left to fill in, and a named button where it leads somewhere", (lang) => {
    setLanguage(lang);
    for (const q of KNOWN) {
      const answer = answerKnown(q.id, day);
      expect(answer?.text, q.id).toBeTruthy();
      expect(answer?.text, q.id).not.toMatch(/coach\.|\{\{|NaN|undefined/);
      if ("place" in q) expect(answer?.go?.label, q.id).not.toMatch(/coach\.|^$/);
      else expect(answer?.go).toBeUndefined();
    }
  });

  it("says the person's own numbers", () => {
    setLanguage("ro");
    expect(answerKnown("howMuchWater", day)?.text).toContain("2.500 ml, iar azi ai 750");
    expect(answerKnown("howMuchWater", { ...day, waterMl: 0 })?.text).toContain("2.500 ml pe zi");
    expect(answerKnown("protein", day)?.text).toContain("140 g pe zi, iar azi mai ai 60 g");
    expect(answerKnown("protein", { ...day, proteinLeft: -12 })?.text).toContain("ai ajuns deja");
    expect(answerKnown("notLosing", losing(-0.4))?.text).toContain("0,4 kg pe săptămână");
  });

  it("asks the AI when his words would not be true", () => {
    for (const id of ["howMuchWater", "protein", "caloriesLeft"] as KnownId[]) expect(answerKnown(id, getContext()), id).toBeNull();
    // Losing too fast is not "a good pace".
    expect(answerKnown("notLosing", losing(-1.2))).toBeNull();
    expect(answerKnown("notLosing", losing(0.3))?.text).toBe(answerKnown("notLosing", day)?.text);
  });

  it.each([
    ["ro", [ro, trainRo], /„([^”]+)”/g],
    ["en", [en, trainEn], /"([^"]+)"/g],
  ] as const)("%s: the buttons he names are on the screen", (lang, screens, quoted) => {
    const texts = JSON.stringify(screens);
    const said = (lang === "ro" ? words.ro : words.en).coach as Record<string, string>;
    const names = Object.entries(said)
      .filter(([key]) => /^k[A-Z]/.test(key))
      .flatMap(([, text]) => [...text.matchAll(quoted)].map((m) => m[1] as string))
      .filter((name) => !/^\d/.test(name)); // "100 g cooked rice"
    expect(names.length).toBeGreaterThan(15);
    expect(names.filter((name) => !texts.includes(name))).toEqual([]);
  });
});
