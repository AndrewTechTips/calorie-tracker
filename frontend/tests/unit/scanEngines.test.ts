// The scan sheet's engines:
// how far a result is trusted, what a failure says, the answer cache's keys,
// voice input and the barcode camera. No real DOM: the few elements the
// engines touch are stand-ins.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

let language = "en";
vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => k, translate: (k: string) => k, getLanguage: () => language }));

import { BARCODE_CONFIRM_FRAMES, BARCODE_FORMATS, barcodeStreamEnded, startBarcodeScanner, stopBarcodeScanner } from "../../src/log/barcodeScanner";
import { describeCacheKey, photoCacheKey } from "../../src/log/scanCacheKeys";
import { classifyConfidence, macroSourceConfidence, noteConfidence, verifiedCount } from "../../src/log/scanConfidence";
import { attachErrorMessage, barcodeErrorMessage, scanErrorMessage } from "../../src/log/scanErrors";
import { isListeningTo, isVoiceInputSupported, RETRY_DELAY_MS, stopVoiceInput, toggleVoiceInput, type VoiceTarget } from "../../src/log/voiceInput";

describe("confidence", () => {
  const src = (...sources: (string | null)[]) => sources.map((macro_source) => ({ macro_source }));

  test("a note reads high when absent, low on a doubt marker, medium otherwise", () => {
    expect(noteConfidence(null)).toBe("high");
    expect(noteConfidence("")).toBe("high");
    expect(noteConfidence("Portion estimated from the plate size")).toBe("medium");
    expect(noteConfidence("The photo is BLURRY")).toBe("low");
    expect(noteConfidence("hard to tell the sauce")).toBe("low");
    expect(noteConfidence("Greu de văzut cât ulei este")).toBe("low");
    expect(noteConfidence("parțial acoperit de sos")).toBe("low");
    expect(noteConfidence("porție estimată, fără reper de mărime")).toBe("medium");
    expect(noteConfidence("Pare mai greu decât o porție obișnuită")).toBe("medium");
  });

  test("macro_source: all verified is high, some medium, none low; untagged rows are ignored", () => {
    expect(macroSourceConfidence([])).toBe("high");
    expect(macroSourceConfidence(src("usda", "openfoodfacts", "user_stated"))).toBe("high");
    expect(macroSourceConfidence(src("usda", "ai_estimate"))).toBe("medium");
    expect(macroSourceConfidence(src("ai_estimate", "ai_estimate"))).toBe("low");
    expect(macroSourceConfidence(src(null, null))).toBe("high");
    expect(macroSourceConfidence(src("ai_estimate", null))).toBe("low");
  });

  test("the model's own doubt outranks a verified source", () => {
    expect(classifyConfidence("rough estimate", src("usda"))).toBe("uncertain");
    expect(classifyConfidence(null, src("usda"))).toBe("db-verified");
    expect(classifyConfidence("a note", src("usda", "ai_estimate"))).toBe("mixed");
    expect(classifyConfidence(null, src("ai_estimate"))).toBe("ai-estimated");
  });

  test("counts the verified rows", () => {
    expect(verifiedCount(src("usda", "ai_estimate", "user_stated", null))).toBe(2);
  });
});

