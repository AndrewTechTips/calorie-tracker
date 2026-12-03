import { describe, expect, it } from "vitest";
import { blankSegment, machineById, machineLabelKey, paramsSummary, segmentFromStored, segmentPayload } from "../../src/train/cardioModel";

describe("cardio model", () => {
  it("a blank segment carries its machine's defaults and 20 minutes", () => {
    expect(blankSegment("bike")).toEqual({ machine: "bike", params: { watts: "120" }, duration: "20" });
    expect(blankSegment("nope").machine).toBe("treadmill");
    expect(machineById(undefined).id).toBe("treadmill");
  });

  it("an edit starts from what was stored, unknown keys included", () => {
    expect(segmentFromStored({ id: "c", machine: "rower", params: { split_seconds: 120, floors: null }, duration_minutes: 12 })).toEqual({
      machine: "rower",
      params: { split_seconds: "120", floors: "" },
      duration: "12",
    });
  });

  it("sends numbers, and blank for a field left empty", () => {
    expect(segmentPayload({ machine: "treadmill", params: { speed_kmh: "6.5", incline_percent: " " }, duration: "30" })).toEqual({
      machine: "treadmill",
      params: { speed_kmh: 6.5, incline_percent: "" },
      duration_minutes: 30,
    });
  });

  it("reads a stored row back as the console showed it", () => {
    const t = (k: string) => (k === "cardio.fieldResistance" ? "Resistance" : k);
    expect(paramsSummary({ speed_kmh: 6, incline_percent: 2, empty: "" }, t)).toBe("6km/h · 2%");
    expect(paramsSummary({ resistance: 10 }, t)).toBe("Resistance 10");
    expect(paramsSummary({ mystery: 3 }, t)).toBe("3");
    expect(paramsSummary(null, t)).toBe("");
    expect(machineLabelKey("Bike")).toBe("cardio.machineBike");
    expect(machineLabelKey("swimming")).toBeNull();
  });
});
