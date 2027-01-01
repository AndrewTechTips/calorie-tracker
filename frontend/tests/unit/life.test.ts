// What a touch does by where it lands on Ollie, his gaze, and what he does
// with himself (src/coach/life.ts), against a fake <model-viewer>.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip } from "../../src/coach/ollie3d";

vi.mock("../../src/api/api", () => ({ api: { updateWardrobe: () => Promise.resolve({}) } }));

const SCENE = Symbol("scene");
/** 100 px to a metre, his feet at the bottom middle: at(x, y) in metres. */
const PX = 100;
const RADIUS = 2 / (2 * Math.tan((40 * Math.PI) / 360));
const at = (x: number, y: number) => ({ clientX: 100 + x * PX, clientY: 200 - y * PX });

class FakeModel extends EventTarget {
  loaded = true;
  availableAnimations: string[] = [];
  animationName = "idle";
  currentTime = 0;
  paused = true;
  duration = 2;
  cameraOrbit = "";
  updateComplete = Promise.resolve();
  dataset = { src: "ollie.glb" };
  src: string | null = "ollie.glb";
  plays: string[] = [];
  gaze = { name: "gaze", visible: true, scale: { setScalar() {} }, turned: [0, 0], rotation: { set: (pitch: number, yaw: number) => Object.assign(this.gaze, { turned: [pitch, yaw] }) } };
  [SCENE] = { traverse: (fn: (node: unknown) => void) => fn(this.gaze) };
  updateHotspot() {}
  jumpCameraToGoal() {}
  getFieldOfView = () => 40;
  getCameraOrbit = () => ({ radius: RADIUS });
  getCameraTarget = () => ({ x: 0, y: 1 });
  getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
  getAttribute = () => this.src;
  setAttribute() {}
  removeAttribute() {}
  play(options?: { repetitions?: number }) {
    this.paused = false;
    this.plays.push(this.animationName + (options?.repetitions === 1 ? "" : "…"));
  }
}

const storage = new Map<string, string>();
const hearts = { count: 0 };
let resized: () => void = () => {};
let reduced = false;
let writing = false;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: new Date("2026-06-01T12:00:00") });
  storage.clear();
  hearts.count = 0;
  reduced = writing = false;
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    getElementById: () => null,
    createElementNS: () => ({ setAttribute() {}, append() {}, addEventListener() {}, style: { setProperty() {} } }),
  });
  Object.defineProperty(doc, "activeElement", { get: () => (writing ? { id: "ai-coach-chat-input" } : null) });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { matchMedia: (query: string) => ({ matches: reduced && query.includes("reduce") }) }));
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("customElements", { whenDefined: () => Promise.resolve() });
  vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) });
  vi.stubGlobal("requestAnimationFrame", (fn: (now: number) => void) => setTimeout(() => fn(performance.now()), 16));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(fn: () => void) {
        resized = fn;
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setup({ hand }: { hand?: "teddy" | "dumbbell" | "balloon" | "carrot" } = {}) {
  (await import("../../src/data/accountStorage")).setAccount("alice");
  if (hand) (await import("../../src/coach/wardrobe")).hearWardrobe({ owned: [hand], worn: { hand } });
  const { CLIPS, PetController } = await import("../../src/coach/ollie3d");
  const { bringToLife } = await import("../../src/coach/life");
  const bubble = await import("../../src/coach/speechBubble");
  const model = new FakeModel();
  const stage = Object.assign(new EventTarget(), {
    classList: { add() {}, remove() {} },
    offsetWidth: 200,
    offsetHeight: 200,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
    append: () => hearts.count++,
    contains: () => true,
  });
  model.availableAnimations = [...CLIPS];
  PetController.attach({ model: model as never, stage: stage as never });
  const stop = bringToLife(model as never, stage as never);
  (await import("../../src/coach/petModel")).resetPet();
  const observed = resized;
  await vi.dynamicImportSettled();
  await (await import("../../src/i18n")).loadChunk("progress");
  await vi.advanceTimersByTimeAsync(0);
  model.plays.length = 0; // he rests
  const touch = (type: string, x = 0, y = 0, target: EventTarget = model, pointerType = "touch") =>
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { ...at(x, y), pointerId: 1, pointerType, button: 0 }));
  return {
    PetController,
    bubble,
    model,
    stage,
    stop,
    open: observed,
    down: (x: number, y: number) => touch("pointerdown", x, y),
    move: (x: number, y: number, how?: string) => touch("pointermove", x, y, window, how),
    up: () => touch("pointerup", 0, 0, window),
    later: (ms: number) => vi.advanceTimersByTimeAsync(ms),
  };
}

