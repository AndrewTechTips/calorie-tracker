import { expect, test, vi } from "vitest";
import { canAnalyze, getScan, resetScanState, scanViewIsReady, setScan, subscribeScan, whenScanViewReady } from "../../src/log/scanStore";

const item = { food_name: "Bread", weight_g: 50, calories: 120, protein: 4, carbs: 22, fats: 1, fiber: 2 };

test("a photo needs its photo; a description its text or an attached product", () => {
  resetScanState();
  expect(canAnalyze(getScan())).toBe(false);
  setScan({ attached: [item] });
  expect(canAnalyze(getScan())).toBe(false);
  setScan({ hasPhoto: true });
  expect(canAnalyze(getScan())).toBe(true);
  setScan({ mode: "describe", attached: [] });
  expect(canAnalyze(getScan())).toBe(false);
  setScan({ describeText: "  " });
  expect(canAnalyze(getScan())).toBe(false);
  setScan({ describeText: "eggs" });
  expect(canAnalyze(getScan())).toBe(true);
  setScan({ describeText: "", attached: [item] });
  expect(canAnalyze(getScan())).toBe(true);
});

test("a reset puts everything back and starts a new session", () => {
  setScan({ stage: "result", mode: "describe", describeText: "eggs", error: "no", attached: [item], slow: true });
  const { session } = getScan();
  resetScanState();
  expect(getScan()).toMatchObject({ stage: "upload", mode: "photo", describeText: "", error: null, attached: [], slow: false, session: session + 1 });
});

test("every change is a new object, and reaches subscribers until they leave", () => {
  const seen = vi.fn();
  const stop = subscribeScan(seen);
  const before = getScan();
  setScan({ contextText: "no oil" });
  expect(getScan()).not.toBe(before);
  stop();
  setScan({ contextText: "" });
  expect(seen).toHaveBeenCalledTimes(1);
});

test("what needs the view waits for it, once, in order; afterwards it runs at once", () => {
  const ran: number[] = [];
  whenScanViewReady(() => ran.push(1));
  whenScanViewReady(() => ran.push(2));
  expect(ran).toEqual([]);
  scanViewIsReady();
  scanViewIsReady();
  expect(ran).toEqual([1, 2]);
  whenScanViewReady(() => ran.push(3));
  expect(ran).toEqual([1, 2, 3]);
});
