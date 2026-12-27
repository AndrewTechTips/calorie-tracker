import { describe, expect, it } from "vitest";
import { capsule } from "../../src/shell/scrollThumb";

describe("the scroll bar's capsule", () => {
  it("runs from one end of the edge to the other, never past it", () => {
    const start = capsule(800, 2400, 0, 700);
    const end = capsule(800, 2400, 1600, 700);
    expect(start?.offset).toBe(0);
    expect(end && end.offset + end.length).toBe(700);
    // iPhones report places past both ends while the page bounces.
    expect(capsule(800, 2400, -60, 700)?.offset).toBe(0);
    expect(capsule(800, 2400, 1700, 700)?.offset).toBe(end?.offset);
  });

  it("is shorter the longer the page, and never too small to see", () => {
    const length = (content: number) => capsule(800, content, 0, 700)?.length ?? 0;
    expect(length(1000)).toBeGreaterThan(length(2000));
    expect(length(100_000)).toBe(44);
  });

  it("is not there when there is nothing to scroll, or no room for it", () => {
    expect(capsule(800, 800, 0, 700)).toBeNull();
    expect(capsule(800, 815, 0, 700)).toBeNull();
    expect(capsule(100, 900, 0, 60)).toBeNull();
  });
});
