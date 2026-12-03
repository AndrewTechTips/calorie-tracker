// The fit context in Discover's store (src/discover/discoverStore.ts,
// UPGRADE_PLAN.md Phase 3.3c): app.js pushes it on every dashboard render, so
// an unchanged push must wake nobody, and any real change must.
import { describe, expect, test, vi } from "vitest";
import { getDiscover, setFitContext, subscribeDiscover } from "../../src/discover/discoverStore";

describe("setFitContext", () => {
  test("merges a partial push, defaults the goal, and wakes listeners only on a real change", () => {
    const heard = vi.fn();
    const stop = subscribeDiscover(heard);
    const base = { remaining: { calories: 900, protein: 50, carbs: 100, fats: 30 }, goalType: "cut", trainedToday: false, loggedToday: true };
    setFitContext(base);
    expect(getDiscover().fit).toEqual(base);
    expect(getDiscover().goalType).toBe("cut");
    expect(heard).toHaveBeenCalledTimes(1);

    // The same numbers in a new object: nothing to tell anyone.
    setFitContext({ ...base, remaining: { ...base.remaining } });
    expect(heard).toHaveBeenCalledTimes(1);

    const changes: Partial<typeof base>[] = [
      { remaining: { ...base.remaining, calories: 899 } },
      { remaining: { ...base.remaining, calories: 899, protein: 49 } },
      { remaining: { ...base.remaining, calories: 899, protein: 49, carbs: 99 } },
      { remaining: { ...base.remaining, calories: 899, protein: 49, carbs: 99, fats: 29 } },
      { trainedToday: true },
      { loggedToday: false },
      { goalType: "bulk" },
    ];
    for (const [i, change] of changes.entries()) {
      setFitContext(change);
      expect(heard).toHaveBeenCalledTimes(i + 2);
    }
    expect(getDiscover().fit).toEqual({ remaining: { calories: 899, protein: 49, carbs: 99, fats: 29 }, goalType: "bulk", trainedToday: true, loggedToday: false });
    expect(getDiscover().goalType).toBe("bulk");

    setFitContext({ goalType: "" });
    expect(getDiscover().goalType).toBe("maintain");
    expect(getDiscover().fit.goalType).toBe("maintain");
    setFitContext({ remaining: null });
    expect(getDiscover().fit.remaining).toBeNull();
    const calls = heard.mock.calls.length;
    setFitContext({ remaining: null });
    expect(heard).toHaveBeenCalledTimes(calls);
    stop();
  });
});
