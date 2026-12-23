// @vitest-environment jsdom
// The header's and the + button's small motions rest after a while (6.7).
import { beforeEach, expect, test, vi } from "vitest";
import { initRest, LIVELY_MS, wake } from "../../src/shell/rest";
import { lockAppScroll, unlockAppScroll } from "../../src/shell/scrollLock";

let now = 0;
let viewChanged = () => {};
initRest((fn) => {
  viewChanged = fn;
  return () => {};
});

const glow = () => document.getElementById("glow") as HTMLElement;
const rested = () => glow().hasAttribute("data-rest");
function round(name: string, el = glow()) {
  const e = new Event("animationiteration", { bubbles: true });
  Object.defineProperty(e, "animationName", { value: name });
  el.dispatchEvent(e);
}

beforeEach(() => {
  vi.spyOn(performance, "now").mockImplementation(() => now);
  document.body.innerHTML = '<div id="app"><span id="glow"></span><i id="water"></i></div>';
  wake();
});

test("it plays for a while, and stops only between two rounds", () => {
  now += LIVELY_MS - 1;
  round("fab-breathe-glow");
  expect(rested()).toBe(false);
  now += 2000;
  expect(rested()).toBe(false);
  round("fab-breathe-glow");
  expect(rested()).toBe(true);
});

test("the water, a spinner and a skeleton never rest", () => {
  now += LIVELY_MS * 10;
  for (const name of ["wave-slosh-front", "wave-slosh-back", "bubble-rise", "spin", "skeleton-shimmer"]) round(name);
  expect(document.querySelector("[data-rest]")).toBeNull();
});

test("another screen, the app back in front, and the last sheet closed wake it", () => {
  const sleep = () => {
    now += LIVELY_MS;
    round("fab-breathe-glow");
    expect(rested()).toBe(true);
  };
  sleep();
  viewChanged();
  expect(rested()).toBe(false);
  sleep();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(rested()).toBe(false);
  lockAppScroll("sheets");
  lockAppScroll("logger");
  sleep();
  unlockAppScroll("sheets");
  expect(rested()).toBe(true);
  unlockAppScroll("logger");
  expect(rested()).toBe(false);
  sleep();
  unlockAppScroll("sheets"); // nothing was open
  expect(rested()).toBe(true);
});