describe("spotAt", () => {
  it.each([
    [0, 1.3, "head"],
    [-0.3, 1.2, "head"],
    [0, 0.9, "face"],
    [0, 0.4, "belly"],
    [-0.42, 0.4, "wingL"],
    [0.42, 0.4, "wingR"],
    [0.9, 0.9, "air"],
    [0, 1.8, "air"],
  ] as const)("%f, %f is his %s", async (x, y, spot) => {
    const { spotAt } = await import("../../src/coach/life");
    expect(spotAt({ x, y })).toBe(spot);
  });

  it("a hat is his head too, and what he holds his wing", async () => {
    const { spotAt } = await import("../../src/coach/life");
    expect(spotAt({ x: 0, y: 1.7 }, { hat: 0.3 })).toBe("head");
    expect(spotAt({ x: -0.75, y: 1.0 }, { held: 1.4 })).toBe("wingL");
    expect(spotAt({ x: 0, y: 1.2 }, { held: 1.4 })).toBe("head");
  });
});

describe("pastime", () => {
  it("never the same twice running, whatever the draw", async () => {
    const { pastime } = await import("../../src/coach/life");
    for (const last of ["yawn", "fluff", "peer", "spin", "hug"] as Clip[])
      for (let random = 0; random < 1; random += 0.05)
        for (const tired of [true, false]) expect(pastime({ tired, held: "hug", hour: 12, last }, random)).not.toBe(last);
  });

  it("plays with what he holds; on a bad day he only yawns and shakes his feathers", async () => {
    const { pastime } = await import("../../src/coach/life");
    const all = (what: { tired: boolean; held?: Clip }) => new Set(Array.from({ length: 40 }, (_, i) => pastime({ ...what, hour: 12 }, i / 40)));
    expect(all({ tired: false, held: "tug" })).toContain("tug");
    expect(all({ tired: false })).toEqual(new Set(["fluff", "peer", "yawn", "spin"]));
    expect(all({ tired: true, held: "lift" })).toEqual(new Set(["yawn", "fluff"]));
  });
});

