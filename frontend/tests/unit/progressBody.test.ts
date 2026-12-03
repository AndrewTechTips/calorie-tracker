// The Weight and Measurements sections' pure parts and their store
// (src/progress/bodyMath.ts, bodyStore.ts, Phase 3.4a).
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  dateInputValue,
  distinctMeasurementNames,
  type MeasurementEntry,
  measurementPayload,
  measurementsSignature,
  signed,
  timeInputValue,
  trendClass,
  type WeightEntry,
  weightStat,
  weightsSignature,
} from "../../src/progress/bodyMath";
import {
  closeMeasurementSheet,
  getBody,
  openMeasurementSheet,
  refreshBody,
  remeasureBodyCharts,
  resetBody,
  setBodyHooks,
  setMeasurementFilter,
  setMeasurements,
  setWeights,
  subscribeBody,
} from "../../src/progress/bodyStore";

const w = (id: string, weight_kg: number, day: number): WeightEntry => ({
  id,
  weight_kg,
  logged_at: `2026-11-${String(day).padStart(2, "0")}T07:00:00Z`,
});
const m = (id: string, name: string, value: number, unit = "cm", day = 1): MeasurementEntry => ({
  id,
  name,
  value,
  unit,
  logged_at: `2026-11-${String(day).padStart(2, "0")}T07:00:00Z`,
  created_at: "2026-11-01T07:00:00Z",
});

describe("weightStat", () => {
  test("no weigh-ins: nothing to show", () => {
    expect(weightStat([])).toBeNull();
  });

  test("one weigh-in: the number, no delta, no rate", () => {
    expect(weightStat([w("a", 80, 1)])).toEqual({ latest: 80, delta: null, rate: null });
  });

  test("two: the delta to the one before, rounded to 0.1 kg; still no rate", () => {
    expect(weightStat([w("b", 79.6, 2), w("a", 80, 1)])).toEqual({ latest: 79.6, delta: -0.4, rate: null });
    expect(weightStat([w("b", 80.36, 2), w("a", 80, 1)])?.delta).toBe(0.4);
    expect(weightStat([w("b", 80, 2), w("a", 80, 1)])?.delta).toBe(0);
  });

  test("three or more: the weekly rate over every weigh-in, newest first in", () => {
    // 1 kg a day down, oldest to newest: -7 kg/week.
    const stat = weightStat([w("c", 78, 3), w("b", 79, 2), w("a", 80, 1)]);
    expect(stat).toEqual({ latest: 78, delta: -1, rate: -7 });
  });

  test("the rate is read oldest first, so a rise is positive", () => {
    expect(weightStat([w("c", 82, 3), w("b", 81, 2), w("a", 80, 1)])?.rate).toBe(7);
  });
});

describe("formatting helpers", () => {
  test("trendClass", () => {
    expect(trendClass(1)).toBe(" trend-up");
    expect(trendClass(-0.1)).toBe(" trend-down");
    expect(trendClass(0)).toBe("");
  });

  test("signed", () => {
    expect(signed(0.4)).toBe("+0.4");
    expect(signed(-1.2)).toBe("-1.2");
    expect(signed(0)).toBe("0");
  });

  test("date and time input values are local and zero-padded", () => {
    const d = new Date(2026, 0, 5, 7, 3);
    expect(dateInputValue(d)).toBe("2026-01-05");
    expect(timeInputValue(d)).toBe("07:03");
  });

  test("distinct measurement names, sorted", () => {
    expect(distinctMeasurementNames([m("1", "Waist", 80), m("2", "Arm", 35), m("3", "Waist", 79)])).toEqual(["Arm", "Waist"]);
    expect(distinctMeasurementNames([])).toEqual([]);
  });
});

describe("measurementPayload", () => {
  const draft = { name: " Waist ", value: "81.5", unit: " in ", date: "2026-11-03", time: "08:30" };

  test("trims, parses, and sends the local date and time as an instant", () => {
    expect(measurementPayload(draft)).toEqual({
      name: "Waist",
      value: 81.5,
      unit: "in",
      logged_at: new Date("2026-11-03T08:30").toISOString(),
    });
  });

  test("a blank unit is centimetres", () => {
    expect(measurementPayload({ ...draft, unit: "  " })?.unit).toBe("cm");
  });

  test.each([
    ["no name", { name: "   " }],
    ["no value", { value: "" }],
    ["zero", { value: "0" }],
    ["negative", { value: "-3" }],
    ["not a number", { value: "abc" }],
    ["no date", { date: "" }],
    ["no time", { time: "" }],
    ["a date that is not one", { date: "2026-13-45" }],
  ])("%s: not savable", (_label, change) => {
    expect(measurementPayload({ ...draft, ...change })).toBeNull();
  });
});

