// The manual sheet's form state (src/log/manualStore.ts), with no DOM: the
// modes, what a reopen resets, the day, and the draft.
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => (k === "ingredients.unnamed" ? "Ingredient" : k), translate: (k: string) => (k === "ingredients.unnamed" ? "Ingredient" : k) }));

import {
  clearManualDraft,
  getManual,
  getManualTargetDate,
  hasWorkoutTag,
  MANUAL_DRAFT_KEY,
  manualDay,
  manualIngredients,
  openManual,
  resetManual,
  saveManualDraft,
  setFavoriteType,
  setManualBusy,
  setManualName,
  setSaveFavorite,
  setWorkoutTag,
  subscribeManual,
} from "../../src/log/manualStore";

const store = new Map<string, string>();
const fakeSession = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const TODAY = "2026-12-09";
const row = { food_name: "Toast", weight_g: 60, calories: 120, protein: 5, carbs: 17, fats: 4, fiber: 2 };

beforeEach(() => {
  store.clear();
  vi.stubGlobal("sessionStorage", fakeSession);
  resetManual();
});

describe("modes", () => {
  test("only a logged entry, new or edited, carries a meal-timing tag", () => {
    expect(hasWorkoutTag("new")).toBe(true);
    expect(hasWorkoutTag("editLog")).toBe(true);
    expect(hasWorkoutTag("editMeal")).toBe(false);
    expect(hasWorkoutTag("newMeal")).toBe(false);
  });

  test("an edit seeds its name, its tag and its rows, and shows no day", () => {
    openManual({ mode: "editLog", name: "Toast", workoutTag: "post_workout", ingredients: [row], todayDate: TODAY });
    expect(getManual()).toMatchObject({ mode: "editLog", name: "Toast", workoutTag: "post_workout" });
    expect(manualIngredients.getIngredients()).toEqual([expect.objectContaining({ food_name: "Toast", calories: 120 })]);
    expect(manualDay.getState().visible).toBe(false);
  });

  test("an edit never moves an entry to another day, whatever date is passed", () => {
    openManual({ mode: "editLog", targetDate: "2026-12-05", todayDate: TODAY });
    expect(getManualTargetDate()).toBeNull();
  });

  test("an unknown or missing tag reads as regular", () => {
    openManual({ mode: "editLog", workoutTag: "midnight_snack" });
    expect(getManual().workoutTag).toBe("regular");
    openManual({ mode: "editLog", workoutTag: null });
    expect(getManual().workoutTag).toBe("regular");
  });
});

describe("a new entry", () => {
  test("a past day is kept; today's own date means today", () => {
    openManual({ mode: "new", targetDate: "2026-12-05", todayDate: TODAY });
    expect(getManualTargetDate()).toBe("2026-12-05");
    expect(manualDay.getState().visible).toBe(true);
    openManual({ mode: "new", targetDate: TODAY, todayDate: TODAY });
    expect(getManualTargetDate()).toBeNull();
  });

  test("a reopen forgets the favorite, its type, the timing and a stuck busy label", () => {
    openManual({ mode: "new", todayDate: TODAY });
    setSaveFavorite(true);
    setFavoriteType("product");
    setWorkoutTag("pre_workout");
    setManualBusy("saving");
    const before = getManual().session;
    openManual({ mode: "new", todayDate: TODAY });
    expect(getManual()).toMatchObject({ saveFavorite: false, favoriteType: "meal", workoutTag: "regular", busy: null });
    expect(getManual().session).toBe(before + 1);
  });

  test("every change is announced", () => {
    const fn = vi.fn();
    const off = subscribeManual(fn);
    setManualName("x");
    setWorkoutTag("post_workout");
    off();
    setManualName("y");
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("the draft", () => {
  test("a fresh entry's typing is saved and comes back on the next fresh open", () => {
    openManual({ mode: "new", todayDate: TODAY });
    setManualName("Half-typed");
    manualIngredients.setWeight(0, 35);
    saveManualDraft();
    resetManual();
    openManual({ mode: "new", todayDate: TODAY });
    expect(getManual().name).toBe("Half-typed");
    expect(manualIngredients.getIngredients()[0]?.weight_g).toBe(35);
  });

  test("an edit never saves a draft, and never takes one back", () => {
    openManual({ mode: "new", todayDate: TODAY });
    setManualName("Draft");
    saveManualDraft();
    openManual({ mode: "editLog", name: "Toast", ingredients: [row] });
    expect(getManual().name).toBe("Toast");
    setManualName("Changed while editing");
    saveManualDraft();
    expect(JSON.parse(store.get(MANUAL_DRAFT_KEY) ?? "{}").name).toBe("Draft");
    openManual({ mode: "newMeal" });
    expect(getManual().name).toBe("");
  });

  test("an empty form removes the draft rather than saving nothing", () => {
    openManual({ mode: "new", todayDate: TODAY });
    setManualName("x");
    saveManualDraft();
    expect(store.has(MANUAL_DRAFT_KEY)).toBe(true);
    setManualName("   ");
    saveManualDraft();
    expect(store.has(MANUAL_DRAFT_KEY)).toBe(false);
  });

  test("Cancel's clear forgets it", () => {
    openManual({ mode: "new", todayDate: TODAY });
    setManualName("x");
    saveManualDraft();
    clearManualDraft();
    openManual({ mode: "new", todayDate: TODAY });
    expect(getManual().name).toBe("");
  });

  test("a corrupt draft is dropped, not thrown", () => {
    store.set(MANUAL_DRAFT_KEY, "{not json");
    expect(() => openManual({ mode: "new", todayDate: TODAY })).not.toThrow();
    expect(getManual().name).toBe("");
    expect(store.has(MANUAL_DRAFT_KEY)).toBe(false);
  });

  test("with no storage at all the sheet still opens and saves nothing", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    });
    expect(() => openManual({ mode: "new", todayDate: TODAY })).not.toThrow();
    setManualName("x");
    expect(() => saveManualDraft()).not.toThrow();
    expect(() => clearManualDraft()).not.toThrow();
  });
});
