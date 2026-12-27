// Ollie in 3D: the speech bubble's lifetime and the
// controller's state machine, driven against a fake <model-viewer>.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIPS } from "../../src/coach/ollie3d";

vi.mock("../../src/api/api", () => ({ api: { updateWardrobe: () => Promise.resolve({}) } }));

class FakeClassList {
  set = new Set<string>();
  add(c: string) {
    this.set.add(c);
  }
  remove(c: string) {
    this.set.delete(c);
  }
  contains(c: string) {
    return this.set.has(c);
  }
}

/** What model-viewer keeps its scene under. */
const SCENE = Symbol("scene");

class FakeModel extends EventTarget {
  loaded = false;
  availableAnimations: string[] = [...CLIPS];
  animationName = "idle";
  currentTime = 0;
  paused = true;
  duration = 6;
  cameraOrbit = "";
  updateComplete = Promise.resolve();
  attrs = new Map<string, string>([["data-src", "ollie.glb"]]);
  dataset = { src: "ollie.glb" };
  plays: { clip: string; repetitions?: number }[] = [];
  /** As in ollie.glb: a speck, until he wears it. The cape hangs on two joints. */
  things = ["wear_chef", "wear_crown", "wear_cape", "wear_cape_1", "body"].map((name) => {
    const node = { name, visible: true, size: name === "body" ? 1 : 1e-4, scale: { setScalar: (size: number) => Object.assign(node, { size }) } };
    return node;
  });
  [SCENE] = { traverse: (fn: (node: unknown) => void) => this.things.forEach(fn), queueRender: () => {} };
  hotspot = "";
  updateHotspot({ position }: { position: string }) {
    this.hotspot = position;
  }
  getFieldOfView = () => 40;
  getCameraOrbit = () => ({ radius: 4 });
  getCameraTarget = () => ({ x: 0, y: 0.8 });
  /** Metres to pixels and back: 200 px high, whatever he measures. */
  getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
  wearing = () => this.things.filter(({ visible, size }) => visible && size > 0.5).map(({ name }) => name);
  getAttribute(name: string) {
    return this.attrs.get(name) ?? null;
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string) {
    this.attrs.delete(name);
  }
  play(options?: { repetitions?: number }) {
    this.paused = false;
    this.plays.push({ clip: this.animationName, repetitions: options?.repetitions });
  }
}

const sheet = { hidden: true };
const storage = new Map<string, string>();

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  storage.clear();
  sheet.hidden = true;
  const doc = new EventTarget() as EventTarget & { getElementById: (id: string) => unknown };
  doc.getElementById = (id: string) => (id === "ai-coach-sheet" ? sheet : null);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }));
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("customElements", { whenDefined: () => Promise.resolve() });
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
  });
  vi.stubGlobal("requestAnimationFrame", (fn: (now: number) => void) => setTimeout(() => fn(performance.now()), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
});
afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const { currentAccount, setAccount } = await import("../../src/data/accountStorage");
  if (!currentAccount()) setAccount("alice");
  const mod = await import("../../src/coach/ollie3d");
  const bubble = await import("../../src/coach/speechBubble");
  const model = new FakeModel();
  const stage = Object.assign(new EventTarget(), { classList: new FakeClassList(), offsetWidth: 0, getBoundingClientRect: () => ({ width: 0, height: 0 }) }) as unknown as HTMLElement;
  const { bringToLife } = await import("../../src/coach/life");
  const stop = bringToLife(model as unknown as never, stage);
  const letGo = mod.PetController.attach({ model: model as unknown as never, stage });
  const detach = () => {
    stop();
    letGo();
  };
  await vi.advanceTimersByTimeAsync(0);
  return { ...mod, bubble, model, stage, detach };
}

/** A tap in his face; what is not drawn yet has no other places. */
function poked(model: FakeModel) {
  model.dispatchEvent(new Event("pointerdown"));
  window.dispatchEvent(new Event("pointerup"));
}

/** Lets playOneShot's bounded wait and its .then run. */
const flush = () => vi.advanceTimersByTimeAsync(130);

