// Stand-ins for the device APIs the scan sheet uses, installed before the app
// loads: the camera (getUserMedia answers a real MediaStream drawn from a
// canvas, so a <video> gets real dimensions), the native BarcodeDetector (it
// reads whatever code the test puts in front of it) and the Web Speech API
// (the test speaks into it). Each can be left out to stand for a browser
// without it.
import type { Page } from "@playwright/test";

export interface DeviceOptions {
  camera?: boolean;
  barcode?: boolean;
  speech?: boolean;
}

declare global {
  interface Window {
    __barcode: string | null;
    /** Every camera stream handed out, oldest first. */
    __streams: MediaStream[];
    /** While set, getUserMedia waits for it: the permission prompt is up. */
    __cameraGate: Promise<void> | null;
    __openCameraGate: () => void;
    __speech: { started: number; lang: string | null; say(text: string, final?: boolean): void; fail(error: string): void };
  }
}

export async function installDevices(page: Page, { camera = true, barcode = true, speech = true }: DeviceOptions = {}) {
  await page.addInitScript(
    ({ camera, barcode, speech }) => {
      window.__barcode = null;
      window.__streams = [];
      window.__cameraGate = null;
      if (camera) {
        const getUserMedia = async () => {
          await window.__cameraGate;
          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 480;
          const ctx = canvas.getContext("2d");
          const paint = () => {
            if (!ctx) return;
            ctx.fillStyle = "#c84";
            ctx.fillRect(0, 0, 640, 480);
          };
          paint();
          const stream = canvas.captureStream(10);
          const timer = setInterval(paint, 100);
          for (const track of stream.getTracks()) track.addEventListener("ended", () => clearInterval(timer));
          window.__streams.push(stream);
          return stream;
        };
        Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
      } else {
        Object.defineProperty(navigator, "mediaDevices", {
          value: { getUserMedia: () => Promise.reject(new DOMException("denied", "NotAllowedError")) },
          configurable: true,
        });
      }
      if (barcode) {
        class FakeBarcodeDetector {
          async detect() {
            return window.__barcode ? [{ rawValue: window.__barcode }] : [];
          }
        }
        Object.defineProperty(window, "BarcodeDetector", { value: FakeBarcodeDetector, configurable: true });
      } else {
        // biome-ignore lint/performance/noDelete: removing it is the point (a browser without it)
        delete (window as unknown as Record<string, unknown>).BarcodeDetector;
      }
      let live: { onresult?: (e: unknown) => void; onend?: () => void; onerror?: (e: unknown) => void } | null = null;
      window.__speech = {
        started: 0,
        lang: null,
        say(text, final = true) {
          live?.onresult?.({ results: [[{ transcript: text }]] });
          if (final) {
            const ended = live;
            live = null;
            ended?.onend?.();
          }
        },
        fail(error) {
          live?.onerror?.({ error });
          const ended = live;
          live = null;
          ended?.onend?.();
        },
      };
      if (speech) {
        class FakeRecognition {
          lang = "";
          continuous = false;
          interimResults = false;
          onresult?: (e: unknown) => void;
          onend?: () => void;
          onerror?: (e: unknown) => void;
          start() {
            window.__speech.started++;
            window.__speech.lang = this.lang;
            live = this;
          }
          stop() {
            if (live === this) live = null;
            this.onend?.();
          }
        }
        Object.defineProperty(window, "SpeechRecognition", { value: FakeRecognition, configurable: true });
      } else {
        // biome-ignore lint/performance/noDelete: see above
        delete (window as unknown as Record<string, unknown>).SpeechRecognition;
        // biome-ignore lint/performance/noDelete: see above
        delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
      }
    },
    { camera, barcode, speech },
  );
}

/** A real PNG of the given size, made in the page (so createImageBitmap can
 *  decode it), as a file the scan sheet's input accepts. */
export async function photo(page: Page, width = 2000, height = 1500) {
  const base64 = await page.evaluate(
    ({ w, h }) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#3a7";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#fff";
        ctx.fillRect(w / 4, h / 4, w / 2, h / 2);
      }
      return canvas.toDataURL("image/png").split(",")[1] ?? "";
    },
    { w: width, h: height },
  );
  return { name: "plate.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}