describe("signatures", () => {
  test("a weigh-in's id, value and time all count", () => {
    const base = weightsSignature([w("a", 80, 1)]);
    expect(weightsSignature([w("a", 80, 1)])).toBe(base);
    expect(weightsSignature([w("b", 80, 1)])).not.toBe(base);
    expect(weightsSignature([w("a", 81, 1)])).not.toBe(base);
    expect(weightsSignature([w("a", 80, 2)])).not.toBe(base);
    expect(weightsSignature([])).not.toBe(base);
  });

  test("every field a measurement row shows counts", () => {
    const base = measurementsSignature([m("1", "Waist", 80)]);
    expect(measurementsSignature([m("1", "Waist", 80)])).toBe(base);
    for (const changed of [m("2", "Waist", 80), m("1", "Hips", 80), m("1", "Waist", 81), m("1", "Waist", 80, "in"), m("1", "Waist", 80, "cm", 2)]) {
      expect(measurementsSignature([changed])).not.toBe(base);
    }
  });
});

describe("the body store", () => {
  beforeEach(() => resetBody());

  test("starts empty: nothing loaded, no filter, the sheet closed", () => {
    const s = getBody();
    expect(s.weights).toBeNull();
    expect(s.measurements).toBeNull();
    expect(s.filter).toBe("");
    expect(s.sheetOpen).toBe(false);
  });

  test("a refetch with the same rows keeps the old array and tells nobody", () => {
    const first = [w("a", 80, 1)];
    setWeights(first);
    const listener = vi.fn();
    const off = subscribeBody(listener);
    setWeights([w("a", 80, 1)]);
    expect(getBody().weights).toBe(first);
    expect(listener).not.toHaveBeenCalled();
    setWeights([w("a", 80.5, 1)]);
    expect(getBody().weights).not.toBe(first);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
  });

  test("the same for measurements", () => {
    const first = [m("1", "Waist", 80)];
    setMeasurements(first);
    setMeasurements([m("1", "Waist", 80)]);
    expect(getBody().measurements).toBe(first);
    setMeasurements([m("1", "Waist", 79)]);
    expect(getBody().measurements).not.toBe(first);
  });

  test("an empty list after rows is a change", () => {
    setWeights([w("a", 80, 1)]);
    setWeights([]);
    expect(getBody().weights).toEqual([]);
  });

  test("the filter survives new data while its name exists, and falls back to all when it does not", () => {
    setMeasurements([m("1", "Waist", 80), m("2", "Arm", 35)]);
    setMeasurementFilter("Arm");
    setMeasurements([m("1", "Waist", 80), m("2", "Arm", 35), m("3", "Waist", 79)]);
    expect(getBody().filter).toBe("Arm");
    setMeasurements([m("1", "Waist", 80)]);
    expect(getBody().filter).toBe("");
  });

  test("the sheet: a new entry, then an edit, each a new session; `editing` stays while it closes", () => {
    openMeasurementSheet();
    const first = getBody().sheetSession;
    expect(getBody()).toMatchObject({ sheetOpen: true, editing: null });
    closeMeasurementSheet();
    const entry = m("1", "Waist", 80);
    openMeasurementSheet(entry);
    expect(getBody()).toMatchObject({ sheetOpen: true, editing: entry });
    expect(getBody().sheetSession).toBe(first + 1);
    closeMeasurementSheet();
    expect(getBody()).toMatchObject({ sheetOpen: false, editing: entry });
  });

  test("closing a closed sheet tells nobody", () => {
    const listener = vi.fn();
    const off = subscribeBody(listener);
    closeMeasurementSheet();
    expect(listener).not.toHaveBeenCalled();
    off();
  });

  test("remeasure bumps the layout counter", () => {
    const before = getBody().layout;
    remeasureBodyCharts();
    expect(getBody().layout).toBe(before + 1);
  });

  test("reset forgets the account's data and closes the sheet, without reusing a session number", () => {
    setWeights([w("a", 80, 1)]);
    setMeasurements([m("1", "Waist", 80)]);
    setMeasurementFilter("Waist");
    openMeasurementSheet(m("1", "Waist", 80));
    const session = getBody().sheetSession;
    resetBody();
    expect(getBody()).toMatchObject({ weights: null, measurements: null, filter: "", sheetOpen: false, editing: null });
    expect(getBody().sheetSession).toBe(session);
  });

  test("refreshBody calls the registered hook", async () => {
    const refresh = vi.fn(async () => {});
    setBodyHooks({ refresh });
    await refreshBody();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
