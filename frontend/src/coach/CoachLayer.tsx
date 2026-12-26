// The AI Coach sheet's 2D layer (was the DOM half
// of js/coachChat.js and js/petHud.js): Ollie's HUD (hearts, mood, meters,
// reaction bursts), the conversation dock (quick questions, the composer),
// the user's echo bubble, and the "How Ollie works" panel.
//
// The sheet shell stays static in index.html, so this is one island
// portalled into the hosts in that shell; the 3D scene and Ollie's speech
// bubble are OllieStage.tsx, portalled the same way.
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { isBackdropTap } from "../components/backdrop";
import { translate } from "../i18n/runtime";
import { PetController, setVoice } from "./ollie3d";
import { isVoiceInputSupported, stopVoiceInput, toggleVoiceInput } from "../log/voiceInput";
import { useChunkT, useT } from "../i18n";
import { askQuick, submit, useChat } from "./chatStore";
import { QUESTIONS } from "./coachInsight";
import { OllieStage } from "./OllieStage";
import { useWardrobe } from "./Clothes";
import { play, setSounds, useSounds } from "./sounds";
import { type BurstKind, endBurst, getPet, MOOD_KEYS, subscribePet } from "./petModel";
import { setWardrobeOpen } from "./wardrobe";
import { WardrobePanel } from "./WardrobePanel";

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const usePet = () => useSyncExternalStore(subscribePet, getPet);

/** The composer grows with its text up to its CSS max-height, then scrolls.
 *  Measured from the DOM: the voice engine writes the field's value too. */
export function resizeComposer(): void {
  const input = document.getElementById("ai-coach-chat-input") as HTMLTextAreaElement | null;
  if (!input) return;
  input.style.height = "auto";
  input.style.height = `${input.scrollHeight}px`;
}

// The voice engine, a third mount point: same singleton session, this
// field. It reads and writes these elements by id.
const VOICE_TARGET = {
  fieldId: "ai-coach-chat-input",
  micBtnId: "ai-coach-chat-mic-btn",
  hintId: "ai-coach-chat-mic-hint",
  maxLength: 500,
  onUpdate: () => resizeComposer(),
  onError: (message: string) => PetController.speak(message, { isError: true }),
};

// ---------------------------------------------------------------- HUD

const HEART_PATH =
  "M12 20s-7.2-4.4-9.8-9C.6 7.4 2.6 4 6.1 4c2 0 3.6 1.1 4.4 2.6C11.3 5.1 12.9 4 14.9 4c3.5 0 5.5 3.4 3.9 7-2.6 4.6-9.8 9-9.8 9z";

const BURSTS: Record<BurstKind, { className: string; glyph: string }> = {
  feed: { className: "", glyph: "🍽" },
  hydrate: { className: " is-hydrate", glyph: "💧" },
  workout: { className: " is-workout", glyph: "🏋" },
  gift: { className: "", glyph: "🎁" },
};
/** Longer than .ollie-pet-burst-particle's 2.2 s animation, so animationend
 *  normally wins; this only catches the case where it never fires. */
const BURST_CLEANUP_FALLBACK_MS = 2600;

