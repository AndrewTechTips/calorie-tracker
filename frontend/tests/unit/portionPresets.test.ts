// Household-measure portion chips (js/portionPresets.js): which chips an
// ingredient gets, in both languages, and when a chip reads as applied.
import { beforeAll, describe, expect, test, vi } from "vitest";

let render: typeof import("../../js/portionPresets.js").renderPortionChips;
let isActive: typeof import("../../js/portionPresets.js").isPresetActive;

beforeAll(async () => {
  const store = new Map<string, string>([["ironlog_lang", "en"]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} });
  vi.stubGlobal("document", { documentElement: {}, querySelectorAll: () => [] });
  ({ renderPortionChips: render, isPresetActive: isActive } = await import("../../js/portionPresets.js"));
});

const grams = (html: string) => [...html.matchAll(/data-portion-grams="(\d+)"/g)].map((m) => Number(m[1]));
const active = (html: string) => [...html.matchAll(/class="portion-chip is-active"[^>]*data-portion-grams="(\d+)"/g)].map((m) => Number(m[1]));

describe("which chips an ingredient gets", () => {
  test("a recognised food leads with its own measure, then the universal ones", () => {
    expect(grams(render(0, "Cooked white rice", 0))).toEqual([165, 15, 240]);
  });

  test("Romanian names match too, with or without diacritics", () => {
    expect(grams(render(0, "Pâine integrală", 0))[0]).toBe(35);
    expect(grams(render(0, "paine integrala", 0))[0]).toBe(35);
    expect(grams(render(0, "Ciorbă de perișoare", 0))[0]).toBe(500);
  });

  test("an unrecognised food still gets the universal measures", () => {
    expect(grams(render(0, "Something unusual", 0))).toEqual([15, 240]);
    expect(grams(render(0, "", 0))).toEqual([15, 240]);
  });

  test("never more than six chips", () => {
    // Matches several specific presets at once.
    expect(grams(render(0, "rice pasta chicken bread soup milk butter nuts", 0)).length).toBeLessThanOrEqual(6);
  });
});

describe("when a chip reads as applied", () => {
  test("within 2 g of the preset", () => {
    const preset = { grams: 165 };
    expect([163, 165, 167].map((g) => isActive(preset, g))).toEqual([true, true, true]);
    expect([162, 168, 0].map((g) => isActive(preset, g))).toEqual([false, false, false]);
  });

  test("the rendered chip is marked active and pressed", () => {
    const html = render(0, "rice", 165);
    expect(active(html)).toEqual([165]);
    expect(html).toContain('aria-pressed="true"');
  });

  test("a missing weight counts as 0, not as a match", () => {
    expect(isActive({ grams: 15 }, undefined as never)).toBe(false);
  });
});