describe("speechBubble", () => {
  it("each line fades out on its own, after a reading-speed time within bounds", async () => {
    const b = await import("../../src/coach/speechBubble");
    expect(b.bubbleLifetimeFor("OK")).toBe(b.BUBBLE_AUTO_HIDE_FLOOR_MS);
    expect(b.bubbleLifetimeFor("x".repeat(1000))).toBe(b.BUBBLE_AUTO_HIDE_CEIL_MS);
    expect(b.bubbleLifetimeFor("x".repeat(100))).toBe(5500);
    b.showBubble("Hi", { lifetimeMs: 1000 });
    expect(b.getBubble()).toMatchObject({ phase: "shown", text: "Hi", key: 1 });
    vi.advanceTimersByTime(999);
    expect(b.getBubble().phase).toBe("shown");
    vi.advanceTimersByTime(1);
    expect(b.getBubble().phase).toBe("out");
    // animationend never came (nothing animates in a closed sheet).
    vi.advanceTimersByTime(b.BUBBLE_OUT_FALLBACK_MS);
    expect(b.getBubble().phase).toBe("hidden");
  });

  it("a new line cancels the last one's fade, and a stale fade-out ends nothing", async () => {
    const b = await import("../../src/coach/speechBubble");
    b.showBubble("First", { lifetimeMs: 1000 });
    vi.advanceTimersByTime(1000);
    const oldKey = b.getBubble().key;
    b.showBubble("Second", { lifetimeMs: 5000 });
    b.bubbleFadedOut(oldKey);
    vi.advanceTimersByTime(4000);
    expect(b.getBubble()).toMatchObject({ phase: "shown", text: "Second" });
  });

  it("a new line cancels the last one's pending auto-hide", async () => {
    const b = await import("../../src/coach/speechBubble");
    b.showBubble("Short", { lifetimeMs: 1000 });
    vi.advanceTimersByTime(500);
    b.showBubble("Longer", { lifetimeMs: 5000 });
    vi.advanceTimersByTime(600);
    expect(b.getBubble()).toMatchObject({ phase: "shown", text: "Longer" });
  });

  it("an old line's fade-out ending never hides a newer one fading", async () => {
    const b = await import("../../src/coach/speechBubble");
    b.showBubble("A");
    const a = b.getBubble().key;
    b.dismissBubble();
    b.showBubble("B");
    b.dismissBubble();
    b.bubbleFadedOut(a);
    expect(b.getBubble()).toMatchObject({ phase: "out", text: "B" });
    b.bubbleFadedOut(b.getBubble().key);
    expect(b.getBubble().phase).toBe("hidden");
  });

  it("typing keeps the last line hidden underneath; reset can forget it", async () => {
    const b = await import("../../src/coach/speechBubble");
    b.showBubble("Last line");
    b.showBubble("", { typing: true });
    expect(b.getBubble()).toMatchObject({ phase: "shown", typing: true, text: "Last line" });
    b.hideTyping();
    expect(b.getBubble().typing).toBe(false);
    b.resetBubble();
    expect(b.getBubble()).toMatchObject({ phase: "hidden", text: "Last line" });
    b.resetBubble({ forget: true });
    expect(b.getBubble().text).toBe("");
  });

  it("dismissing a hidden bubble does nothing", async () => {
    const b = await import("../../src/coach/speechBubble");
    b.dismissBubble();
    expect(b.getBubble().phase).toBe("hidden");
  });
});