function Burst({ id, kind, undo }: { id: number; kind: BurstKind; undo: boolean }) {
  useEffect(() => {
    const timer = setTimeout(() => endBurst(id), BURST_CLEANUP_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [id]);
  const variant = BURSTS[kind] || BURSTS.feed;
  return (
    <span className={`ollie-pet-burst-particle${variant.className}${undo ? " is-undo" : ""}`} onAnimationEnd={() => endBurst(id)}>
      {/* A removal falls instead of rising, and is signed to match. */}
      {`${undo ? "−" : "+"}${variant.glyph}`}
    </span>
  );
}

function PetHudView() {
  const t = useT();
  const pet = usePet();
  return (
    // A status readout over the 3D scene: pointer-events none (CSS), so it
    // never takes the model's drag or poke.
    <div className="ollie-pet-hud" id="ollie-pet-hud" aria-hidden="true">
      <div className="ollie-pet-hearts" id="ollie-pet-hearts">
        {Array.from({ length: pet.maxHearts }, (_, i) => {
          const justLost = pet.lost.indices.includes(i);
          return (
            <span
              // A heart just lost remounts, which replays its one-shot.
              key={justLost ? `${i}-lost-${pet.lost.key}` : `${i}`}
              className={`ollie-pet-heart${i < pet.hearts ? " is-full" : ""}${justLost ? " heart-lost" : ""}`}
              data-heart-index={i}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d={HEART_PATH} fill="currentColor" />
              </svg>
            </span>
          );
        })}
      </div>
      <span className="ollie-pet-mood" id="ollie-pet-mood">
        {/* Through the hook's t, so a language switch re-renders it. */}
        {(t as unknown as typeof translate)(MOOD_KEYS[pet.mood] || MOOD_KEYS.happy)}
      </span>
      <div className="ollie-pet-meters">
        <div className="ollie-pet-meter ollie-pet-meter-hunger">
          <svg className="ollie-pet-meter-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M6 3v6M9 3v6M12 3v6M6 9c0 2.5 1.5 4 3 4s3-1.5 3-4M9 13v8M17 3c-1.8 1.6-2 4-2 6.5S16.2 15 18 15v6"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <div className="ollie-pet-meter-track">
            {/* A meter with no target behind it draws empty. */}
            <div className="ollie-pet-meter-fill ollie-pet-meter-fill-hunger" id="ollie-pet-hunger-fill" style={{ width: `${pet.caloriesPct ?? 0}%` }} />
          </div>
        </div>
        <div className="ollie-pet-meter ollie-pet-meter-hydration">
          <svg className="ollie-pet-meter-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 3s6 6.8 6 11.2A6 6 0 016 14.2C6 9.8 12 3 12 3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
          <div className="ollie-pet-meter-track">
            <div className="ollie-pet-meter-fill ollie-pet-meter-fill-hydration" id="ollie-pet-hydration-fill" style={{ width: `${pet.waterPct ?? 0}%` }} />
          </div>
        </div>
      </div>
      <div className="ollie-pet-burst-layer" id="ollie-pet-burst-layer" aria-hidden="true">
        {pet.bursts.map((b) => (
          <Burst key={b.id} id={b.id} kind={b.kind} undo={b.undo} />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- dock

const capitalised = (key: string) => `${key[0]?.toUpperCase()}${key.slice(1)}`;

function Dock({ hidden, onRecap }: { hidden: boolean; onRecap: () => void }) {
  const t = useT();
  const chat = useChat();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const [micSupported] = useState(() => isVoiceInputSupported());

  // A language switch changes the placeholder's length (Romanian wraps to
  // more lines); re-measure, but only while the sheet is open (scrollHeight
  // reads 0 under [hidden]).
  // biome-ignore lint/correctness/useExhaustiveDependencies: t changes with the language, which is the reason to re-measure
  useEffect(() => {
    if (document.getElementById("ai-coach-sheet")?.hidden === false) resizeComposer();
  }, [t]);

  const send = () => {
    const input = inputRef.current;
    if (!input) return;
    const text = input.value;
    if (!text.trim() || chat.busy || chat.capped) return;
    // Remove, reflow, re-add: a class still present would not replay.
    const btn = sendRef.current;
    if (btn) {
      btn.classList.remove("sent");
      void btn.offsetWidth;
      btn.classList.add("sent");
    }
    input.value = "";
    resizeComposer();
    void submit(text, t("aiCoach.chatError"));
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };
  // Enter sends, Shift+Enter is a newline. isComposing: an IME confirming a
  // character on Enter must not send mid-word.
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send();
  };

  const status = chat.capped
    ? t("aiCoach.chatCappedToday")
    : chat.history.length > 0 && chat.remaining !== null
      ? t("aiCoach.chatRemainingToday", { count: chat.remaining })
      : t("aiCoach.chatHint");
  const locked = chat.busy || chat.capped;
  const reduced = prefersReducedMotion();

  return (
    <>
      {/* The user's own last line: a self-dismissing echo, never a transcript.
          Keyed per line so a repeat replays its pop; under reduced motion it
          just stays until the next line replaces it. */}
      <div
        key={chat.userLine?.key ?? 0}
        className={`ollie-user-bubble${chat.userLine && !reduced ? " show" : ""}`}
        id="ollie-user-bubble"
        hidden={!chat.userLine || hidden}
      >
        {chat.userLine?.text}
      </div>

      <div className="ollie-bottom-dock" hidden={hidden}>
        {/* biome-ignore lint/a11y/useSemanticElements: a row of chips, not a form fieldset */}
        <div className="ai-coach-suggestions" id="ai-coach-suggestions" role="group" aria-label={t("aiCoach.chatSuggestionsAriaLabel")}>
          {QUESTIONS.map((q) => {
            const label = translate(`aiCoach.q${capitalised(q.key)}`);
            return (
              <button key={q.key} type="button" className="ai-coach-suggestion-chip" disabled={chat.busy} onClick={() => void askQuick(label, () => q.answer())}>
                {label}
              </button>
            );
          })}
          <button type="button" className="ai-coach-suggestion-chip ai-coach-suggestion-chip-recap" disabled={chat.busy} onClick={onRecap}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 2.5l2.4 5.9 6.1.9-4.5 4.2 1.2 6-5.2-3-5.2 3 1.2-6-4.5-4.2 6.1-.9L12 2.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
            <span>{t("aiCoach.recapLabel")}</span>
          </button>
        </div>

        {/* Shown and hidden by the voice engine while it listens. */}
        <p className="ai-coach-chat-status ai-coach-chat-mic-hint" id="ai-coach-chat-mic-hint" hidden>
          {t("scan.micListening")}
        </p>
        <p className="ai-coach-chat-status" id="ai-coach-chat-remaining">
          {status}
        </p>

        <form id="ai-coach-chat-form" className="ai-coach-chat-form ollie-floating-input" onSubmit={onSubmit}>
          {/* Uncontrolled: the voice engine writes its value directly. */}
          <textarea
            ref={inputRef}
            id="ai-coach-chat-input"
            maxLength={500}
            rows={1}
            placeholder={t("aiCoach.chatPlaceholder")}
            aria-label={t("aiCoach.chatPlaceholder")}
            disabled={locked}
            onInput={resizeComposer}
            onKeyDown={onKeyDown}
          />
          <button
            type="button"
            id="ai-coach-chat-mic-btn"
            className="mic-btn"
            aria-label={t("scan.micAriaLabel")}
            hidden={!micSupported}
            onClick={() => toggleVoiceInput(VOICE_TARGET)}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 15a3 3 0 003-3V6a3 3 0 10-6 0v6a3 3 0 003 3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="M6 11a6 6 0 0012 0M12 19v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          <button ref={sendRef} type="submit" className="icon-btn ai-coach-chat-send" id="ai-coach-chat-send-btn" aria-label={t("aiCoach.chatSendAriaLabel")} disabled={locked}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 12h15M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </form>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- help

/** The panel fades out before it is hidden; under reduced motion at once. */
const HELP_FADE_MS = 260;

setVoice(play);

function SoundSwitch() {
  const t = useChunkT("progress");
  const on = useSounds();
  if (!t) return null;
  return (
    <button type="button" role="switch" aria-checked={on} className="ollie-help-row ollie-sounds" id="ollie-sounds" onClick={() => setSounds(!on)}>
      <span className="ollie-help-row-icon" aria-hidden="true">
        {on ? "🔊" : "🔇"}
      </span>
      <span>
        <strong>{t("sounds.title")}</strong>
        <span>{t("sounds.body")}</span>
      </span>
      <i aria-hidden="true" />
    </button>
  );
}

function HelpOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const pet = usePet();
  // Present (not [hidden]) while open or fading out.
  const [present, setPresent] = useState(open);
  const [shown, setShown] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      returnFocus.current ??= document.activeElement as HTMLElement | null;
      setPresent(true);
      return;
    }
    setShown(false);
    returnFocus.current?.focus?.();
    returnFocus.current = null;
    if (prefersReducedMotion()) {
      setPresent(false);
      return;
    }
    const timer = setTimeout(() => setPresent(false), HELP_FADE_MS);
    return () => clearTimeout(timer);
  }, [open]);

  // Once the panel is in the layout (no longer [hidden]): a frame at opacity
  // 0 first, so the fade-in plays on every open, then focus into it.
  useEffect(() => {
    if (!open || !present) return;
    const frame = requestAnimationFrame(() => {
      setShown(true);
      closeRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, present]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The panel, not the sheet under it.
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the scrim is a pointer target only; Escape is the keyboard path
    // biome-ignore lint/a11y/noStaticElementInteractions: same scrim; the dialog is the panel inside it
    <div
      className={`ollie-help-overlay${shown ? " show" : ""}`}
      id="ollie-help-overlay"
      hidden={!present}
      onClick={(e) => {
        // The scrim, not a tap inside the panel.
        if (isBackdropTap(e)) onClose();
      }}
    >
      <div className="ollie-help-modal" role="dialog" aria-modal="true" aria-labelledby="ollie-help-title">
        <button ref={closeRef} type="button" className="ollie-help-close" id="ollie-help-close" aria-label={t("aiCoach.closeAriaLabel")} onClick={onClose}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
        <h2 id="ollie-help-title">{t("aiCoach.helpTitle")}</h2>
        <p className="ollie-help-intro">{t("aiCoach.helpIntro")}</p>
        <div className="ollie-help-rows">
          <div className="ollie-help-row">
            <span className="ollie-help-row-icon" aria-hidden="true">
              🍽️
            </span>
            <div>
              <h3>{t("aiCoach.helpFeedTitle")}</h3>
              <p>{t("aiCoach.helpFeedBody")}</p>
            </div>
          </div>
          <div className="ollie-help-row">
            <span className="ollie-help-row-icon" aria-hidden="true">
              💧
            </span>
            <div>
              <h3>{t("aiCoach.helpHydrateTitle")}</h3>
              <p>{t("aiCoach.helpHydrateBody")}</p>
            </div>
          </div>
          <div className="ollie-help-row">
            <span className="ollie-help-row-icon" aria-hidden="true">
              ❤️
            </span>
            <div>
              <h3>{t("aiCoach.helpHeartsTitle")}</h3>
              <p id="ollie-help-hearts-body">{t("aiCoach.helpHeartsBody", { max: pet.maxHearts })}</p>
            </div>
          </div>
          <div className="ollie-help-row">
            <span className="ollie-help-row-icon" aria-hidden="true">
              👑
            </span>
            <div>
              <h3>{t("aiCoach.helpWardrobeTitle")}</h3>
              <p>{t("aiCoach.helpWardrobeBody")}</p>
            </div>
          </div>
        </div>
        <SoundSwitch />
        <button type="button" className="ollie-help-got-it" id="ollie-help-got-it" onClick={onClose}>
          {t("aiCoach.helpGotIt")}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- top bar

function TopActions({ onHelp, onReset, onDressed }: { onHelp: () => void; onReset: () => void; onDressed: () => void }) {
  const t = useT();
  const { open, fresh } = useWardrobe();
  return (
    <>
      <button
        type="button"
        className={`icon-btn ollie-hud-btn${open ? " is-on" : ""}${fresh.length ? " has-news" : ""}`}
        id="ollie-wardrobe-btn"
        aria-label={t("aiCoach.wardrobeAriaLabel")}
        aria-expanded={open}
        onClick={() => {
          if (open) return onDressed();
          stopVoiceInput();
          PetController.dismissBubble(); // his hello, which was about the day
          setWardrobeOpen(true);
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M9.6 7.2A2.4 2.4 0 1 1 12 9.6v1.9M12 11.5l8.4 5.4c1.2.8.7 2.6-.8 2.6H4.4c-1.5 0-2-1.8-.8-2.6z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <button type="button" className="icon-btn ollie-hud-btn" id="ollie-help-btn" aria-label={t("aiCoach.helpAriaLabel")} onClick={onHelp}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
          <path d="M9.4 9.3a2.6 2.6 0 015.1.8c0 1.7-2.5 2.1-2.5 3.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="12" cy="16.9" r="1.05" fill="currentColor" />
        </svg>
      </button>
      <button type="button" className="icon-btn ollie-hud-btn" id="ai-coach-chat-reset-btn" aria-label={t("aiCoach.chatResetAriaLabel")} onClick={onReset}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 12a8 8 0 1 1 2.3 5.6M4 12V7M4 12h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </>
  );
}

// ---------------------------------------------------------------- island

/** The island mounts on the HUD's host and portals into the other three. */
export interface CoachHosts {
  stage: Element;
  actions: Element;
  dock: Element;
  help: Element;
}

let helpOpen = false;
const helpListeners = new Set<() => void>();
export function setHelpOpen(open: boolean): void {
  if (open === helpOpen) return;
  helpOpen = open;
  for (const fn of helpListeners) fn();
}
const subscribeHelp = (fn: () => void) => {
  helpListeners.add(fn);
  return () => {
    helpListeners.delete(fn);
  };
};

export function CoachLayerIsland({
  hosts,
  onReset,
  onRecap,
  onDressed,
}: {
  hosts: CoachHosts;
  onReset: () => void;
  onRecap: () => void;
  /** The wardrobe is closed, back to the questions. */
  onDressed: () => void;
}) {
  const dressing = useWardrobe().open;
  const open = useSyncExternalStore(subscribeHelp, () => helpOpen);
  const close = useRef(() => setHelpOpen(false)).current;
  return (
    <>
      {createPortal(<OllieStage />, hosts.stage)}
      {createPortal(<TopActions onHelp={() => setHelpOpen(true)} onReset={onReset} onDressed={onDressed} />, hosts.actions)}
      <PetHudView />
      {createPortal(
        <>
          <Dock hidden={dressing} onRecap={onRecap} />
          <WardrobePanel onClose={onDressed} />
        </>,
        hosts.dock,
      )}
      {createPortal(<HelpOverlay open={open} onClose={close} />, hosts.help)}
    </>
  );
}