describe("error copy", () => {
  test("a 503 says capacity only for a real capacity stop, and never promises a charged failure was free", () => {
    expect(scanErrorMessage({ status: 503, aiError: "capacity" })).toBe("quota.atCapacity");
    expect(scanErrorMessage({ status: 503, aiError: "timeout" })).toBe("scan.aiRetryPhoto");
    expect(scanErrorMessage({ status: 503 }, { describeMode: true })).toBe("scan.aiRetryDescribe");
    expect(scanErrorMessage({ status: 503, aiCharged: true })).toBe("scan.aiRetryPhotoCharged");
    expect(scanErrorMessage({ status: 503, aiCharged: true }, { describeMode: true })).toBe("scan.aiRetryDescribeCharged");
  });

  test("422, the daily cap, the flood limiter, 500 and anything else", () => {
    expect(scanErrorMessage({ status: 422 })).toBe("scan.couldNotIdentifyPhoto");
    expect(scanErrorMessage({ status: 422 }, { describeMode: true })).toBe("scan.couldNotIdentifyDescription");
    expect(scanErrorMessage({ status: 429, quotaExceeded: true })).toBe("scan.dailyLimitPhoto");
    expect(scanErrorMessage({ status: 429, message: "Slow down" })).toBe("Slow down");
    expect(scanErrorMessage({ status: 500, message: "raw English" })).toBe("scan.errorGeneric");
    expect(scanErrorMessage({ status: 418, message: "teapot" })).toBe("teapot");
    expect(scanErrorMessage({ status: 418 }, { describeMode: true })).toBe("scan.errorGenericDescribe");
    expect(scanErrorMessage(undefined)).toBe("scan.errorGeneric");
  });

  test("a barcode failure names its cause; one that never reached the backend keeps api.ts's words", () => {
    expect(barcodeErrorMessage({ status: 404 })).toBe("scan.barcodeNotFound");
    expect(barcodeErrorMessage({ status: 503 })).toBe("scan.barcodeServiceUnavailable");
    expect(barcodeErrorMessage({ status: 422 })).toBe("scan.barcodeIncompleteData");
    expect(barcodeErrorMessage({ status: 400 })).toBe("scan.barcodeReadFailed");
    expect(barcodeErrorMessage({ status: 429 })).toBe("scan.barcodeRateLimited");
    expect(barcodeErrorMessage({ message: "No signal" })).toBe("No signal");
    expect(barcodeErrorMessage({})).toBe("scan.barcodeReadFailed");
    expect(barcodeErrorMessage(undefined)).toBe("scan.barcodeReadFailed");
    expect(barcodeErrorMessage({ status: 500, message: "raw" })).toBe("scan.barcodeReadFailed");
  });

  test("an attached product's failure", () => {
    expect(attachErrorMessage({ status: 404 })).toBe("scan.attachNotFound");
    expect(attachErrorMessage({ status: 503 })).toBe("scan.attachServiceUnavailable");
    expect(attachErrorMessage({ status: 422 })).toBe("scan.attachIncompleteData");
    expect(attachErrorMessage({ status: 500, message: "boom" })).toBe("boom");
    expect(attachErrorMessage({ status: 500 })).toBe("scan.errorGeneric");
  });
});

describe("answer cache keys", () => {
  const yogurt = [{ food_name: "Greek yogurt", weight_g: 200, calories: 146 }];

  // Pinned to hashes computed independently (node:crypto) from the format
  // the app has always used: a changed key would orphan every cached answer.
  test("are the same keys as before the move", async () => {
    expect(await describeCacheKey("  Two  eggs and\ttoast ", yogurt, "en")).toBe(
      "describe:fa48bed3c468fac52a85b6a67988b9700478f70da2aba41cac3d9c98a4544432",
    );
    expect(await photoCacheKey(new Blob([new Uint8Array([1, 2, 3])]), "  No oil ", yogurt, "ro")).toBe(
      "photo:039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81:29cb396ae0f4c79c525fdcf528d7d42e66c8c71d2ee4b95201542c20ac45cfb3",
    );
    expect(await describeCacheKey("x", [], "en")).toBe("describe:89cb733cbda6222a3bf66e314f4c6503614945a0fbc147890f684766e69ab41e");
  });

  test("the language, the context and an attached product's weight are part of the question", async () => {
    const base = await describeCacheKey("eggs", yogurt, "en");
    expect(await describeCacheKey("eggs", yogurt, "ro")).not.toBe(base);
    expect(await describeCacheKey("eggs", [{ ...yogurt[0], weight_g: 100, calories: 73 } as (typeof yogurt)[0]], "en")).not.toBe(base);
    const file = new Blob([new Uint8Array([9])]);
    expect(await photoCacheKey(file, "a", [], "en")).not.toBe(await photoCacheKey(file, "b", [], "en"));
    expect(await photoCacheKey(new Blob([new Uint8Array([8])]), "a", [], "en")).not.toBe(await photoCacheKey(file, "a", [], "en"));
  });
});

// ----------------------------------------------------------- voice input
class FakeElement {
  value = "";
  hidden = true;
  classes = new Set<string>();
  classList = {
    toggle: (c: string, on: boolean) => (on ? this.classes.add(c) : this.classes.delete(c)),
  };
}

