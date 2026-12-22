// Discover's activity and challenge cache (src/discover/activity.ts,
// UPGRADE_PLAN.md Phase 3.3d): one request at a time, a refresh always asks
// anew and only the newest answer is kept, the challenge is kept per
// language, a failure keeps what is shown, and a sign-out drops it all.
import { beforeEach, describe, expect, test, vi } from "vitest";

let language = "en";
const getDiscoverActivity = vi.fn();
const getDiscoverChallenge = vi.fn();
vi.mock("../../src/i18n/runtime", () => ({ getLanguage: () => language }));
vi.mock("../../src/api/api", () => ({
  api: {
    getDiscoverActivity: () => getDiscoverActivity(),
    getDiscoverChallenge: () => getDiscoverChallenge(language),
  },
}));

import { getActivityState, loadActivity, loadChallenge, refreshActivity, resetActivity } from "../../src/discover/activity";

const activity = (cooked_count: number) => ({ total_recipes: 50, cooked_count, rotation: [] });
const challenge = (title: string) => ({ title, description: "", progress: 0, target: 1, completed: false, heart_awarded: false, earned_badge_count: 0, earned_badge_keys: [], iso_week: "2026-W49", challenge_key: "k" });

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  resetActivity();
  language = "en";
  getDiscoverActivity.mockReset();
  getDiscoverChallenge.mockReset();
});

describe("the activity", () => {
  test("is asked for once: concurrent and later callers share it", async () => {
    getDiscoverActivity.mockResolvedValue(activity(2));
    await Promise.all([loadActivity(), loadActivity()]);
    await loadActivity();
    expect(getDiscoverActivity).toHaveBeenCalledTimes(1);
    expect(getActivityState().activity).toEqual(activity(2));
  });

  test("a failure never rejects, keeps what is shown, and the next call asks again", async () => {
    getDiscoverActivity.mockResolvedValueOnce(activity(2)).mockRejectedValueOnce(new Error("offline"));
    await loadActivity();
    await expect(loadActivity({ force: true })).resolves.toBeUndefined();
    expect(getActivityState().activity).toEqual(activity(2));

    resetActivity();
    getDiscoverActivity.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(activity(4));
    await loadActivity();
    expect(getActivityState().activity).toBeNull();
    await loadActivity();
    expect(getActivityState().activity).toEqual(activity(4));
  });

  test("a refresh asks anew even while one is on its way, and only the newest answer is kept", async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    getDiscoverActivity.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const a = loadActivity();
    const b = loadActivity({ force: true });
    expect(getDiscoverActivity).toHaveBeenCalledTimes(2);
    second.resolve(activity(5));
    await b;
    first.resolve(activity(1));
    await a;
    expect(getActivityState().activity).toEqual(activity(5));
    // Settled: a plain call is answered from memory.
    await loadActivity();
    expect(getDiscoverActivity).toHaveBeenCalledTimes(2);
  });
});

describe("the challenge", () => {
  test("is kept with its language, and a new language asks again", async () => {
    getDiscoverChallenge.mockImplementation(async (lang: string) => challenge(`week (${lang})`));
    await Promise.all([loadChallenge(), loadChallenge()]);
    await loadChallenge();
    expect(getDiscoverChallenge).toHaveBeenCalledTimes(1);
    expect(getActivityState()).toMatchObject({ challenge: { title: "week (en)" }, challengeLanguage: "en" });
    language = "ro";
    await loadChallenge();
    expect(getDiscoverChallenge).toHaveBeenCalledTimes(2);
    expect(getActivityState()).toMatchObject({ challenge: { title: "week (ro)" }, challengeLanguage: "ro" });
  });

  test("an answer in the old language that lands after a switch is not kept", async () => {
    const en = deferred<unknown>();
    getDiscoverChallenge.mockReturnValueOnce(en.promise).mockResolvedValueOnce(challenge("ro"));
    const a = loadChallenge();
    language = "ro";
    await loadChallenge();
    en.resolve(challenge("en"));
    await a;
    expect(getActivityState()).toMatchObject({ challenge: { title: "ro" }, challengeLanguage: "ro" });
  });

  test("a failure keeps what is shown", async () => {
    getDiscoverChallenge.mockResolvedValueOnce(challenge("one")).mockRejectedValueOnce(new Error("offline"));
    await loadChallenge();
    await expect(loadChallenge({ force: true })).resolves.toBeUndefined();
    expect(getActivityState().challenge?.title).toBe("one");
  });
});

describe("a refresh and a sign-out", () => {
  test("a refresh asks for both again", async () => {
    getDiscoverActivity.mockResolvedValueOnce(activity(1)).mockResolvedValueOnce(activity(2));
    getDiscoverChallenge.mockResolvedValueOnce(challenge("before")).mockResolvedValueOnce(challenge("after"));
    await Promise.all([loadActivity(), loadChallenge()]);
    await refreshActivity();
    expect(getActivityState()).toMatchObject({ activity: activity(2), challenge: { title: "after" } });
  });

  test("a sign-out drops what was shown and any answer still on its way", async () => {
    getDiscoverActivity.mockResolvedValueOnce(activity(3));
    getDiscoverChallenge.mockResolvedValueOnce(challenge("mine"));
    await Promise.all([loadActivity(), loadChallenge()]);
    const late = deferred<unknown>();
    const lateChallenge = deferred<unknown>();
    getDiscoverActivity.mockReturnValueOnce(late.promise).mockResolvedValueOnce(activity(0));
    getDiscoverChallenge.mockReturnValueOnce(lateChallenge.promise).mockResolvedValueOnce(challenge("theirs"));
    const pending = refreshActivity();
    resetActivity();
    expect(getActivityState()).toEqual({ activity: null, challenge: null, challengeLanguage: null });
    late.resolve(activity(9));
    lateChallenge.resolve(challenge("leaked"));
    await pending;
    expect(getActivityState()).toEqual({ activity: null, challenge: null, challengeLanguage: null });
    // The next account asks for its own.
    await Promise.all([loadActivity(), loadChallenge()]);
    expect(getActivityState()).toMatchObject({ activity: activity(0), challenge: { title: "theirs" } });
  });
});
