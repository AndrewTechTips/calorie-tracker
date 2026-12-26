import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/shell/rest", () => ({ subscribeWake: () => {} }));
vi.mock("../../src/dashboard/ollie", () => ({ getSaying: () => null, seen: () => true }));
const { littleThing, pupilsTowards } = await import("../../src/dashboard/ollieAlive");

const many = Array.from({ length: 50 }, (_, i) => i / 50);

describe("what he does by himself on the home screen", () => {
  it("is never the same twice running", () => {
    for (const face of ["open", "happy"])
      for (const last of ["blink", "glance", "tilt", "wave", "stretch"] as const) for (const r of many) expect(littleThing(face, last, r)).not.toBe(last);
  });

  it("needs his eyes open for a blink or a glance; asleep he only sighs", () => {
    expect(new Set(many.map((r) => littleThing("happy", null, r)))).toEqual(new Set(["tilt", "wave", "stretch"]));
    expect(new Set(many.map((r) => littleThing("open", null, r)))).toEqual(new Set(["blink", "glance", "tilt", "wave", "stretch"]));
    expect(many.every((r) => littleThing("asleep", "sigh", r) === "sigh")).toBe(true);
  });
});

describe("where his eyes go", () => {
  const eyes = { x: 50, y: 200 };
  it("is where the finger is, and never out of the white", () => {
    expect(pupilsTowards(eyes, eyes)).toEqual({ x: 0, y: 0 });
    for (let a = 0; a < 360; a += 15) {
      const to = { x: eyes.x + 400 * Math.cos((a * Math.PI) / 180), y: eyes.y + 400 * Math.sin((a * Math.PI) / 180) };
      const { x, y } = pupilsTowards(eyes, to);
      // The pupil (6.5) sits 2.5 right of and 2 under the middle of the eye (14).
      expect(Math.hypot(x + 2.5, y + 2) + 6.5).toBeLessThanOrEqual(14);
      if (Math.abs(to.x - eyes.x) > 1) expect(Math.sign(x)).toBe(Math.sign(to.x - eyes.x));
    }
  });
});
