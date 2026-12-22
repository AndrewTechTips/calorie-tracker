// @vitest-environment jsdom
// Discover's small pure helpers (UPGRADE_PLAN.md Phase 3.3a).
import { describe, expect, it } from "vitest";
import { registerDictionary } from "../../src/i18n/runtime";
import { CARD_IMAGE_WIDTH, DEFAULT_RECIPE_ICON, ICONS, iconKeyFor, iconTint, wikimediaThumb } from "../../src/discover/art";
import { firstNumberFrom, levelLabel, productMeta, tagLabel } from "../../src/discover/labels";

describe("wikimediaThumb", () => {
  it("asks Commons for a thumbnail at the given width", () => {
    expect(wikimediaThumb("https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg", CARD_IMAGE_WIDTH)).toBe(
      "https://commons.wikimedia.org/wiki/Special:FilePath/A.jpg?width=480",
    );
    expect(wikimediaThumb("https://commons.wikimedia.org/x?y=1", 960)).toBe("https://commons.wikimedia.org/x?y=1&width=960");
  });
  it("leaves every other host alone, and no photo stays none", () => {
    expect(wikimediaThumb("https://wger.de/media/a.png", 480)).toBe("https://wger.de/media/a.png");
    expect(wikimediaThumb(null, 480)).toBeNull();
    expect(wikimediaThumb("", 480)).toBeNull();
  });
});

describe("icons", () => {
  it("keeps a known icon and falls back for an unknown or inherited name", () => {
    expect(iconKeyFor("fish")).toBe("fish");
    expect(iconKeyFor("nope")).toBe(DEFAULT_RECIPE_ICON);
    expect(iconKeyFor("constructor")).toBe(DEFAULT_RECIPE_ICON);
    expect(iconKeyFor(null, "split")).toBe("split");
  });
  it("every icon has a tint from the macro palette", () => {
    const palette = new Set(["calories", "protein", "carbs", "fats", "fiber", "water"]);
    for (const key of Object.keys(ICONS)) expect(palette.has(iconTint(key)), key).toBe(true);
    expect(iconTint("unknown")).toBe("protein");
  });
});

describe("labels", () => {
  it("translates a tag or level, and shows an unknown one as it is", () => {
    registerDictionary({ en: { discover: { tag: { cut: "Cut" }, level: { beginner: "beginner" } } }, ro: {} });
    expect(tagLabel("cut")).toBe("Cut");
    expect(tagLabel("kettlebell")).toBe("kettlebell");
    expect(levelLabel("beginner")).toBe("beginner");
    expect(levelLabel("elite")).toBe("elite");
  });
  it("takes the low end of a reps scheme, or nothing", () => {
    expect(firstNumberFrom("8-10")).toBe(8);
    expect(firstNumberFrom("30-45s")).toBe(30);
    expect(firstNumberFrom("12")).toBe(12);
    expect(firstNumberFrom("AMRAP")).toBeNull();
  });
  it("a product's meta names the brand when known and rounds the kcal", () => {
    expect(productMeta({ brand: "Olympus", calories: 96.4 })).toBe("Olympus · 96 kcal/100g");
    expect(productMeta({ brand: null, calories: 59.6 })).toBe("60 kcal/100g");
  });
});
