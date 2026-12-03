// Cook mode's text maths (src/discover/cookMath.ts, Phase 3.3e).
import { describe, expect, test } from "vitest";
import { COOK_SERVING_OPTIONS, formatAmount, formatClock, parseStepDuration, scaleIngredientLine } from "../../src/discover/cookMath";

describe("formatAmount", () => {
  test.each([
    [0.5, "½"],
    [0.25, "¼"],
    [0.75, "¾"],
    [0.125, "⅛"],
    [1 / 3, "⅓"],
    [2 / 3, "⅔"],
    [1.5, "1½"],
    [2.25, "2¼"],
    [3, "3"],
    [0.3, "¼"],
    [0.4, "0.4"],
    [1.1, "1⅛"],
    [1.6, "1.6"],
    [2.06, "2.06"],
    [12.4, "12"],
    [12.5, "12½"],
    [10.9, "11"],
    [9.99, "9.99"],
  ])("%s → %s", (value, expected) => {
    expect(formatAmount(value)).toBe(expected);
  });

  test("a fraction must land within 0.06 of a glyph; the first in the list wins", () => {
    expect(formatAmount(0.55)).toBe("½");
    expect(formatAmount(0.29)).toBe("¼");
    expect(formatAmount(0.567)).toBe("0.57");
    expect(formatAmount(0.44)).toBe("0.44");
  });

  test("nothing, a negative or a non-number reads as 0", () => {
    expect(formatAmount(0)).toBe("0");
    expect(formatAmount(-2)).toBe("0");
    expect(formatAmount(Number.NaN)).toBe("0");
    expect(formatAmount(Number.POSITIVE_INFINITY)).toBe("0");
  });

  test("trailing zeros are trimmed, whole numbers lose the point", () => {
    expect(formatAmount(2.9)).toBe("2.9");
    expect(formatAmount(4.0001)).toBe("4");
    expect(formatAmount(0.04)).toBe("0.04");
    expect(formatAmount(1.6)).toBe("1.6");
  });
});

describe("scaleIngredientLine", () => {
  test("one serving leaves the line exactly as written", () => {
    expect(scaleIngredientLine("1/2 cup rice, 2-3 cloves", 1)).toBe("1/2 cup rice, 2-3 cloves");
  });

  test("integers, decimals, fractions and ranges all scale; words stay", () => {
    expect(scaleIngredientLine("200 g chicken", 2)).toBe("400 g chicken");
    expect(scaleIngredientLine("1.5 tbsp oil", 2)).toBe("3 tbsp oil");
    expect(scaleIngredientLine("1/2 cup rice", 3)).toBe("1½ cup rice");
    expect(scaleIngredientLine("2-3 cloves garlic", 2)).toBe("4-6 cloves garlic");
    expect(scaleIngredientLine("2–3 cloves garlic", 0.5)).toBe("1-1½ cloves garlic");
    expect(scaleIngredientLine("1 / 4 tsp salt", 2)).toBe("½ tsp salt");
    expect(scaleIngredientLine("salt to taste", 4)).toBe("salt to taste");
  });

  test("every quantity in the line, not just the first", () => {
    expect(scaleIngredientLine("2 eggs and 100 ml milk", 0.5)).toBe("1 eggs and 50 ml milk");
  });
});

describe("parseStepDuration", () => {
  test.each([
    ["Simmer for 25 minutes.", 1500],
    ["Cook 3-4 minutes per side", 240],
    ["Bake 1.5-2 hours", 7200],
    ["Rest 45 seconds", 45],
    ["Boil 10 mins", 600],
    ["Roast 1 hr", 3600],
    ["Wait 30 secs", 30],
    ["Steep 8–10 MIN", 600],
    ["Steep 8–10 Minutes", 600],
  ])("%s → %s", (text, expected) => {
    expect(parseStepDuration(text)).toBe(expected);
  });

  test("no cook time, too short or too long for a kitchen timer: none", () => {
    expect(parseStepDuration("Season and serve.")).toBeNull();
    expect(parseStepDuration("Stir for 20 seconds")).toBeNull();
    expect(parseStepDuration("Marinate 5 hours")).toBeNull();
    expect(parseStepDuration("Slow cook 4 hours")).toBe(14400);
    expect(parseStepDuration("Chop 2 onions")).toBeNull();
  });

  test("the first cook time in the step is the one", () => {
    expect(parseStepDuration("Fry 5 minutes, then simmer 20 minutes")).toBe(300);
  });
});

describe("formatClock", () => {
  test.each([
    [0, "0:00"],
    [5, "0:05"],
    [65, "1:05"],
    [600, "10:00"],
    [3599, "59:59"],
    [3600, "1:00:00"],
    [3725, "1:02:05"],
    [-3, "0:00"],
    [59.6, "1:00"],
  ])("%s → %s", (seconds, expected) => {
    expect(formatClock(seconds)).toBe(expected);
  });
});

test("the portions offered", () => {
  expect(COOK_SERVING_OPTIONS).toEqual([0.5, 1, 2, 3, 4]);
});