describe("the 3D controller", () => {
  it("starts released and loads the model on the first open, not at boot", async () => {
    const { PetController, model } = await setup();
    expect(model.getAttribute("src")).toBeNull();
    PetController.remount();
    expect(model.getAttribute("src")).toBe("ollie.glb");
  });

  it("an open asked for before the stage rendered loads the model on attach", async () => {
    const mod = await import("../../src/coach/ollie3d");
    mod.PetController.remount();
    const model = new FakeModel();
    mod.PetController.attach({ model: model as never, stage: { classList: new FakeClassList() } as never });
    expect(model.getAttribute("src")).toBe("ollie.glb");
  });

  it("waits for the sheet to come up before it loads him, however late the stage is there", async () => {
    const mod = await import("../../src/coach/ollie3d");
    mod.PetController.remount(450);
    const model = new FakeModel();
    mod.PetController.attach({ model: model as never, stage: { classList: new FakeClassList() } as never });
    expect(model.getAttribute("src")).toBeNull();
    vi.advanceTimersByTime(450);
    expect(model.getAttribute("src")).toBe("ollie.glb");
  });

  it("closed before he was loaded, he is not", async () => {
    const { PetController, model } = await setup();
    PetController.remount(450);
    PetController.scheduleIdleTeardown();
    vi.advanceTimersByTime(1000);
    expect(model.getAttribute("src")).toBeNull();
  });

  it("releases the model after a long close, never while the sheet is open, and a reopen cancels it", async () => {
    const { PetController, model, MODEL_IDLE_TEARDOWN_MS } = await setup();
    PetController.remount();
    PetController.scheduleIdleTeardown();
    PetController.remount();
    vi.advanceTimersByTime(MODEL_IDLE_TEARDOWN_MS);
    expect(model.getAttribute("src")).toBe("ollie.glb");
    PetController.scheduleIdleTeardown();
    sheet.hidden = false;
    vi.advanceTimersByTime(MODEL_IDLE_TEARDOWN_MS);
    expect(model.getAttribute("src")).toBe("ollie.glb");
    sheet.hidden = true;
    PetController.scheduleIdleTeardown();
    vi.advanceTimersByTime(MODEL_IDLE_TEARDOWN_MS);
    expect(model.getAttribute("src")).toBeNull();
    PetController.remount();
    expect(model.getAttribute("src")).toBe("ollie.glb");
  });

  it("loops a state's clip, and does not restart one already playing", async () => {
    const { PetController, model } = await setup();
    model.dispatchEvent(new Event("load"));
    expect(model.plays.at(-1)).toEqual({ clip: "idle", repetitions: Number.POSITIVE_INFINITY });
    PetController.setState("thinking");
    expect(model.plays.at(-1)?.clip).toBe("thinking");
    PetController.setState("talking");
    PetController.setState("talking");
    expect(model.plays.filter((p) => p.clip === "talking")).toHaveLength(1);
  });

  it("a poke plays once, locks for the whole clip, squashes every tap, and counts it", async () => {
    const { PetController, model, stage, reactionHoldMs } = await setup();
    model.dispatchEvent(new Event("load"));
    PetController.setPokeResponder(() => "Hello!");
    poked(model);
    await flush();
    expect(model.plays.at(-1)).toEqual({ clip: "flex", repetitions: 1 });
    expect(PetController.isAnimating()).toBe(true);
    expect((stage.classList as unknown as FakeClassList).contains("pet-reaction")).toBe(true);
    // 1 s later, mid-flex: a second tap only squashes.
    vi.advanceTimersByTime(1000);
    poked(model);
    await flush();
    expect(model.plays.filter((p) => p.clip === "flex")).toHaveLength(1);
    expect(storage.get("ollieTapCount:alice")).toBe("2");
    // 'finished' never arrives: the hold returns him to idle.
    vi.advanceTimersByTime(reactionHoldMs(6));
    expect(PetController.isAnimating()).toBe(false);
    expect(model.plays.at(-1)?.clip).toBe("idle");
    // The next one is another trick.
    poked(model);
    await flush();
    expect(model.plays.at(-1)).toEqual({ clip: "peer", repetitions: 1 });
  });

  it("a poke's line shows at once, before the clip", async () => {
    const { PetController, model, bubble } = await setup();
    PetController.setPokeResponder(() => "You logged eggs!");
    poked(model);
    expect(bubble.getBubble()).toMatchObject({ phase: "shown", text: "You logged eggs!" });
    // A reaction stays up longer than a chat line.
    vi.advanceTimersByTime(bubble.REACTION_BUBBLE_MIN_MS - 1);
    expect(bubble.getBubble().phase).toBe("shown");
  });

  it("a log celebrated before the sheet was ever opened still leaves its line", async () => {
    const mod = await import("../../src/coach/ollie3d");
    const bubble = await import("../../src/coach/speechBubble");
    mod.PetController.answer("Yum, eggs!", "eat");
    expect(bubble.getBubble()).toMatchObject({ phase: "shown", text: "Yum, eggs!" });
  });

  it("a reply on a model with no talking clip keeps a reaction's end from forcing idle", async () => {
    const { PetController, model } = await setup();
    model.availableAnimations = ["idle", "eat"];
    model.dispatchEvent(new Event("load"));
    PetController.answer("Yum!", "eat");
    await flush();
    PetController.speak("Answer");
    model.dispatchEvent(new Event("finished"));
    expect(PetController.getState()).toBe("talking");
    expect(model.plays.at(-1)?.clip).toBe("eat");
  });

  it("a log answered interrupts a poke mid-flight", async () => {
    const { PetController, model } = await setup();
    model.dispatchEvent(new Event("load"));
    poked(model);
    await flush();
    PetController.answer("Yum!", "eat");
    await flush();
    expect(model.plays.at(-1)).toEqual({ clip: "eat", repetitions: 1 });
  });

  it("a reply that takes over during a reaction keeps the model when it ends", async () => {
    const { PetController, model } = await setup();
    model.dispatchEvent(new Event("load"));
    PetController.answer("Yum!", "eat");
    await flush();
    PetController.speak("Here's my answer");
    model.dispatchEvent(new Event("finished"));
    expect(model.plays.at(-1)?.clip).toBe("talking");
    expect(PetController.getState()).toBe("talking");
  });

  it("speaks, then goes back to idle after the talking beat unless thinking again", async () => {
    const { PetController, model, bubble, TALKING_PULSE_MS } = await setup();
    model.dispatchEvent(new Event("load"));
    PetController.speak("Hi", { isError: true });
    expect(bubble.getBubble()).toMatchObject({ phase: "shown", text: "Hi", error: true });
    vi.advanceTimersByTime(TALKING_PULSE_MS);
    expect(PetController.getState()).toBe("idle");
    PetController.speak("Again");
    PetController.showTyping();
    vi.advanceTimersByTime(TALKING_PULSE_MS);
    expect(PetController.getState()).toBe("thinking");
    expect(bubble.getBubble().typing).toBe(true);
  });

  it("reset hides the bubble, drops the lock and returns to idle; so does leaving the app", async () => {
    const { PetController, model, bubble } = await setup();
    model.dispatchEvent(new Event("load"));
    poked(model);
    await flush();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(bubble.getBubble().phase).toBe("hidden");
    expect(PetController.isAnimating()).toBe(false);
    poked(model);
    await flush();
    expect(model.plays.at(-1)).toEqual({ clip: "peer", repetitions: 1 });
  });

  it("his hello is seen to its end, and then he does what he was asked meanwhile", async () => {
    const { PetController, model } = await setup();
    model.dispatchEvent(new Event("load"));
    PetController.greet();
    // His opening line comes in the same instant.
    PetController.showTyping();
    await flush();
    expect(model.plays.at(-1)).toEqual({ clip: "wave", repetitions: 1 });
    model.dispatchEvent(new Event("finished"));
    expect(model.plays.at(-1)).toEqual({ clip: "thinking", repetitions: Number.POSITIVE_INFINITY });
    // A poke does not wait for it.
    PetController.greet("eat");
    await flush();
    PetController.hideTyping();
    poked(model);
    await flush();
    expect(model.plays.at(-1)?.clip).toBe("flex");
    PetController.speak("Hi");
    expect(model.plays.at(-1)?.clip).toBe("talking");
  });

  it("a hello asked for while he is still loading comes once he is there", async () => {
    const { PetController, model } = await setup();
    model.availableAnimations = [];
    PetController.greet("drink");
    PetController.showTyping();
    await flush();
    expect(model.plays).toEqual([]);
    model.availableAnimations = [...CLIPS];
    model.dispatchEvent(new Event("load"));
    await flush();
    expect(model.plays.at(-1)).toEqual({ clip: "drink", repetitions: 1 });
    model.dispatchEvent(new Event("finished"));
    expect(model.plays.at(-1)?.clip).toBe("thinking");
  });

  it("...unless the sheet closed first", async () => {
    const { PetController, model } = await setup();
    PetController.greet();
    PetController.reset();
    model.dispatchEvent(new Event("load"));
    await flush();
    expect(model.plays.map((p) => p.clip)).toEqual(["idle"]);
  });

  it("on a bad day he rests sleepy, without breaking off what he is doing", async () => {
    const { PetController, model } = await setup();
    PetController.setTired(true);
    model.dispatchEvent(new Event("load"));
    expect(model.plays.at(-1)?.clip).toBe("tired");
    PetController.setTired(false);
    expect(model.plays.at(-1)?.clip).toBe("idle");
    PetController.setState("thinking");
    PetController.setTired(true);
    expect(model.plays.at(-1)?.clip).toBe("thinking");
    PetController.setState("idle");
    expect(model.plays.at(-1)?.clip).toBe("tired");
  });

  it("the model has every movement the code asks for, and no other", () => {
    const glb = readFileSync(new URL("../../src/coach/ollie.glb", import.meta.url));
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()) as { animations: { name: string }[] };
    expect(json.animations.map((a) => a.name).sort()).toEqual([...CLIPS].sort());
  });

  it("detach removes its listeners", async () => {
    const { model, detach } = await setup();
    detach();
    poked(model);
    expect(storage.get("ollieTapCount:alice")).toBeUndefined();
  });

  it("the hold is the clip's own length, clamped", async () => {
    const { reactionHoldMs, REACTION_HOLD_FALLBACK_MS, REACTION_HOLD_MIN_MS, REACTION_HOLD_MAX_MS } = await import("../../src/coach/ollie3d");
    expect(reactionHoldMs(2)).toBe(2140);
    expect(reactionHoldMs(0)).toBe(REACTION_HOLD_FALLBACK_MS);
    expect(reactionHoldMs(Number.NaN)).toBe(REACTION_HOLD_FALLBACK_MS);
    expect(reactionHoldMs(0.1)).toBe(REACTION_HOLD_MIN_MS);
    expect(reactionHoldMs(60)).toBe(REACTION_HOLD_MAX_MS);
  });

  describe("what he wears", () => {
    const dressed = async () => {
      const { hearWardrobe, putOn } = await import("../../src/coach/wardrobe");
      (await import("../../src/data/accountStorage")).setAccount("alice");
      hearWardrobe({ owned: ["chef", "crown", "cape"], worn: { head: "crown" } });
      const s = await setup();
      s.PetController.remount();
      s.model.loaded = true;
      s.model.dispatchEvent(new Event("load"));
      return { ...s, putOn };
    };

    it("is on him as he comes, both halves of a thing at once, and nothing else", async () => {
      const { model, putOn } = await dressed();
      expect(model.wearing()).toEqual(["wear_crown", "body"]);
      putOn("cape");
      await vi.advanceTimersByTimeAsync(1000);
      expect(model.wearing()).toEqual(["wear_crown", "wear_cape", "wear_cape_1", "body"]);
      putOn("crown");
      expect(model.wearing()).toEqual(["wear_cape", "wear_cape_1", "body"]);
    });

    it("raises what he says over a tall hat", async () => {
      const { model, putOn } = await dressed();
      const height = () => Number(model.hotspot.split(" ")[1]);
      const crown = height();
      putOn("chef");
      expect(height()).toBeGreaterThan(crown);
      putOn("chef");
      expect(height()).toBeLessThan(crown);
    });

    it("a model-viewer that hides its scene leaves him as he is", async () => {
      const { hearWardrobe } = await import("../../src/coach/wardrobe");
      (await import("../../src/data/accountStorage")).setAccount("alice");
      hearWardrobe({ owned: ["crown"], worn: { head: "crown" } });
      const { model, PetController } = await setup();
      Object.defineProperty(model, SCENE, { value: undefined });
      delete (model as unknown as Record<symbol, unknown>)[SCENE];
      PetController.remount();
      model.loaded = true;
      expect(() => model.dispatchEvent(new Event("load"))).not.toThrow();
      expect(model.wearing()).toEqual(["body"]);
    });
  });
});
