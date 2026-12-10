// The barcode camera (UPGRADE_PLAN.md 3.7d1; was in js/scan.js): the
// browser-native BarcodeDetector only, so no CDN script and no CSP change.
// A browser without it is told so, never left at a silent dead end. One
// session at a time: the standalone Barcode tab and the "attach a product"
// overlay never show together, so they share this one.
//
// What the user reads (the hint, the error) is the caller's: this reports
// what happened through the handlers.

// Retail food packaging only. code_128 is a shipping-label symbology, never
// on a food product, and reading one meant a confusing "not found" for a code
// the user never meant to scan; fewer symbologies also means fewer wrong
// locks in a cluttered frame.
export const BARCODE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"];

// The same code in this many consecutive frames before it counts. Accepting
// the first frame fired on a blurry glimpse while the phone was still being
// aimed ("so fast I can't tell what it scanned").
export const BARCODE_CONFIRM_FRAMES = 3;

// After this long without a confirmed code, the caller's hint can turn
// actionable (lighting, steadiness, the manual escape hatch). The camera
// keeps running.
export const BARCODE_READ_TIMEOUT_MS = 8000;

// The green "got it" flash, then the handoff.
const SUCCESS_FLASH_MS = 400;
const HANDOFF_DELAY_MS = 220;

export interface BarcodeHandlers {
  onDetected(code: string): void;
  onError(kind: "unsupported" | "camera"): void;
  onSlow(): void;
}

interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type DetectorCtor = new (options: { formats: string[] }) => Detector;

let stream: MediaStream | null = null;
let video: HTMLVideoElement | null = null;
let loopHandle: number | null = null;
let slowTimer: ReturnType<typeof setTimeout> | null = null;
// Which session is live. Stopping or starting moves it on, and everything a
// session still has in the air (a permission prompt, a frame being read, the
// "got it" flash) checks it is still its own turn: a sheet closed while the
// prompt was up must not end with the camera on behind it.
let session = 0;

export function stopBarcodeScanner(): void {
  session++;
  if (loopHandle) cancelAnimationFrame(loopHandle);
  loopHandle = null;
  if (slowTimer) clearTimeout(slowTimer);
  slowTimer = null;
  if (stream) for (const track of stream.getTracks()) track.stop();
  stream = null;
  if (video) video.srcObject = null;
}

/** Whether a session was running and the OS stopped its camera (a phone does
 *  that to a backgrounded page): the caller restarts it on return. */
export function barcodeStreamEnded(): boolean {
  return !!stream?.getTracks().some((track) => track.readyState === "ended");
}

function flash(target: HTMLVideoElement) {
  const frame = target.closest(".barcode-viewport")?.querySelector(".barcode-frame");
  if (!frame) return;
  frame.classList.add("barcode-frame-success");
  setTimeout(() => frame.classList.remove("barcode-frame-success"), SUCCESS_FLASH_MS);
}

export async function startBarcodeScanner(target: HTMLVideoElement, handlers: BarcodeHandlers): Promise<void> {
  stopBarcodeScanner();
  const mine = session;
  const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (!Ctor) {
    handlers.onError("unsupported");
    return;
  }
  let detector: Detector;
  try {
    detector = new Ctor({ formats: BARCODE_FORMATS });
  } catch {
    handlers.onError("unsupported");
    return;
  }
  let granted: MediaStream;
  try {
    // A dense EAN-13 needs real pixels across its narrowest bars, and a phone
    // that locked focus when the stream opened is a common "won't lock on".
    // `advanced` entries are optional by spec: a device without focusMode
    // ignores it rather than failing the request.
    granted = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 }, advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] },
    });
  } catch {
    if (mine === session) handlers.onError("camera");
    return;
  }
  if (mine !== session) {
    for (const track of granted.getTracks()) track.stop();
    return;
  }
  stream = granted;
  slowTimer = setTimeout(handlers.onSlow, BARCODE_READ_TIMEOUT_MS);

  video = target;
  target.srcObject = stream;
  await target.play().catch(() => {});

  let candidate: string | null = null;
  let streak = 0;
  const loop = async () => {
    if (mine !== session) return;
    try {
      const code = (await detector.detect(target))[0]?.rawValue;
      if (code && code === candidate) {
        streak++;
      } else {
        candidate = code || null;
        streak = code ? 1 : 0;
      }
      if (candidate && streak >= BARCODE_CONFIRM_FRAMES) {
        const confirmed = candidate;
        if (mine !== session) return;
        flash(target);
        // Long enough for the flash to be seen before the caller swaps stages.
        setTimeout(() => {
          if (mine === session) handlers.onDetected(confirmed);
        }, HANDOFF_DELAY_MS);
        return; // the caller decides whether to start again
      }
    } catch {
      // A frame not ready yet is common and transient.
    }
    loopHandle = requestAnimationFrame(loop);
  };
  loop();
}
