import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/coach/ollie3d", () => ({ PetController: { answer: vi.fn(), setPokeResponder: vi.fn() } }));
vi.mock("../../src/i18n/runtime", () => ({ translate: (key: string) => key, getLocale: () => "en-US" }));
const page = vi.hoisted(() => ({ view: "dashboard", locked: false, wake: () => {} }));
vi.mock("../../src/shell/views", () => ({ getView: () => page.view }));
vi.mock("../../src/shell/scrollLock", () => ({ isAppScrollLocked: () => page.locked }));
vi.mock("../../src/shell/rest", () => ({
  subscribeWake: (fn: () => void) => {
    page.wake = fn;
  },
}));
const water = vi.hoisted(() => ({ now: { total_ml: 0, target_ml: 2000 }, tell: () => {} }));
vi.mock("../../src/dashboard/water", () => ({
  getWater: () => water.now,
  subscribeWater: (fn: () => void) => {
    water.tell = fn;
  },
}));

const targets = { daily_calories: 2000, daily_protein: 100, daily_carbs: 0, daily_fats: 0, daily_fiber: 0 };
const eaten = (protein: number) => [{ food_name: "Eggs", calories: 100, protein, carbs: 0, fats: 0 }];

async function load() {
  vi.resetModules();
  const ollie = await import("../../src/dashboard/ollie");
  const { PetHud, resetPet } = await import("../../src/coach/petModel");
  const { showDay } = await import("../../src/dashboard/day");
  ollie.initOllie();
  const eat = (total: number) => {
    showDay({ targets, logs: eaten(total), ended: false });
    PetHud.pulseFeed({ food_name: "Eggs" });
  };
  const drink = (total: number) => {
    water.now = { ...water.now, total_ml: total };
    water.tell();
    PetHud.pulseHydrate(250);
  };
  showDay({ targets, logs: [], ended: false });
  await tick();
  return { ...ollie, PetHud, resetPet, showDay, eat, drink };
}
const tick = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("document", { hidden: false, getElementById: () => null });
  Object.assign(page, { view: "dashboard", locked: false });
  water.now = { total_ml: 0, target_ml: 2000 };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Ollie on the home screen", () => {
  it("answers what was just done, then gives the status line back", async () => {
    const { eat, drink, getSaying } = await load();
    eat(20);
    await tick();
    expect(getSaying()).toMatchObject({ beat: "eat", lines: [expect.stringContaining("petFeedLine"), "aiCoach.petFedGeneric"] });
    drink(250);
    await tick();
    expect(getSaying()).toMatchObject({ beat: "drink", lines: [expect.stringContaining("petHydrateLine")] });
    await vi.advanceTimersByTimeAsync(9000);
    expect(getSaying()).toBeNull();
  });

  it("waits until the home screen is in front, and answers only the latest, once", async () => {
    const { eat, drink, getSaying } = await load();
    page.locked = true;
    eat(20);
    drink(250);
    await tick();
    expect(getSaying()).toBeNull();
    page.locked = false;
    page.wake();
    await vi.advanceTimersByTimeAsync(400);
    expect(getSaying()?.beat).toBe("drink");
    await vi.advanceTimersByTimeAsync(9000);
    page.wake();
    await vi.advanceTimersByTimeAsync(400);
    expect(getSaying()).toBeNull();
  });

  it("does not bring up what is long past", async () => {
    const { eat, getSaying } = await load();
    page.view = "train";
    eat(20);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    page.view = "dashboard";
    page.wake();
    await vi.advanceTimersByTimeAsync(400);
    expect(getSaying()).toBeNull();
  });

  it("cheers for the thing that meets a goal, not for the next one", async () => {
    const { eat, drink, getSaying } = await load();
    eat(60);
    await tick();
    expect(getSaying()?.beat).toBe("eat");
    eat(105);
    await tick();
    // The status line says it.
    expect(getSaying()).toMatchObject({ beat: "cheer", lines: [] });
    eat(120);
    await tick();
    expect(getSaying()?.beat).toBe("eat");
    drink(2000);
    await tick();
    expect(getSaying()).toMatchObject({ beat: "cheer", lines: ["aiCoach.petWaterGoalLine"] });
    drink(2250);
    await tick();
    expect(getSaying()?.beat).toBe("drink");
  });

  it("does not cheer for a goal the day was loaded with", async () => {
    const { showDay, eat, getSaying } = await load();
    showDay({ targets, logs: eaten(130), ended: false });
    await tick();
    eat(140);
    await tick();
    expect(getSaying()?.beat).toBe("eat");
  });

  it("cheers again when a goal undone is met again", async () => {
    const { eat, showDay, PetHud, getSaying } = await load();
    eat(105);
    await tick();
    PetHud.pulseUndo({ kind: "feed", food: "Eggs" });
    showDay({ targets, logs: [], ended: false });
    await tick();
    expect(getSaying()).toMatchObject({ beat: "dip" });
    eat(105);
    await tick();
    expect(getSaying()?.beat).toBe("cheer");
  });

  it("falls silent when a meal is refused, and at sign-out", async () => {
    const { eat, PetHud, resetPet, getSaying } = await load();
    eat(20);
    await tick();
    PetHud.pulseUndo({ kind: "feed", food: "Eggs" }, { quiet: true });
    expect(getSaying()).toBeNull();
    eat(20);
    await tick();
    resetPet();
    await tick();
    expect(getSaying()).toBeNull();
  });

  it("has a shorter line, and then none, for where there is no room", async () => {
    const { eat, sayShorter, getSaying } = await load();
    eat(20);
    await tick();
    sayShorter();
    expect(getSaying()?.lines).toEqual(["aiCoach.petFedGeneric"]);
    sayShorter();
    expect(getSaying()?.lines).toEqual([]);
    expect(getSaying()?.beat).toBe("eat");
  });
});
