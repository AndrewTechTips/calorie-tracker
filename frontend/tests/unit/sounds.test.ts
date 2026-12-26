// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from "vitest";

const made: string[] = [];
const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() });
class Speaker {
  state = "suspended";
  currentTime = 0;
  sampleRate = 8000;
  destination = {};
  resume = async () => {
    await slow;
    this.state = "running";
  };
  suspend = async () => {};
  node(kind: string) {
    made.push(kind);
    const node = { connect: (to: unknown) => to, disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), gain: param(), frequency: param(), Q: param() };
    return node;
  }
  createGain = () => this.node("gain");
  createOscillator = () => this.node("tone");
  createBufferSource = () => this.node("noise");
  createBiquadFilter = () => this.node("filter");
  createBuffer = (_: number, long: number) => ({ getChannelData: () => new Float32Array(long) });
}
let slow: Promise<void> = Promise.resolve();
const heard = () => made.some((kind) => kind === "tone" || kind === "noise");

async function open({ kept = null as string | null, sheet = true } = {}) {
  vi.resetModules();
  localStorage.clear();
  if (kept) localStorage.setItem("ironlog_ollie_sounds", kept);
  document.body.innerHTML = `<div id="ai-coach-sheet"${sheet ? "" : " hidden"}></div>`;
  return import("../../src/coach/sounds");
}

beforeEach(() => {
  made.length = 0;
  slow = Promise.resolve();
  vi.stubGlobal("AudioContext", Speaker);
});

test("silent until asked for", async () => {
  const { play } = await open();
  await play("tickle");
  expect(made).toEqual([]);
});

test("asked for: heard at once, and remembered", async () => {
  const { setSounds } = await open();
  setSounds(true);
  await vi.waitFor(() => expect(heard()).toBe(true));
  expect(localStorage.getItem("ironlog_ollie_sounds")).toBe("on");
  setSounds(false);
  expect(localStorage.getItem("ironlog_ollie_sounds")).toBe("off");
});

test("nothing outside his sheet, nor for a movement without a sound", async () => {
  await (await open({ kept: "on", sheet: false })).play("tickle");
  await (await open({ kept: "on" })).play("yawn");
  expect(made).toEqual([]);
});

test("a phone that wakes its sound too late says nothing", async () => {
  const { play } = await open({ kept: "on" });
  let wake = () => {};
  slow = new Promise((ok) => {
    wake = ok;
  });
  const playing = play("wave");
  await new Promise((ok) => setTimeout(ok, 350));
  wake();
  await playing;
  expect(heard()).toBe(false);
});

test("a phone with no sound at all is no error", async () => {
  vi.stubGlobal("AudioContext", undefined);
  await expect((await open({ kept: "on" })).play("wave")).resolves.toBeUndefined();
});
