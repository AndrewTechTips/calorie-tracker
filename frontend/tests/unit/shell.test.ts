import { describe, expect, it, vi } from "vitest";
import { notchPath } from "../../src/shell/navGeometry";
import { pulledBy, pulledEnough } from "../../src/shell/pullRefresh";
import { commits, follow, neighbour, settleMs } from "../../src/shell/swipeMath";
import { beginSwipe, endSwipe, isSwiping, runOrDeferDuringSwipe, swipeEnded } from "../../src/shell/swipeState";
import { getHeader, greetingKey, showHeader, subscribeHeader } from "../../src/shell/whoIsIn";

describe("a swipe between tabs", () => {
  it("heads for the neighbour, if there is one", () => {
    expect(neighbour("dashboard", -1)).toBe("progress");
    expect(neighbour("train", 1)).toBe("discover");
    expect(neighbour("dashboard", 1)).toBeNull();
    expect(neighbour("train", -1)).toBeNull();
  });
  it("opens the next tab past a third of the way", () => {
    expect(commits(-124, 5000, 412)).toBe(true);
    expect(commits(-123, 5000, 412)).toBe(false);
    // At most 130 px on a wide screen.
    expect(commits(131, 5000, 1000)).toBe(true);
    expect(commits(129, 5000, 1000)).toBe(false);
  });
  it("or with a flick, but not a twitch", () => {
    expect(commits(-50, 100, 412)).toBe(true);
    expect(commits(-50, 200, 412)).toBe(false);
    expect(commits(-28, 10, 412)).toBe(false);
    expect(commits(-29, 0, 412)).toBe(true);
  });
  it("follows the finger only where it can lead", () => {
    expect(follow(-80, -1, true)).toBe(-80);
    expect(follow(30, -1, true)).toBe(0);
    expect(follow(-30, 1, true)).toBe(0);
    expect(follow(100, 1, false)).toBeCloseTo(35);
  });
  it("ends as fast as the way that is left", () => {
    expect(settleMs(376, 376)).toBe(280);
    expect(settleMs(10, 376)).toBe(140);
    expect(settleMs(282, 376)).toBeCloseTo(210);
    expect(settleMs(800, 376)).toBe(280);
  });
});

describe("while a swipe lasts", () => {
  it("what would redraw a screen waits, in order", () => {
    const ran: number[] = [];
    runOrDeferDuringSwipe(() => ran.push(0));
    beginSwipe(() => {});
    expect(isSwiping()).toBe(true);
    runOrDeferDuringSwipe(() => ran.push(1));
    runOrDeferDuringSwipe(() => ran.push(2));
    expect(ran).toEqual([0]);
    swipeEnded();
    expect(ran).toEqual([0, 1, 2]);
    swipeEnded();
    expect(ran).toEqual([0, 1, 2]);
  });
  it("it can be ended at once, and only then", () => {
    const settle = vi.fn();
    endSwipe();
    beginSwipe(settle);
    endSwipe();
    expect(settle).toHaveBeenCalledTimes(1);
    swipeEnded();
    endSwipe();
    expect(settle).toHaveBeenCalledTimes(1);
  });
});

describe("pulling to refresh", () => {
  it("comes half as far as the finger, to a point", () => {
    expect([pulledBy(-20), pulledBy(100), pulledBy(500)]).toEqual([0, 50, 90]);
    expect(pulledEnough(125)).toBe(false);
    expect(pulledEnough(126)).toBe(true);
  });
});

describe("the bar's outline", () => {
  it("is level except at the notch, which frames the button", () => {
    const d = notchPath(376, 64, 60);
    expect(d).toBe(
      "M 32 0 L 144 0 C 162.48 0, 169.52 26, 188 26 C 206.48 26, 213.52 0, 232 0 L 344 0 A 32 32 0 0 1 376 32 L 376 32 A 32 32 0 0 1 344 64 L 32 64 A 32 32 0 0 1 0 32 L 0 32 A 32 32 0 0 1 32 0 Z",
    );
    expect(notchPath(376, 64, 0)).toBe(d); // a button not laid out yet
  });
});

describe("the header", () => {
  it("greets by the hour", () => {
    expect([0, 11, 12, 17, 18, 23].map((h) => greetingKey(h).slice(15))).toEqual(["Morning", "Morning", "Afternoon", "Afternoon", "Evening", "Evening"]);
  });
  it("shows who is in, and says so only when that changes", () => {
    const heard = vi.fn();
    const stop = subscribeHeader(heard);
    showHeader({ display_name: "Ana", email: "a@b.c", avatar_url: "x.png" });
    expect(getHeader()).toEqual({ name: "Ana", avatar: "x.png", streak: 0 });
    showHeader({ display_name: "Ana", email: "a@b.c", avatar_url: "x.png" });
    expect(heard).toHaveBeenCalledTimes(1);
    showHeader({ display_name: "Ana", email: "a@b.c", avatar_url: "x.png" }, 4);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(getHeader().streak).toBe(4);
    showHeader({ display_name: "", email: "a@b.c" });
    expect(getHeader().name).toBeNull();
    showHeader(null);
    expect(getHeader()).toEqual({ name: null, avatar: null, streak: 0 });
    stop();
  });
});
