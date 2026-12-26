// Ollie's own words, in both languages: counted the way people count, and
// nothing in them that tells anybody off.
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as words from "../../src/i18n/chunks/coach";
import { registerDictionary, setLanguage } from "../../src/i18n/runtime";
import { computeInsight, getContext, QUESTIONS } from "../../src/coach/coachInsight";

const answer = (key: string, c: object) => QUESTIONS.find((q) => q.key === key)?.answer({ ...getContext(), ...c });

beforeEach(() => {
  vi.stubGlobal("document", { documentElement: {}, querySelectorAll: () => [] });
  registerDictionary(words);
});

describe("Ollie's own words", () => {
  it("counts in Romanian as it is spoken", () => {
    setLanguage("ro");
    expect(answer("streak", { streak: 5 })).toBe("5 zile la rând. Îți iese.");
    expect(answer("streak", { streak: 23 })).toBe("23 de zile la rând. Îți iese.");
    expect(answer("streak", { streak: 104 })).toContain("104 zile");
    expect(answer("weekProgress", { weekLoggedDays: 4, weekAdherentDays: 1 })).toBe("Din ultimele 7 ai notat 4 zile, iar la țintă ai fost o zi.");
    expect(answer("water", { waterMl: 1250, waterTargetMl: 3000 })).toBe("1.250 ml până acum. Mai ai 1.750, adică vreo 7 pahare.");
  });

  it("and in English", () => {
    setLanguage("en");
    expect(answer("streak", { streak: 5 })).toBe("5 days in a row. It suits you.");
    expect(answer("water", { waterMl: 2800, waterTargetMl: 3000 })).toBe("2,800 ml so far. Another 200 to go, about one glass.");
  });

  it("offers nothing to make up for after a big day", () => {
    for (const lang of ["ro", "en"] as const) {
      setLanguage(lang);
      const over = { ...getContext(), loggedToday: true, caloriesLeft: -600 };
      const said = [answer("caloriesLeft", over), ...[0, 0.9].map((r) => computeInsight(over, new Date(), () => r))].join(" ");
      expect(said).not.toMatch(/walk|lighter|plimbare|ușoară|compens|recuper/i);
    }
  });
});
