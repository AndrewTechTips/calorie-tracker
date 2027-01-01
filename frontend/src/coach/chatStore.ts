// The AI Coach conversation. Quick questions are answered on the device after a short
// "typing" beat, and so are the typed ones he knows (understand.ts); the others
// go to the free AI tier (POST /coach/chat) with the conversation so far. Ollie's replies are shown by the 3D model's speech bubble
// (PetController, ollie3d.ts, and speechBubble.ts); the user's own line is a small
// echo bubble near the composer.
import { useSyncExternalStore } from "react";
import { api } from "../api/api";
import { getLanguage, translate } from "../i18n/runtime";
import { goThere } from "./goThere";
import { answerKnown, type KnownAnswer } from "./knownAnswers";
import { PetController } from "./ollie3d";
import { resetBubble } from "./speechBubble";
import { inDanger, understand } from "./understand";
import { getWardrobe } from "./wardrobe";

/** Ollie's "typing" beat for an on-device answer: a random 0.5-1.5 s, so
 *  repeated taps do not all land identically timed (a tell that it is not
 *  real). */
export const LOCAL_TYPING_MIN_MS = 500;
export const LOCAL_TYPING_MAX_MS = 1500;

/** What the server takes of a conversation (backend/models.py, CoachChatRequest
 *  and ChatTurn): a longer one would be refused whole. */
const MAX_TURNS = 12;
const MAX_TURN_CHARS = 800;

export interface Turn {
  role: "user" | "coach";
  content: string;
}

export interface ChatState {
  history: Turn[];
  busy: boolean;
  /** Questions left today, once the server has said; null before. */
  remaining: number | null;
  capped: boolean;
  /** The user's last line, keyed so a repeat replays its pop. */
  userLine: { text: string; key: number } | null;
}

const initial: ChatState = { history: [], busy: false, remaining: null, capped: false, userLine: null };
let state = initial;
const listeners = new Set<() => void>();
function set(patch: Partial<ChatState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
export function useChat(): ChatState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}
export function getChat(): ChatState {
  return state;
}

let wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Tests replace the beat. */
export function setWait(fn: typeof wait): void {
  wait = fn;
}
const typingBeat = () => wait(LOCAL_TYPING_MIN_MS + Math.random() * (LOCAL_TYPING_MAX_MS - LOCAL_TYPING_MIN_MS));

/** Bumped by reset and sign-out: anything in flight from before lands
 *  nowhere. */
let epoch = 0;
let lineKey = 0;
let insightSeeded = false;

function ollieSays(text: string, isError = false) {
  PetController.speak(text, { isError });
}
function userSays(text: string) {
  set({ userLine: { text, key: ++lineKey } });
}

/** A quick question: echoed, then answered on the device. */
export async function askQuick(label: string, answer: () => string): Promise<void> {
  if (state.busy) return;
  const at = epoch;
  userSays(label);
  set({ busy: true });
  PetController.showTyping();
  await typingBeat();
  if (at !== epoch) return;
  PetController.hideTyping();
  ollieSays(answer());
  set({ busy: false });
}

/** Today's opening line, once per conversation, through the same typing
 *  beat as a quick answer so it does not read as a special case. */
export async function seedInsight(insight: () => string): Promise<void> {
  if (insightSeeded) return;
  insightSeeded = true;
  const at = epoch;
  set({ busy: true });
  PetController.showTyping();
  await typingBeat();
  if (at !== epoch) return;
  PetController.hideTyping();
  // They went to his wardrobe meanwhile: there he talks of clothes. Once he is
  // dressed he is asked for this again (coachSheet.ts).
  if (getWardrobe().open) insightSeeded = false;
  else ollieSays(insight());
  set({ busy: false });
}

/** One he answers by himself. It joins the conversation, so that "and how do I
 *  do that?" after it means something to the AI. */
async function answerHere(message: string, { text, go }: KnownAnswer): Promise<void> {
  const at = epoch;
  userSays(message);
  set({ busy: true });
  PetController.showTyping();
  await typingBeat();
  if (at !== epoch) return;
  PetController.hideTyping();
  set({ history: [...state.history, { role: "user", content: message }, { role: "coach", content: text }], busy: false });
  PetController.speak(text, { go: go ? { label: go.label, act: () => goThere(go.place) } : null });
}

/** A typed question. Returns whether it was taken (the field clears then). Past
 *  the day's last message it is the server that says so: it knows when a new
 *  day starts. */
export async function submit(text: string, errorText: string): Promise<boolean> {
  const message = text.trim();
  if (!message || state.busy) return false;
  const danger = inDanger(message);
  const known = danger ? null : understand(message, getLanguage());
  const answer = known && answerKnown(known);
  if (answer) {
    await answerHere(message, answer);
    return true;
  }
  const at = epoch;
  // Everything before this turn.
  const history = state.history.slice(-MAX_TURNS).map((turn) => ({ ...turn, content: turn.content.slice(0, MAX_TURN_CHARS) }));
  set({ history: [...state.history, { role: "user", content: message }], busy: true });
  userSays(message);
  PetController.showTyping();
  try {
    const res = (await api.sendCoachChat(message, history)) as { reply: string; messages_remaining_today: number };
    if (at !== epoch) return true;
    PetController.hideTyping();
    set({
      history: [...state.history, { role: "coach", content: res.reply }],
      remaining: res.messages_remaining_today,
      capped: res.messages_remaining_today <= 0,
    });
    ollieSays(res.reply);
  } catch (err) {
    if (at !== epoch) return true;
    PetController.hideTyping();
    const e = err as { message?: string; status?: number; quotaExceeded?: boolean };
    // The AI did not answer: he says so himself. No connection, or the day's
    // last message, has words of its own; somebody in danger gets help first.
    if (danger) PetController.speak(translate("coach.help"), { stays: true });
    else ollieSays((e?.status ?? 0) >= 500 ? errorText : e?.message || errorText, true);
    if (e?.status === 429 && e?.quotaExceeded) set({ capped: true });
  } finally {
    if (at === epoch) set({ busy: false });
  }
  return true;
}

/** A fresh conversation, opened by a fresh insight. The day's cap stays. */
export function resetConversation(insight: () => string): void {
  epoch++;
  PetController.reset();
  set({ history: [], busy: false, userLine: null });
  insightSeeded = false;
  void seedInsight(insight);
}

/** Sign-out: nothing of this conversation reaches the next account (its
 *  history would otherwise be sent with their first question). */
export function resetChat(): void {
  epoch++;
  insightSeeded = false;
  PetController.reset();
  // reset() only hides the bubble; its last line was this account's.
  resetBubble({ forget: true });
  set(initial);
}
