import { describe, expect, test } from "vitest";
import { putBack, waterWith, waterWithout } from "../../src/data/undo";

const ids = (...list: string[]) => list.map((id) => ({ id }));

describe("putBack", () => {
  const before = ids("a", "b", "c");
  test("goes back where it was", () => {
    expect(putBack(ids("b", "c"), before, "a")).toEqual(before);
    expect(putBack(ids("a", "c"), before, "b")).toEqual(before);
    expect(putBack(ids("a", "b"), before, "c")).toEqual(before);
  });
  test("what was added meanwhile stays, and what was also removed stays removed", () => {
    expect(putBack(ids("new", "a", "c"), before, "b")).toEqual(ids("new", "a", "b", "c"));
    expect(putBack(ids("new", "c"), before, "b")).toEqual(ids("b", "new", "c"));
    expect(putBack([], before, "c")).toEqual(ids("c"));
  });
  test("already back, or never there: the same list", () => {
    expect(putBack(before, before, "b")).toBe(before);
    const now = ids("a");
    expect(putBack(now, before, "z")).toBe(now);
  });
  test("by another key", () => {
    const days = [{ weekday: 1 }, { weekday: 3 }];
    expect(putBack([{ weekday: 1 }], days, 3, (d) => d.weekday)).toEqual(days);
  });
});

describe("water", () => {
  const entry = (id: string, amount_ml: number) => ({ id, amount_ml });
  const water = { total_ml: 750, target_ml: 2000, entries: [entry("b", 500), entry("a", 250)] };
  test("out and back in is the same day", () => {
    const out = waterWithout(water, "b");
    expect(out).toEqual({ total_ml: 250, target_ml: 2000, entries: [entry("a", 250)] });
    expect(waterWith(out, entry("b", 500), water.entries)).toEqual(water);
  });
  test("only that entry's amount moves, whatever was drunk since", () => {
    const later = { ...water, total_ml: 1050, entries: [entry("c", 300), ...water.entries] };
    expect(waterWithout(later, "b")).toMatchObject({ total_ml: 550, entries: [entry("c", 300), entry("a", 250)] });
  });
  test("an entry that is not there, or already there, changes nothing", () => {
    expect(waterWithout(water, "z")).toBe(water);
    expect(waterWith(water, entry("a", 250))).toBe(water);
  });
});
