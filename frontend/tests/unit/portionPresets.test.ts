// Household-measure portion chips (src/log/portionPresets.ts): which chips an
// ingredient gets, in both languages, and when a chip reads as applied.
import { describe, expect, test } from "vitest";
import { isPresetActive as isActive, presetsFor } from "../../src/log/portionPresets";

const grams = (name: string | null) => presetsFor(name).map((p) => p.grams);

describe("which chips an ingredient gets", () => {
  test("a recognised food leads with its own measure, then the universal ones", () => {
    expect(grams("Cooked white rice")).toEqual([165, 15, 240]);
  });

  test("Romanian names match too, with or without diacritics", () => {
    expect(grams("Pâine integrală")[0]).toBe(35);
    expect(grams("paine integrala")[0]).toBe(35);
    expect(grams("Ciorbă de perișoare")[0]).toBe(500);
  });

  test("an unrecognised food still gets the universal measures", () => {
    expect(grams("Something unusual")).toEqual([15, 240]);
    expect(grams("")).toEqual([15, 240]);
    expect(grams(null)).toEqual([15, 240]);
  });

  test("never more than six chips", () => {
    // Matches several specific presets at once.
    expect(grams("rice pasta chicken bread soup milk butter nuts").length).toBe(6);
  });

  test("every chip has a label, a glyph and a whole gram figure", () => {
    for (const p of presetsFor("rice pasta chicken bread soup milk butter nuts")) {
      expect(p.labelKey).toMatch(/^portion\./);
      expect(p.icon).toMatch(/^<svg /);
      expect(Number.isInteger(p.grams)).toBe(true);
    }
  });
});

describe("when a chip reads as applied", () => {
  test("within 2 g of the preset", () => {
    const preset = { grams: 165 };
    expect([163, 165, 167].map((g) => isActive(preset, g))).toEqual([true, true, true]);
    expect([162, 168, 0].map((g) => isActive(preset, g))).toEqual([false, false, false]);
  });

  test("a missing weight counts as 0, not as a match", () => {
    expect(isActive({ grams: 15 }, undefined)).toBe(false);
    expect(isActive({ grams: 2 }, undefined)).toBe(true);
  });
});
