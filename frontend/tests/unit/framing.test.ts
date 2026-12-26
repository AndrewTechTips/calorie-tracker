// Where the camera stands (framing.ts): he fits between the hearts and the
// questions, with room for a line, on every screen he is opened on.
import { describe, expect, it } from "vitest";
import { frameOllie, HEAD_TOP, type Room } from "../../src/coach/framing";

const FOV = 40;
/** The pixel, from the top, that a height in metres is drawn at. */
function pixels(room: Room) {
  const { distance, targetY } = frameOllie(room, FOV);
  const scale = room.height / (2 * distance * Math.tan((FOV * Math.PI) / 360));
  return { scale, at: (y: number) => room.height / 2 - (y - targetY) * scale };
}

describe("frameOllie", () => {
  it.each([
    ["a tall phone", { width: 412, height: 915, top: 128, bottom: 700 }],
    ["a phone", { width: 360, height: 740, top: 128, bottom: 525 }],
    ["a window on a computer", { width: 480, height: 850, top: 128, bottom: 660 }],
  ])("%s: all of him, his wings, and a line over his head", (_, room) => {
    const { scale, at } = pixels(room);
    expect(at(0)).toBeLessThanOrEqual(room.bottom);
    expect(at(HEAD_TOP)).toBeGreaterThanOrEqual(room.top + 83);
    expect(1.85 * scale).toBeLessThanOrEqual(room.width + 1);
  });

  it("with hardly any room his feet go behind the questions, never his head behind the hearts", () => {
    const room = { width: 320, height: 568, top: 128, bottom: 340 };
    const { at } = pixels(room);
    expect(at(0)).toBeGreaterThan(room.bottom);
    expect(at(HEAD_TOP)).toBeCloseTo(room.top + 84);
  });

  it("with a tall hat he steps back, and the hat is under the line", () => {
    const room = { width: 412, height: 915, top: 128, bottom: 560 };
    const { at } = pixels({ ...room, hat: 0.24 });
    expect(at(HEAD_TOP + 0.24)).toBeGreaterThanOrEqual(room.top + 83);
    expect(at(0)).toBeLessThanOrEqual(room.bottom + 1);
  });

  it("while he is dressed all of him is in sight on the smallest phone too, in a hat", () => {
    const room = { width: 320, height: 568, top: 126, bottom: 349, hat: 0.24, dressing: true };
    const { at } = pixels(room);
    expect(at(0)).toBeLessThanOrEqual(room.bottom + 1);
    expect(at(HEAD_TOP + 0.24)).toBeGreaterThanOrEqual(room.top + 71);
  });

  it("steps down for a long answer where there is no room for it, and only there", () => {
    const small = { width: 320, height: 568, top: 128, bottom: 340 };
    expect(pixels({ ...small, line: 120 }).at(HEAD_TOP)).toBeCloseTo(small.top + 134);
    // Never out of sight, however long.
    expect(pixels({ ...small, line: 900 }).at(HEAD_TOP)).toBeCloseTo(small.bottom - 70);
    const tall = { width: 412, height: 915, top: 128, bottom: 700 };
    expect(pixels({ ...tall, line: 120 })).toMatchObject({ scale: pixels(tall).scale });
    expect(pixels({ ...tall, line: 120 }).at(0)).toBeCloseTo(pixels(tall).at(0));
  });

  it("does not grow without end on a large screen", () => {
    expect(pixels({ width: 2000, height: 1600, top: 8, bottom: 1400 }).scale).toBeLessThanOrEqual(300.1);
  });
});
