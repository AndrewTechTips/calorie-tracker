// What a refusal says, with the real dictionaries.
import { beforeEach, expect, test, vi } from "vitest";

vi.hoisted(() => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  vi.stubGlobal("navigator", { language: "en-GB" });
});

import { errorText } from "../../src/api/errorText";
import { setLanguage } from "../../src/i18n/runtime";

beforeEach(() => {
  vi.stubGlobal("document", { documentElement: {}, querySelectorAll: () => [] });
  setLanguage("en");
});

test("a code is said in the language on screen, never in the server's English", () => {
  const gone = { code: "not_found", detail: "Saved meal not found" };
  expect(errorText(404, gone)).toBe("That's no longer here. It may have been deleted on another device.");
  setLanguage("ro");
  expect(errorText(404, gone)).toBe("Nu mai există. Poate a fost șters de pe alt dispozitiv.");
  expect(errorText(422, { code: "date_too_old", detail: "x", values: { days: 7 } })).toBe("Poți înregistra doar în ultimele 7 zile.");
  expect(errorText(422, { code: "food_value_invalid", detail: "x", values: { max: 100 } })).toMatch(/cel mult 100\.$/);
  expect(errorText(409, { code: "water_limit", detail: "x", values: { max: 15 } })).toMatch(/15/);
});

test("a code this version does not know falls back to the server's words", () => {
  expect(errorText(409, { code: "too_new", detail: "A newer rule" })).toBe("A newer rule");
  expect(errorText(409, { code: "toString", detail: "A newer rule" })).toBe("A newer rule");
});

test("an answer with nothing readable in it still says something", () => {
  expect(errorText(502, null)).toMatch(/briefly unavailable/);
  expect(errorText(500, null)).toMatch(/on our side/);
  expect(errorText(422, { detail: [{ loc: ["body", "calories"] }] })).toMatch(/isn't valid/);
});
