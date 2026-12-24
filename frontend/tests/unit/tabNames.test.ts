import { describe, expect, it } from "vitest";
import { namesFit } from "../../src/shell/tabNames";

const line = (...widths: number[]) => widths.map((width) => ({ width, height: 13 }));

describe("the names under the tab icons", () => {
  it("show when each has air at both sides of its column", () => {
    expect(namesFit(line(33, 41, 34, 22), [44, 44, 44, 44])).toBe(true);
  });
  it("all go when one does not fit", () => {
    expect(namesFit(line(33, 41.5, 34, 22), [44, 44, 44, 44])).toBe(false);
    expect(namesFit(line(33, 41, 55, 22), [53, 53, 53, 53])).toBe(false);
  });
  it("go when the text is too tall for the bar, or not there to measure", () => {
    expect(namesFit([{ width: 20, height: 18 }], [64])).toBe(false);
    expect(namesFit(line(0, 0), [64, 64])).toBe(false);
    expect(namesFit([], [])).toBe(false);
  });
});
