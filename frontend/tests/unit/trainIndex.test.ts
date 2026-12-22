// The Train tab's public surface (src/train/index.ts, UPGRADE_PLAN.md 3.2f):
// what the offline drain and sign-out do to the sessions and the screens.
// Nothing here can be seen from the browser suite without a second sign-in
// on the same page, or without the refetch that follows a drain hiding a
// leftover stand-in, so it is pinned here.
import { beforeEach, describe, expect, test, vi } from "vitest";

const unlockAppScroll = vi.fn();
vi.mock("../../src/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("../../src/lib/haptics", () => ({ vibrate: vi.fn() }));
vi.mock("../../src/shell/scrollLock", () => ({ lockAppScroll: vi.fn(), unlockAppScroll: (holder: string) => unlockAppScroll(holder) }));
vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => k, translate: (k: string) => k, onLanguageChange: vi.fn(), getLanguage: () => "en" }));
vi.mock("../../src/api/api", () => ({ api: {}, isConnectivityError: () => false }));
vi.mock("../../src/data/db", () => ({ enqueueWrite: vi.fn() }));
vi.mock("../../src/train/lazy", () => ({ withTrain: vi.fn() }));

import { queryClient } from "../../src/data/queryClient";
import { getDiary, setDiary } from "../../src/train/diaryStore";
import { applySyncedWorkoutSession, dropUnsyncableWorkoutSession, resetTrain } from "../../src/train/index";
import { getLogger, openSession } from "../../src/train/logger";
import { getSessions, replaceSession, type StoredSession } from "../../src/train/sessionsStore";

const s = (id: string): StoredSession => ({ id, session_date: "2026-12-03", started_at: "2026-12-03T10:00:00Z", sets: [] });

beforeEach(() => {
  queryClient.clear();
  unlockAppScroll.mockReset();
  resetTrain();
  unlockAppScroll.mockReset();
});

describe("the offline drain", () => {
  test("a replayed session replaces its stand-in, and the logger follows it to the real id", () => {
    replaceSession(s("temp-session-1"));
    openSession("temp-session-1");
    applySyncedWorkoutSession(s("real-1"), "temp-session-1");
    expect(getSessions().map((x) => x.id)).toEqual(["real-1"]);
    expect(getLogger().sessionId).toBe("real-1");
  });

  test("a replayed set's session is swapped in place", () => {
    replaceSession(s("real-1"));
    applySyncedWorkoutSession({ ...s("real-1"), name: "Push" });
    expect(getSessions().map((x) => [x.id, x.name])).toEqual([["real-1", "Push"]]);
  });

  test("a rejected stand-in is dropped and the logger on it closes", () => {
    replaceSession(s("temp-session-2"));
    openSession("temp-session-2");
    dropUnsyncableWorkoutSession("temp-session-2");
    expect(getSessions()).toEqual([]);
    expect(getLogger().sessionId).toBeNull();
  });
});

describe("sign-out", () => {
  test("closes the logger and the diary, releases the page, and puts the diary back on today", () => {
    replaceSession(s("mine"));
    openSession("mine");
    setDiary({ open: true, selected: "2026-11-01" });
    resetTrain();
    expect(getLogger().sessionId).toBeNull();
    expect(getDiary().open).toBe(false);
    expect(getDiary().selected).not.toBe("2026-11-01");
    expect(unlockAppScroll).toHaveBeenCalledWith("logger");
    expect(unlockAppScroll).toHaveBeenCalledWith("diary");
  });

  test("with only the diary open, the page is still released", () => {
    setDiary({ open: true });
    resetTrain();
    expect(unlockAppScroll).toHaveBeenCalledWith("diary");
  });
});
