// The workout reward layer (UPGRADE_PLAN.md Phase 3.2e; was
// js/workouts/celebrations.js and oneRepMaxPanel.js::celebratePr).
//
// A celebration is only worth having if it can be lost, so every one has a
// guard: there must already have been something to beat.
//
//   PR       a new estimated 1RM, only when the exercise already had one.
//   volume   needs MIN_SESSIONS_FOR_VOLUME_RECORD earlier finished sessions
//            and a non-zero volume (an all-bodyweight session is 0 kg and
//            can never "beat" anything).
//   routine  a routine was planned and every one of its exercises has a set.
//   coverage the week was INCOMPLETE before this session and complete after,
//            so it fires once, on the session that closed the gap.
//   session  at least one set. Finishing an empty session is not a feat.
//
// One headline per finish: all are judged, the highest-ranked gets the
// confetti and the toast, and Ollie speaks for that one. Three bursts for one
// tap would read as a bug.
import { fireConfetti } from "../lib/confetti";
import { t } from "../../js/i18n.js";
import { PetHud } from "../coach/petModel";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import { type CountedSet, computeMuscleHeatmap, MUSCLE_HEATMAP_CATEGORIES } from "./muscleStats";
import { sessionVolume } from "./sessionModel";

/** Three is the smallest count for which "your best ever" is a claim rather
 *  than an artefact of having barely started. */
export const MIN_SESSIONS_FOR_VOLUME_RECORD = 3;

/** Highest first, by how hard each is to reach. */
const RANK = ["volume", "coverage", "routine", "session"] as const;

export type CelebrationKind = (typeof RANK)[number];

export interface CelebrationEvent {
  kind: CelebrationKind;
  sets: number;
  volume?: number;
  routine?: string;
}

interface JudgedSet extends CountedSet {
  id?: string;
  exercise_name?: string | null;
  weight_kg?: number | null;
  reps?: number | null;
}

export interface JudgedSession {
  id: string;
  name?: string | null;
  ended_at?: string | null;
  sets?: JudgedSet[];
}

/** Pure. `sessions` is the whole cache INCLUDING `session` (the finish
 *  response is reconciled into it first); `routineExercises` is the routine
 *  the session was started from, [] for a free one. */
export function evaluateSessionCelebrations(
  session: JudgedSession,
  { sessions = [], routineExercises = [] }: { sessions?: JudgedSession[]; routineExercises?: { exercise_name?: string | null }[] } = {},
): CelebrationEvent[] {
  const sets = session?.sets || [];
  if (!sets.length) return [];
  const volume = sessionVolume(session);
  const events: CelebrationEvent[] = [{ kind: "session", sets: sets.length, volume }];

  const priorVolumes = sessions
    .filter((s) => s.id !== session.id && Boolean(s.ended_at))
    .map(sessionVolume)
    .filter((v) => v > 0);
  if (volume > 0 && priorVolumes.length >= MIN_SESSIONS_FOR_VOLUME_RECORD && volume > Math.max(...priorVolumes)) {
    events.push({ kind: "volume", volume, sets: sets.length });
  }

  const planned = routineExercises.map((ex) => (ex.exercise_name || "").trim().toLowerCase()).filter(Boolean);
  if (planned.length) {
    const logged = new Set(sets.map((s) => (s.exercise_name || "").trim().toLowerCase()));
    if (planned.every((name) => logged.has(name))) events.push({ kind: "routine", routine: session.name || "", sets: sets.length });
  }

  // Measured with and without this session's sets, through the same function
  // the muscle map draws from, so the two can never disagree.
  const all = sessions.some((s) => s.id === session.id) ? sessions.flatMap((s) => s.sets || []) : [...sessions.flatMap((s) => s.sets || []), ...sets];
  const own = new Set(sets.map((s) => s.id));
  const before = computeMuscleHeatmap(all.filter((s) => !own.has(s.id))).counts;
  const after = computeMuscleHeatmap(all).counts;
  const complete = (counts: Record<string, number>) => MUSCLE_HEATMAP_CATEGORIES.every((c) => (counts[c] ?? 0) > 0);
  if (complete(after) && !complete(before)) events.push({ kind: "coverage", sets: sets.length });

  return events;
}

/** The single highest-ranked event, or null. */
export function headlineEvent<E extends { kind: string }>(events: E[]): E | null {
  for (const kind of RANK) {
    const found = events.find((e) => e.kind === kind);
    if (found) return found;
  }
  return null;
}

function toastFor(event: CelebrationEvent): string | null {
  switch (event.kind) {
    case "volume":
      return t("workoutDiary.celebrateVolume", { volume: Math.round(event.volume || 0).toLocaleString() });
    case "coverage":
      return t("workoutDiary.celebrateCoverage");
    case "routine":
      return t("workoutDiary.celebrateRoutine");
    default:
      return null; // "session" already has the finish toast
  }
}

/** Called once the server has confirmed a finish. Every effect degrades to
 *  nothing on its own (reduced motion, Ollie's sheet closed), so this can
 *  never be the reason a finish fails. */
export function celebrateFinishedSession(session: JudgedSession, sessions: JudgedSession[], routineExercises: { exercise_name?: string | null }[]): CelebrationEvent | null {
  const headline = headlineEvent(evaluateSessionCelebrations(session, { sessions, routineExercises }));
  if (!headline) return null;
  PetHud.pulseWorkout(headline);
  const message = toastFor(headline);
  if (message) {
    vibrate([20, 60, 20]);
    showToast(message, "success");
    fireConfetti(document.getElementById("train-today") || document.getElementById("wd-finish-session-btn"));
  }
  return headline;
}

/** A new estimated 1RM. The badge shines again on every PR: removing and
 *  re-adding the class restarts its animation (one deliberate reflow, for a
 *  rare moment). */
export function celebratePr(newEst: number, exerciseName: string): void {
  vibrate([20, 60, 20]);
  showToast(t("workoutDiary.newPrToast", { est: newEst }), "success");
  PetHud.pulseWorkout({ kind: "pr", exercise: exerciseName, est: newEst });
  const badge = document.getElementById("wd-onerm-pr-badge");
  fireConfetti(badge);
  if (!badge) return;
  badge.classList.remove("wd-onerm-pr-shine");
  void badge.offsetWidth;
  badge.classList.add("wd-onerm-pr-shine");
}
