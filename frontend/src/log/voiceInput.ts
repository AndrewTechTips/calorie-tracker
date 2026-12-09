// Voice input (UPGRADE_PLAN.md 3.7d1; was inside js/scan.js). The
// browser-native Web Speech API only, the same "native API over a CDN or a
// backend round trip" choice as the barcode reader: the browser does the
// recognition at the OS level, so no fetch this app's connect-src would have
// to allow.
//
// One engine, several mount points (the scan sheet's description and photo
// context fields, the AI Coach composer). Each passes a target naming its
// field, mic button and hint by id, and the engine writes the field's value
// directly: the Coach composer is uncontrolled for exactly that reason. Only
// one session is ever live, whichever field started it, so starting a new
// one stops the last instead of two fighting over the mic.
import { getLanguage, t } from "../../js/i18n.js";

export interface VoiceTarget {
  fieldId: string;
  micBtnId: string;
  hintId: string;
  maxLength: number;
  /** After every change the engine makes to the field. */
  onUpdate(): void;
  /** A real failure, already worded for the user. */
  onError(message: string): void;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

const byId = (id: string) => document.getElementById(id);

let recognition: Recognition | null = null;
let isListening = false;
let activeTarget: VoiceTarget | null = null;
let baseText = "";
// Chrome's speech service often reports a spurious "network" error on the
// very first start() after a fresh mic permission grant, and a second try a
// moment later succeeds. One silent retry absorbs that. Two flags: whether
// this session has spent its retry (so a second failure is shown, not
// looped), and whether a retry is scheduled right now (so the failed
// attempt's own onend does not tear the listening UI down).
let retryUsed = false;
let retryPending = false;

/** How long the retry waits before starting again. */
export const RETRY_DELAY_MS = 400;

function getCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isVoiceInputSupported(): boolean {
  return !!getCtor();
}

function showListening(target: VoiceTarget, on: boolean) {
  byId(target.micBtnId)?.classList.toggle("listening", on);
  const hint = byId(target.hintId);
  if (hint) hint.hidden = !on;
}

/** Stops whichever session is live, if any. */
export function stopVoiceInput(): void {
  retryUsed = false;
  retryPending = false;
  if (isListening && recognition) recognition.stop(); // its onend does the rest
  isListening = false;
  if (activeTarget) showListening(activeTarget, false);
  activeTarget = null;
}

/** Whether `target` is the one listening right now. */
export function isListeningTo(target: VoiceTarget): boolean {
  return isListening && activeTarget === target;
}

// Tap to start; it stops by itself on a pause (continuous = false) or on a
// second tap. Interim results fill the field as the user talks, appended to
// what was already typed, never replacing it.
export function toggleVoiceInput(target: VoiceTarget): void {
  const Ctor = getCtor();
  if (!Ctor) return;
  if (isListening) {
    const same = activeTarget === target;
    stopVoiceInput();
    if (same) return;
  }
  activeTarget = target;
  baseText = ((byId(target.fieldId) as HTMLInputElement | null)?.value ?? "").trim();
  retryUsed = false;
  start(Ctor);
}

function errorMessage(code: string): string {
  // "not-allowed" can follow a tap on Allow that was still resolving when
  // start() fired; a second tap recovers, and the copy says so.
  const messages: Record<string, string> = {
    "not-allowed": t("scan.micErrorNotAllowed"),
    "service-not-allowed": t("scan.micErrorNotAllowed"),
    "audio-capture": t("scan.micErrorNoMic"),
    network: t("scan.micErrorNetwork"),
  };
  return messages[code] || t("scan.micError");
}

function start(Ctor: RecognitionCtor) {
  const target = activeTarget;
  if (!target) return;
  const session = new Ctor();
  recognition = session;
  session.lang = getLanguage() === "ro" ? "ro-RO" : "en-US";
  session.continuous = false;
  session.interimResults = true;

  session.onresult = (e) => {
    let transcript = "";
    for (let i = 0; i < e.results.length; i++) transcript += e.results[i]?.[0]?.transcript ?? "";
    const combined = [baseText, transcript.trim()].filter(Boolean).join(" ");
    const field = byId(target.fieldId) as HTMLInputElement | null;
    if (field) field.value = combined.slice(0, target.maxLength);
    target.onUpdate();
  };
  session.onerror = (e) => {
    // Silence and our own stop() are routine, not failures.
    if (e.error === "no-speech" || e.error === "aborted") return;
    if (e.error === "network" && !retryUsed) {
      retryUsed = true;
      retryPending = true;
      setTimeout(() => {
        retryPending = false;
        if (isListening) start(Ctor);
      }, RETRY_DELAY_MS);
      return;
    }
    // The exact code, for diagnosing a user's device remotely.
    console.warn("[scan] SpeechRecognition error:", e.error);
    target.onError(errorMessage(e.error));
  };
  session.onend = () => {
    // The failed first attempt tearing down while a retry is on its way.
    if (retryPending) return;
    isListening = false;
    showListening(target, false);
    activeTarget = null;
  };

  try {
    session.start();
    isListening = true;
    showListening(target, true);
  } catch {
    // start() throws while already starting; onend/onerror handle real failures.
  }
}
