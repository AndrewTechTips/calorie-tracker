import { describe, expect, it } from "vitest";
import { heavensAt, sunHours } from "../../src/coach/sky";

const at = (month: number, day: number, hour: number, minute = 0) => new Date(2027, month - 1, day, hour, minute);

describe("the sky over his grove", () => {
  it("has the length of the day: long in June, short in December", () => {
    const long = (d: Date) => sunHours(d).down - sunHours(d).up;
    expect(long(at(6, 21, 12))).toBeGreaterThan(15);
    expect(long(at(12, 21, 12))).toBeLessThan(9.2);
  });

  it("is night, dawn, day and dusk, in that order", () => {
    for (const month of [1, 4, 7, 10]) {
      const seen: string[] = [];
      for (let minutes = 0; minutes < 24 * 60; minutes += 10) {
        const { sky } = heavensAt(at(month, 15, 0, minutes));
        if (seen.at(-1) !== sky) seen.push(sky);
      }
      expect(seen, `month ${month}`).toEqual(["night", "dawn", "day", "dusk", "night"]);
    }
  });

  it("is still light at seven of a summer evening, and dark at seven of a winter one", () => {
    expect(heavensAt(at(6, 20, 19)).sky).not.toBe("night");
    expect(heavensAt(at(12, 20, 19)).sky).toBe("night");
  });

  it("snows from December to the end of February", () => {
    const snowy = Array.from({ length: 12 }, (_, i) => i + 1).filter((month) => heavensAt(at(month, 10, 12)).snow);
    expect(snowy).toEqual([1, 2, 12]);
  });

  it("never has the sun leap: it rises, goes across, and sets", () => {
    let last: { x: number; y: number } | null = null;
    for (let minutes = 0; minutes < 24 * 60; minutes += 5) {
      const { sky, x, y } = heavensAt(at(5, 3, 0, minutes));
      expect(x).toBeGreaterThan(10);
      expect(x).toBeLessThan(90);
      if (sky !== "day") {
        last = null;
        continue;
      }
      if (last) {
        expect(x).toBeGreaterThan(last.x);
        expect(Math.abs(y - last.y)).toBeLessThan(1);
      }
      last = { x, y };
    }
  });
});
