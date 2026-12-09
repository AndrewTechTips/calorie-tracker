// The day picker's dates and state (src/log/logDay.ts), with no DOM.
import { describe, expect, test } from "vitest";
import { capitalised, createLogDayModel, isWithinLogWindow, LOG_WINDOW_DAYS, relativeDay, windowDays } from "../../src/log/logDay";

describe("the window", () => {
  test("seven days, oldest first, today last, across a month end", () => {
    expect(LOG_WINDOW_DAYS).toBe(7);
    expect(windowDays("2026-03-02")).toEqual(["2026-02-24", "2026-02-25", "2026-02-26", "2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  });

  test("across a year end, and a leap day", () => {
    expect(windowDays("2027-01-03")[0]).toBe("2026-12-28");
    expect(windowDays("2028-03-01")).toContain("2028-02-29");
  });

  test("a past day the backend still accepts is within; today, the future and anything older are not", () => {
    const today = "2026-12-09";
    expect(isWithinLogWindow("2026-12-08", today)).toBe(true);
    expect(isWithinLogWindow("2026-12-03", today)).toBe(true);
    expect(isWithinLogWindow("2026-12-02", today)).toBe(false);
    expect(isWithinLogWindow("2026-12-09", today)).toBe(false);
    expect(isWithinLogWindow("2026-12-10", today)).toBe(false);
  });

  test("only a well-formed date string counts", () => {
    expect(isWithinLogWindow(null, "2026-12-09")).toBe(false);
    expect(isWithinLogWindow("2026-12-8", "2026-12-09")).toBe(false);
    expect(isWithinLogWindow("yesterday", "2026-12-09")).toBe(false);
  });
});

describe("naming a day", () => {
  test("today and yesterday have words; other days do not", () => {
    expect(relativeDay("2026-12-09", "2026-12-09")).toBe("today");
    expect(relativeDay("2026-12-08", "2026-12-09")).toBe("yesterday");
    expect(relativeDay("2026-03-31", "2026-04-01")).toBe("yesterday");
    expect(relativeDay("2026-12-07", "2026-12-09")).toBeNull();
  });

  test("a Romanian weekday starts the phrase capitalised", () => {
    expect(capitalised("marți", "ro-RO")).toBe("Marți");
    expect(capitalised("ștefan", "ro-RO")).toBe("Ștefan");
  });
});

describe("the state", () => {
  test("setDate keeps a past day, turns today into null, and folds the chips", () => {
    const m = createLogDayModel();
    m.toggleOpen();
    m.setDate("2026-12-08", { todayDate: "2026-12-09" });
    expect(m.getState()).toMatchObject({ today: "2026-12-09", value: "2026-12-08", open: false, lockedDate: null });
    m.setDate("2026-12-09", { todayDate: "2026-12-09" });
    expect(m.getState().value).toBeNull();
    m.setDate(null, { todayDate: "2026-12-09", locked: true });
    expect(m.getState().lockedDate).toBe("2026-12-09");
  });

  test("without the backend's today, the device's is used", () => {
    const m = createLogDayModel();
    m.setDate(null);
    const d = new Date();
    expect(m.getState().today).toBe(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  });

  test("a pick folds the chips and hands back null for today", () => {
    const m = createLogDayModel();
    m.setDate(null, { todayDate: "2026-12-09" });
    m.toggleOpen();
    expect(m.pick("2026-12-07")).toBe("2026-12-07");
    expect(m.getState()).toMatchObject({ value: "2026-12-07", open: false });
    expect(m.pick("2026-12-09")).toBeNull();
    expect(m.getState().value).toBeNull();
  });

  test("the locked today cannot be picked", () => {
    const m = createLogDayModel();
    m.setDate("2026-12-07", { todayDate: "2026-12-09", locked: true });
    expect(m.pick("2026-12-09")).toBeUndefined();
    expect(m.getState().value).toBe("2026-12-07");
  });

  test("hiding folds the chips; every change notifies", () => {
    const m = createLogDayModel();
    let calls = 0;
    m.subscribe(() => calls++);
    m.toggleOpen();
    m.setVisible(false);
    expect(m.getState()).toMatchObject({ visible: false, open: false });
    m.setVisible(true);
    expect(m.getState().visible).toBe(true);
    expect(calls).toBe(3);
  });
});
