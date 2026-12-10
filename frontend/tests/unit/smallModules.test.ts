// The small pure modules that were in js/.
import { expect, test } from "vitest";
import { resolveAvatarUrl } from "../../src/lib/avatar";
import { macroMarkArcs } from "../../src/pantry/macroArcs";
import { getLegalDoc, type LegalDocId, renderLegalSectionsHtml } from "../../src/settings/legalContent";
import { bannerSrc, isValidBanner, resolveBanner } from "../../src/settings/profileBanner";
import { translateExerciseName, translateMuscle, translateQueryToEnglish } from "../../src/train/exerciseI18n";
import { bestOneRepMax, estimateOneRepMax, oneRepMaxSeries } from "../../src/train/oneRepMax";

const initials = (display_name: string) => {
  const svg = decodeURIComponent(resolveAvatarUrl({ email: "a@b.c", display_name }).split(",").slice(1).join(","));
  return /<text[^>]*>(.*)<\/text>/.exec(svg)?.[1];
};

test("an avatar's initials", () => {
  expect([initials("Ana Maria Pop"), initials("ana"), initials("  Ion  "), initials("")]).toEqual(["AP", "AN", "IO", "A@"]);
  expect(resolveAvatarUrl({})).toContain("data:image/svg+xml");
  expect(resolveAvatarUrl({ avatar_url: "x", email: "a" })).toBe("x");
});

test("a name with an emoji or a mark in it still draws", () => {
  // Half an emoji used to throw, and took the whole screen's drawing with it.
  expect(initials("Ana 🔥")).toBe("A🔥");
  expect(initials("🔥🔥 x")).toBe("🔥X");
  expect(initials("<b> &co")).toBe("&#60;&#38;");
});

test("exercise names, only where the whole name is known", () => {
  expect(translateExerciseName("Bench Press", "ro")).not.toBe("Bench Press");
  expect(translateExerciseName("Bench Press", "en")).toBe("Bench Press");
  expect(translateExerciseName("Cable Zzyzx", "ro")).toBe("Cable Zzyzx");
  expect(translateMuscle("toString", "ro")).toBe("toString");
});

test("a search in Romanian, however it is typed", () => {
  const wanted = translateQueryToEnglish("genuflexiune", "ro");
  expect(wanted).toMatch(/squat/i);
  expect(translateQueryToEnglish("genuflexiuni", "ro")).toBe(wanted);
  expect(translateQueryToEnglish("împins", "ro")).toBe(translateQueryToEnglish("impins", "ro"));
  // The older, cedilla s and t are still on many keyboards.
  expect(translateQueryToEnglish("picioare spaţiu umeri şold", "ro")).toBe(translateQueryToEnglish("picioare spațiu umeri șold", "ro"));
  expect(translateQueryToEnglish("hip thrust", "ro")).toBe("hip thrust");
  expect(translateQueryToEnglish("constructor", "ro")).toBe("constructor");
  expect(translateQueryToEnglish("cu", "ro")).toBe("cu");
});

test("one-rep max: the best set, and nothing past twelve reps", () => {
  expect([estimateOneRepMax(100, 1), estimateOneRepMax("100", 10), estimateOneRepMax(100, 13), estimateOneRepMax(0, 5), estimateOneRepMax(null, 5)]).toEqual([100, 133.3, null, null, null]);
  expect(bestOneRepMax([{ weight_kg: 100, reps: 1 }, { weight_kg: 90, reps: 10 }])).toBe(120);
  expect(bestOneRepMax(null)).toBeNull();
  const set = (weight_kg: number) => ({ exercise_name: "Squat", weight_kg, reps: 1 });
  expect(oneRepMaxSeries([{ session_date: "2026-12-02", sets: [set(110), set(105)] }, { session_date: "2026-12-01", sets: [set(100)] }, { session_date: "2026-11-30" }], "SQUAT")).toEqual([
    { date: "2026-12-01", est: 100 },
    { date: "2026-12-02", est: 110 },
  ]);
});

test("the macro mark's arcs go by calories, and a trace is not drawn", () => {
  const [protein, carbs, fats] = macroMarkArcs({ protein: 9, carbs: 0, fats: 4 });
  expect((protein?.length ?? 0) / (protein?.circumference ?? 1)).toBeCloseTo(0.42);
  expect(carbs?.length).toBeNull();
  expect((fats?.length ?? 0) / (fats?.circumference ?? 1)).toBeCloseTo(0.42);
  expect(macroMarkArcs().every((arc) => arc.length === null)).toBe(true);
});

test("a cover that is not one of ours never reaches the page", () => {
  expect(isValidBanner("preset:aurora")).toBe(true);
  expect(isValidBanner("data:image/jpeg;base64,AAAA")).toBe(true);
  for (const bad of ["preset:x", "data:image/svg+xml;base64,AAAA", "javascript:alert(1)", null, 3]) expect(bannerSrc(bad)).toBe("assets/banners/ember.webp");
  expect(resolveBanner(null)).toBe("preset:ember");
});

test("every legal document is written in both languages", () => {
  for (const id of ["privacy", "dataDeletion", "terms", "disclaimers"] as LegalDocId[]) {
    const [en, ro] = [getLegalDoc(id, "en"), getLegalDoc(id, "ro")];
    expect(en.title).not.toBe(ro.title);
    expect(ro.sections).toHaveLength(en.sections.length);
    for (const doc of [en, ro]) expect(renderLegalSectionsHtml(doc.sections)).not.toContain("undefined");
  }
});
