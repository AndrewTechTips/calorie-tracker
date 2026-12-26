import { expect, test, vi } from "vitest";
import { getDay, isRingPaceEnabled, macroState, paceTick, RING_CIRCUMFERENCE, ringFor, setRingPaceEnabled, showDay, subscribeDay } from "../../src/dashboard/day";

test("the ring: empty, part, full, over, and without a target", () => {
  expect(ringFor(0, 2000)).toEqual({ offset: RING_CIRCUMFERENCE, over: false, figure: 2000 });
  expect(ringFor(500, 2000).offset).toBeCloseTo(RING_CIRCUMFERENCE * 0.75);
  // Exactly on target is not over it.
  expect(ringFor(2000, 2000)).toEqual({ offset: 0, over: false, figure: 0 });
  expect(ringFor(2300.4, 2000)).toEqual({ offset: 0, over: true, figure: 300 });
  expect(ringFor(0, 0)).toEqual({ offset: RING_CIRCUMFERENCE, over: false, figure: 0 });
});

test("a macro: over is a warning, or good news for fiber, and only with a target", () => {
  expect(macroState("protein", 75, 150)).toEqual({ scale: 0.5, over: false, bonus: false, excess: -75 });
  expect(macroState("protein", 180, 150)).toEqual({ scale: 1, over: false, bonus: true, excess: 30 });
  expect(macroState("protein", 150, 150)).toEqual({ scale: 1, over: false, bonus: true, excess: 0 });
  expect(macroState("protein", 149, 150)).toMatchObject({ over: false, bonus: false });
  expect(macroState("protein", 10, 0)).toMatchObject({ over: false, bonus: false });
  expect(macroState("carbs", 300, 240)).toEqual({ scale: 1, over: true, bonus: false, excess: 60 });
  expect(macroState("fiber", 42, 30)).toEqual({ scale: 1, over: false, bonus: true, excess: 12 });
  expect(macroState("fats", 70, 70)).toMatchObject({ over: false });
  expect(macroState("fats", 10, 0)).toMatchObject({ scale: 1, over: false });
});

test("the tick goes round from 7 to 23 and waits at either end", () => {
  const at = (h: number, m = 0) => paceTick(new Date(2026, 11, 10, h, m));
  expect(at(7)).toEqual({ x1: "175.00", y1: "100.00", x2: "199.00", y2: "100.00" });
  expect(at(3)).toEqual(at(7));
  expect(at(15)).toEqual({ x1: "25.00", y1: "100.00", x2: "1.00", y2: "100.00" });
  expect(at(23, 59)).toEqual(at(23));
  expect(at(11, 30)).not.toEqual(at(11));
});

test("the tick's switch is heard, and holds where storage is blocked", () => {
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
  showDay({ targets: null, logs: [], ended: false });
  const heard = vi.fn();
  const stop = subscribeDay(heard);
  expect(isRingPaceEnabled()).toBe(true);
  const before = getDay();
  setRingPaceEnabled(false);
  expect(isRingPaceEnabled()).toBe(false);
  expect(heard).toHaveBeenCalledTimes(1);
  // A new object, or React would not draw again.
  expect(getDay()).not.toBe(before);
  stop();
  vi.unstubAllGlobals();
});
