// @vitest-environment jsdom
// The skeleton fade and its reverse (Phase 3.4a; src/components/skeleton.ts): a tab's skeleton shown
// again at sign-out must not be hidden by a fade that was still in flight.
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.hoisted(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

import { fadeOutSkeleton, showSkeleton } from "../../src/components/skeleton";

let node: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  node = document.createElement("div");
  node.id = "test-skeleton";
  document.body.appendChild(node);
});
afterEach(() => {
  node.remove();
  vi.useRealTimers();
});

test("the fade ends hidden, after 220 ms", () => {
  fadeOutSkeleton("test-skeleton");
  expect(node.classList.contains("skeleton-hiding")).toBe(true);
  expect(node.hidden).toBe(false);
  vi.advanceTimersByTime(220);
  expect(node.hidden).toBe(true);
  expect(node.classList.contains("skeleton-hiding")).toBe(false);
});

test("shown again after the fade: visible", () => {
  fadeOutSkeleton("test-skeleton");
  vi.advanceTimersByTime(220);
  showSkeleton("test-skeleton");
  expect(node.hidden).toBe(false);
});

test("shown again mid-fade: the pending fade does not hide it later", () => {
  fadeOutSkeleton("test-skeleton");
  vi.advanceTimersByTime(100);
  showSkeleton("test-skeleton");
  expect(node.classList.contains("skeleton-hiding")).toBe(false);
  vi.advanceTimersByTime(500);
  expect(node.hidden).toBe(false);
  // And it can fade out again normally.
  fadeOutSkeleton("test-skeleton");
  vi.advanceTimersByTime(220);
  expect(node.hidden).toBe(true);
});

test("a missing skeleton is ignored", () => {
  expect(() => showSkeleton("nope")).not.toThrow();
});