interface Session {
  lang: string;
  onresult: ((e: unknown) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onend: (() => void) | null;
  started: boolean;
}

describe("voice input", () => {
  let elements: Record<string, FakeElement>;
  let sessions: Session[];
  const target = (over: Partial<VoiceTarget> = {}): VoiceTarget => ({
    fieldId: "field",
    micBtnId: "mic",
    hintId: "hint",
    maxLength: 20,
    onUpdate: vi.fn(),
    onError: vi.fn(),
    ...over,
  });
  const last = () => sessions[sessions.length - 1] as Session;
  const say = (text: string) => last().onresult?.({ results: [[{ transcript: text }]] });

  beforeEach(() => {
    vi.useFakeTimers();
    language = "en";
    elements = { field: new FakeElement(), mic: new FakeElement(), hint: new FakeElement(), field2: new FakeElement(), mic2: new FakeElement(), hint2: new FakeElement() };
    sessions = [];
    class Recognition {
      lang = "";
      continuous = true;
      interimResults = false;
      onresult = null;
      onerror = null;
      onend: (() => void) | null = null;
      started = false;
      constructor() {
        sessions.push(this as unknown as Session);
      }
      start() {
        this.started = true;
      }
      stop() {
        this.onend?.();
      }
    }
    vi.stubGlobal("document", { getElementById: (id: string) => elements[id] ?? null });
    vi.stubGlobal("window", { SpeechRecognition: Recognition });
  });
  afterEach(() => {
    stopVoiceInput();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("is supported only with the API", () => {
    expect(isVoiceInputSupported()).toBe(true);
    vi.stubGlobal("window", {});
    expect(isVoiceInputSupported()).toBe(false);
  });

  test("appends speech to what was typed, capped, in the app's language, and tidies up on end", () => {
    language = "ro";
    const t1 = target();
    (elements.field as FakeElement).value = " eggs ";
    toggleVoiceInput(t1);
    expect(last().lang).toBe("ro-RO");
    expect(elements.mic?.classes.has("listening")).toBe(true);
    expect(elements.hint?.hidden).toBe(false);
    expect(isListeningTo(t1)).toBe(true);
    say(" and toast with butter ");
    expect(elements.field?.value).toBe("eggs and toast with ");
    expect(t1.onUpdate).toHaveBeenCalledTimes(1);
    last().onend?.();
    expect(elements.mic?.classes.has("listening")).toBe(false);
    expect(elements.hint?.hidden).toBe(true);
    expect(isListeningTo(t1)).toBe(false);
  });

  test("a second tap on the same mic stops it; another mic takes over", () => {
    const a = target();
    const b = target({ fieldId: "field2", micBtnId: "mic2", hintId: "hint2" });
    toggleVoiceInput(a);
    toggleVoiceInput(a);
    expect(isListeningTo(a)).toBe(false);
    expect(sessions).toHaveLength(1);
    toggleVoiceInput(a);
    toggleVoiceInput(b);
    expect(isListeningTo(b)).toBe(true);
    expect(elements.mic?.classes.has("listening")).toBe(false);
    expect(elements.mic2?.classes.has("listening")).toBe(true);
  });

  test("silence and our own stop are not errors", () => {
    const t1 = target();
    toggleVoiceInput(t1);
    last().onerror?.({ error: "no-speech" });
    last().onerror?.({ error: "aborted" });
    expect(t1.onError).not.toHaveBeenCalled();
  });

  test("a first network error retries once, silently, keeping the listening state", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t1 = target();
    toggleVoiceInput(t1);
    last().onerror?.({ error: "network" });
    last().onend?.();
    expect(elements.mic?.classes.has("listening")).toBe(true);
    expect(sessions).toHaveLength(1);
    vi.advanceTimersByTime(RETRY_DELAY_MS);
    expect(sessions).toHaveLength(2);
    expect(t1.onError).not.toHaveBeenCalled();
    last().onerror?.({ error: "network" });
    expect(t1.onError).toHaveBeenCalledWith("scan.micErrorNetwork");
    warn.mockRestore();
  });

  test("a refused or missing microphone says which", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t1 = target();
    toggleVoiceInput(t1);
    last().onerror?.({ error: "not-allowed" });
    expect(t1.onError).toHaveBeenLastCalledWith("scan.micErrorNotAllowed");
    last().onerror?.({ error: "audio-capture" });
    expect(t1.onError).toHaveBeenLastCalledWith("scan.micErrorNoMic");
    last().onerror?.({ error: "bad-grammar" });
    expect(t1.onError).toHaveBeenLastCalledWith("scan.micError");
    warn.mockRestore();
  });
});

// --------------------------------------------------------- barcode camera
describe("the barcode camera", () => {
  let frames: (() => void)[];
  let seen: string | null;
  let detectorFormats: string[] | null;
  let tracks: { readyState: string; stop: ReturnType<typeof vi.fn> }[];
  const video = () => ({ srcObject: null as unknown, play: () => Promise.resolve(), closest: () => null }) as unknown as HTMLVideoElement;
  const handlers = () => ({ onDetected: vi.fn(), onError: vi.fn(), onSlow: vi.fn() });
  const flushFrames = async (n: number) => {
    for (let i = 0; i < n; i++) {
      const next = frames.shift();
      next?.();
      await Promise.resolve();
      await Promise.resolve();
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    frames = [];
    seen = null;
    detectorFormats = null;
    tracks = [{ readyState: "live", stop: vi.fn() }];
    class Detector {
      constructor({ formats }: { formats: string[] }) {
        detectorFormats = formats;
      }
      async detect() {
        return seen ? [{ rawValue: seen }] : [];
      }
    }
    vi.stubGlobal("window", { BarcodeDetector: Detector });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => tracks }) } });
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => {
      frames.push(fn);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
  });
  afterEach(() => {
    stopBarcodeScanner();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("reads retail symbologies only", async () => {
    await startBarcodeScanner(video(), handlers());
    expect(detectorFormats).toEqual(BARCODE_FORMATS);
    expect(BARCODE_FORMATS).not.toContain("code_128");
  });

  test(`a code counts only after ${BARCODE_CONFIRM_FRAMES} frames in a row, and only once`, async () => {
    const h = handlers();
    await startBarcodeScanner(video(), h);
    seen = "111";
    await flushFrames(BARCODE_CONFIRM_FRAMES - 1);
    seen = "222"; // a different code starts the count again, at one
    await flushFrames(1);
    vi.advanceTimersByTime(1000);
    expect(h.onDetected).not.toHaveBeenCalled();
    await flushFrames(3);
    vi.advanceTimersByTime(1000);
    expect(h.onDetected).toHaveBeenCalledTimes(1);
    expect(h.onDetected).toHaveBeenCalledWith("222");
    expect(frames).toHaveLength(0); // the loop stopped; the caller restarts it
  });

  test("a browser without the reader, and a refused camera, say which", async () => {
    const h = handlers();
    vi.stubGlobal("window", {});
    await startBarcodeScanner(video(), h);
    expect(h.onError).toHaveBeenLastCalledWith("unsupported");
    vi.stubGlobal("window", { BarcodeDetector: class {} });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => Promise.reject(new Error("denied")) } });
    await startBarcodeScanner(video(), h);
    expect(h.onError).toHaveBeenLastCalledWith("camera");
  });

  test("a slow read is reported once, and stopping releases the camera and the timer", async () => {
    const h = handlers();
    const v = video();
    await startBarcodeScanner(v, h);
    vi.advanceTimersByTime(8000);
    expect(h.onSlow).toHaveBeenCalledTimes(1);
    await startBarcodeScanner(v, h);
    stopBarcodeScanner();
    vi.advanceTimersByTime(10000);
    expect(h.onSlow).toHaveBeenCalledTimes(1);
    expect(tracks[0]?.stop).toHaveBeenCalled();
    expect(v.srcObject).toBeNull();
  });

  test("knows when the OS ended its camera, but not after a stop", async () => {
    await startBarcodeScanner(video(), handlers());
    expect(barcodeStreamEnded()).toBe(false);
    (tracks[0] as { readyState: string }).readyState = "ended";
    expect(barcodeStreamEnded()).toBe(true);
    stopBarcodeScanner();
    expect(barcodeStreamEnded()).toBe(false);
  });
});
