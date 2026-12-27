// The small pure modules that were in js/.
import { expect, test } from "vitest";
import { resolveAvatarUrl } from "../../src/lib/avatar";
import { translateMuscle } from "../../src/discover/muscles";
import { macroMarkArcs } from "../../src/pantry/macroArcs";
import { getLegalDoc, type LegalDocId, renderLegalSectionsHtml } from "../../src/settings/legalContent";
import { bannerSrc, isValidBanner, resolveBanner } from "../../src/settings/profileBanner";
import { estimateOneRepMax } from "../../src/train/oneRepMax";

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

test("a muscle in Romanian, and one that is not known as it came", () => {
  expect(translateMuscle("Lats", "ro")).toBe("Dorsali");
  expect(translateMuscle("Lats", "en")).toBe("Lats");
  expect(translateMuscle("toString", "ro")).toBe("toString");
});

test("one-rep max, and nothing past twelve reps", () => {
  expect([estimateOneRepMax(100, 1), estimateOneRepMax("100", 10), estimateOneRepMax(100, 13), estimateOneRepMax(0, 5), estimateOneRepMax(null, 5)]).toEqual([100, 133.3, null, null, null]);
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
