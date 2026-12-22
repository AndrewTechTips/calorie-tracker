import { beforeEach, expect, test, vi } from "vitest";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal("window", { matchMedia: () => ({ matches: false }), addEventListener: () => {} });
vi.stubGlobal("document", { getElementById: () => null, addEventListener: () => {} });
vi.mock("../../src/components/motion", () => ({ animateItemRemoval: vi.fn() }));
vi.mock("../../src/components/deleteWithUndo", () => ({ deleteWithUndo: vi.fn() }));
vi.mock("../../src/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("../../src/lib/haptics", () => ({ vibrate: vi.fn() }));
vi.mock("../../src/api/api", () => ({ api: { addWater: vi.fn(), getTodayWater: vi.fn(), deleteWaterEntry: vi.fn() }, isConnectivityError: () => false }));
vi.mock("../../src/data/db", () => ({ enqueueWrite: vi.fn(), listQueuedWrites: async () => [], removeQueuedWrite: vi.fn() }));
vi.mock("../../src/coach/petModel", () => ({ PetHud: { pulseHydrate: vi.fn(), pulseUndo: vi.fn() } }));
vi.mock("../../src/i18n", () => ({ t: (k: string) => k }));

const { api } = await import("../../src/api/api");
const w = await import("../../src/dashboard/water");
type Water = import("../../src/dashboard/water").Water;
const glass = (id: string, amount_ml: number) => ({ id, amount_ml, log_date: "2026-12-10", logged_at: "2026-12-10T08:00:00Z" });
let day: Water;
beforeEach(() => {
  day = { total_ml: 250, target_ml: 2000, entries: [glass("a", 250)] };
  w.initWater({ get: () => day, set: (next) => (day = next), dayEnded: () => false, queueChanged: () => {} });
});

test("the glass: empty, half, full, over, and with no target", () => {
  expect(w.glassFor(0, 2000)).toEqual({ fill: 0, surfaceY: 112, fall: 108, waveReach: 12 });
  expect(w.glassFor(1000, 2000)).toEqual({ fill: 50, surfaceY: 56, fall: 52, waveReach: 12 });
  // The waves calm down as the rim gets close.
  expect(w.glassFor(1800, 2000).waveReach).toBeCloseTo(5.6);
  expect(w.glassFor(2000, 2000)).toEqual({ fill: 100, surfaceY: 0, fall: 4, waveReach: 0 });
  expect(w.glassFor(9000, 2000).fill).toBe(100);
  expect(w.glassFor(0, 0).fill).toBe(0);
});

test("the view is told once per change", () => {
  const heard = vi.fn();
  const stop = w.subscribeWater(heard);
  w.showWater(day);
  w.showWater(day);
  expect(heard).toHaveBeenCalledTimes(1);
  expect(w.getWater()).toBe(day);
  stop();
  w.showWater({ ...day });
  expect(heard).toHaveBeenCalledTimes(1);
});

test("a queued glass that was sent after the day was reloaded without it is counted", () => {
  w.waterSynced("temp-1", glass("b", 500));
  expect(day.total_ml).toBe(750);
  // With it: nothing changes.
  w.waterSynced("temp-1", glass("b", 500));
  expect(day.total_ml).toBe(750);
});

test("today's list from the server: taken, unless a glass is still being sent or something changed meanwhile", async () => {
  const fresh = { total_ml: 900, target_ml: 2000, entries: [glass("z", 900)] };
  vi.mocked(api.getTodayWater).mockResolvedValue(fresh);
  day = { ...day, entries: [glass("temp-1", 250)] };
  const sending = day;
  await w.refreshWater();
  expect(day).toBe(sending);
  day = { ...day, entries: [glass("a", 250)] };
  const going = w.refreshWater();
  const changed = { ...day, total_ml: 500 };
  day = changed;
  await going;
  expect(day).toBe(changed);
  await w.refreshWater();
  expect(day).toBe(fresh);
  vi.mocked(api.getTodayWater).mockRejectedValue(new Error("offline"));
  await w.refreshWater();
  expect(day).toBe(fresh);
});