describe("touched", () => {
  it.each([
    ["belly", 0, 0.4, "tickle", /tickles|belly/],
    ["left wing", -0.45, 0.4, "fiveL", /High five|Up top/],
    ["right wing", 0.45, 0.4, "fiveR", /High five|Up top/],
  ] as const)("his %s", async (_, x, y, clip, line) => {
    const { down, up, later, model, bubble } = await setup();
    down(x, y);
    expect(bubble.getBubble().text).toMatch(line);
    await later(130);
    up();
    expect(model.plays.at(-1)).toBe(clip);
    expect(storage.get("ollieTapCount:alice")).toBe("1");
  });

  it.each([
    ["teddy", "hug"],
    ["dumbbell", "lift"],
    ["balloon", "tug"],
    ["carrot", "hug"],
  ] as const)("the %s in his wing: he shows you", async (hand, clip) => {
    const { down, later, model, bubble } = await setup({ hand });
    down(-0.5, 0.4);
    await later(130);
    expect(model.plays.at(-1)).toBe(clip);
    expect(bubble.getBubble().phase).toBe("shown");
  });

  it("stroked on the head he goes on enjoying it until you let go, with hearts", async () => {
    const { down, move, up, later, model, bubble, PetController } = await setup();
    down(0, 1.3);
    expect(model.plays.at(-1)).toBe("cuddle…");
    expect(bubble.getBubble().text).toMatch(/there|asleep/);
    for (let i = 0; i < 10; i++) {
      move(i % 2 ? 0.2 : -0.2, 1.3);
      await later(500);
    }
    expect(PetController.isHeld()).toBe(true);
    expect(hearts.count).toBeGreaterThan(8);
    up();
    await later(10);
    expect(PetController.isHeld()).toBe(false);
    expect(model.plays.at(-1)).toBe("idle…");
    const before = hearts.count;
    await later(3000);
    expect(hearts.count).toBe(before);
  });

  it("a mere tap there is still enjoyed for a moment", async () => {
    const { down, up, later, PetController } = await setup();
    down(0, 1.3);
    up();
    await later(1500);
    expect(PetController.isHeld()).toBe(true);
    await later(400);
    expect(PetController.isHeld()).toBe(false);
  });

  it("does not turn him as well: the camera never hears of it", async () => {
    const { model, down, up } = await setup();
    const heard = vi.fn();
    model.addEventListener("pointerdown", heard);
    const stopped = vi.spyOn(Event.prototype, "stopPropagation");
    down(0, 1.3);
    up();
    expect(stopped).toHaveBeenCalledTimes(1);
    down(0, 0.4);
    expect(stopped).toHaveBeenCalledTimes(1);
    stopped.mockRestore();
  });

  it("an answer he is giving stays up while he is stroked, and one on its way is waited for", async () => {
    const { down, up, later, bubble, PetController, model } = await setup();
    PetController.speak("Eat some protein.");
    down(0, 1.3);
    expect(bubble.getBubble().text).toBe("Eat some protein.");
    up();
    await later(2000);
    PetController.showTyping();
    down(0, 0.4);
    expect(bubble.getBubble().typing).toBe(true);
    expect(model.plays.at(-1)).toBe("thinking…");
  });

  it("asked something meanwhile, he does it once let go", async () => {
    const { down, up, later, model, PetController } = await setup();
    down(0, 1.3);
    PetController.setState("thinking");
    expect(model.plays.at(-1)).toBe("cuddle…");
    up();
    await later(2000);
    expect(model.plays.at(-1)).toBe("thinking…");
  });

  it("elsewhere on him he answers at once; the same spot again only once he is done", async () => {
    const { down, up, later, model } = await setup();
    down(0, 0.4);
    up();
    await later(800);
    down(0, 0.4);
    up();
    await later(130);
    expect(model.plays.filter((p) => p === "tickle")).toHaveLength(1);
    down(0.45, 0.4);
    up();
    await later(130);
    expect(model.plays.at(-1)).toBe("fiveR");
  });

  it("beside him he only looks, and it does not count", async () => {
    const { down, up, later, model } = await setup();
    down(0.9, 1.5);
    await later(600);
    const [pitch = 0, yaw = 0] = model.gaze.turned;
    expect(yaw).toBeGreaterThan(0.35);
    expect(pitch).toBeLessThan(-0.2);
    expect(model.plays).toEqual([]);
    expect(storage.get("ollieTapCount:alice")).toBeUndefined();
    up();
    await later(3000);
    expect(model.gaze.turned).toEqual([0, 0]);
  });

  it("looks after the finger, and after a mouse that touches nothing", async () => {
    const { down, move, up, later, model } = await setup();
    down(0.9, 0.9);
    await later(500);
    move(-0.9, 0.9);
    await later(900);
    expect(model.gaze.turned[1]).toBeLessThan(-0.35);
    up();
    await later(3000);
    move(0.9, 0.9);
    await later(500);
    expect(model.gaze.turned[1]).toBe(0);
    move(0.9, 0.9, "mouse");
    await later(900);
    expect(model.gaze.turned[1]).toBeGreaterThan(0.35);
  });

  it("asked not to move he only answers", async () => {
    reduced = true;
    const { down, up, later, model, bubble } = await setup();
    down(0, 1.3);
    await later(500);
    up();
    expect(bubble.getBubble().phase).toBe("shown");
    expect(model.plays).toEqual([]);
    expect(model.gaze.turned).toEqual([0, 0]);
    expect(hearts.count).toBe(0);
  });
});

describe("left to himself", () => {
  it("does something now and then while his screen is open, without a word, and stops with it", async () => {
    const { open, stage, later, model, bubble } = await setup();
    await later(60_000);
    expect(model.plays).toEqual([]);
    open();
    await later(60_000);
    const done = model.plays.filter((p) => !p.endsWith("…"));
    expect(done.length).toBeGreaterThan(2);
    expect(done.length).toBeLessThan(8);
    done.forEach((clip, i) => expect(clip).not.toBe(done[i - 1]));
    expect(bubble.getBubble().phase).toBe("hidden");
    stage.offsetHeight = 0;
    open();
    const before = model.plays.length;
    await later(120_000);
    expect(model.plays.length - before).toBeLessThanOrEqual(1); // back to idle
  });

  it("not while he speaks, is dressed, or you are writing", async () => {
    const { open, later, model, bubble } = await setup();
    const { setWardrobeOpen } = await import("../../src/coach/wardrobe");
    open();
    bubble.showBubble("Something long");
    await later(30_000);
    expect(model.plays).toEqual([]);
    bubble.resetBubble();
    writing = true;
    await later(30_000);
    expect(model.plays).toEqual([]);
    writing = false;
    setWardrobeOpen(true);
    await later(30_000);
    expect(model.plays).toEqual([]);
    setWardrobeOpen(false);
    await later(10_000);
    expect(model.plays.length).toBeGreaterThan(0);
  });
});
