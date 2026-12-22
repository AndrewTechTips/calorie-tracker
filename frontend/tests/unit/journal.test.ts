import { afterEach, expect, test, vi } from "vitest";

vi.mock("../../src/components/motion", () => ({ animateItemRemoval: async () => null }));
const thumbs = vi.hoisted(() => ({ changed: () => {} }));
vi.mock("../../src/log/scanThumbs", () => ({
  onThumbnailsChanged: (fn: () => void) => {
    thumbs.changed = fn;
  },
}));
import { dayPart, getJournal, type JournalLog, journalRows, leaveCard, reveal, showJournal, subscribeJournal } from "../../src/dashboard/journal";
import { swipeOutcome } from "../../src/dashboard/journalSwipe";

const log = (id: string, at: string, over: Partial<JournalLog> = {}) => ({ id, logged_at: at, food_name: id, ...over }) as JournalLog;
afterEach(() => showJournal([]));

test("the parts of the day turn at noon and six", () => {
  expect([0, 11, 12, 17, 18, 23].map(dayPart)).toEqual(["morning", "morning", "afternoon", "afternoon", "evening", "evening"]);
});

test("newest first, a divider over each part, and the caller's list left alone", () => {
  const logs = [log("a", "2026-12-10T08:00:00"), log("c", "2026-12-10T19:00:00"), log("b", "2026-12-10T09:00:00")];
  showJournal(logs);
  expect(logs.map((l) => l.id)).toEqual(["a", "c", "b"]);
  expect(journalRows(getJournal().logs).map((r) => r.key)).toEqual(["divider-evening", "c", "divider-morning", "b", "a"]);
});

test("a day that names one part twice keeps every key its own", () => {
  const keys = journalRows([log("a", "2026-12-11T01:00:00"), log("b", "2026-12-10T20:00:00"), log("c", "2026-12-10T08:00:00")]).map((r) => r.key);
  expect(keys).toEqual(["divider-morning", "a", "divider-evening", "b", "divider-morning-c", "c"]);
});

test("a new entry keeps its card when its own id arrives", () => {
  expect(journalRows([log("real", "2026-12-10T08:00:00", { _domKey: "temp-1" })])[1]?.key).toBe("temp-1");
});

test("an open tray and a leaving card last only as long as their entry", async () => {
  const [a, b] = [log("a", "2026-12-10T08:00:00"), log("b", "2026-12-10T08:00:00")];
  showJournal([a, b]);
  reveal("a");
  await leaveCard("b");
  showJournal([a, b], "a");
  expect(getJournal()).toMatchObject({ revealed: "a", highlight: "a" });
  expect([...getJournal().leaving]).toEqual(["b"]);
  showJournal([b]);
  expect(getJournal()).toMatchObject({ revealed: null, highlight: null });
  showJournal([a]);
  expect(getJournal().leaving.size).toBe(0);
});

test("new photo addresses are drawn", () => {
  const heard = vi.fn();
  const stop = subscribeJournal(heard);
  const before = getJournal();
  thumbs.changed();
  expect(heard).toHaveBeenCalledTimes(1);
  expect(getJournal()).not.toBe(before);
  reveal(null); // already closed: nothing to say
  expect(heard).toHaveBeenCalledTimes(1);
  stop();
});

test("where a swipe ends decides what it does", () => {
  expect(swipeOutcome({ x: -236, velocity: 0.1 })).toBe("delete");
  expect(swipeOutcome({ x: -235, velocity: 0.1 })).toBe("open");
  expect(swipeOutcome({ x: -73, velocity: 0.1 })).toBe("open");
  expect(swipeOutcome({ x: -72, velocity: 0.1 })).toBe("close");
  expect(swipeOutcome({ x: -73, velocity: 0.61 })).toBe("delete");
  expect(swipeOutcome({ x: -20, velocity: 4 })).toBe("close");
});
