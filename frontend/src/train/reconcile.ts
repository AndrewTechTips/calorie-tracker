// One place for "the server answered with this session" (UPGRADE_PLAN.md
// Phase 3.2c). Every write the React Train parts make answers with the whole
// recomputed session, so they all reconcile the same way the legacy cardio
// and set paths did: replace it in the cache, persist the cache, repaint the
// legacy surfaces and tell the React ones.
import { renderCard } from "../../js/workouts/card.js";
import { cacheSessions } from "../../js/workouts/offline.js";
import { renderSessionSummary } from "../../js/workouts/sessionView.js";
import { renderTrain } from "../../js/workouts/trainView.js";
import { replaceSession, state } from "../../js/workouts/workoutState.js";
import { notifyTrainChanged } from "./sessionsSignal";

export function applySession<T extends { id: string }>(session: T, { persist = true } = {}): void {
  replaceSession(session);
  // The logger's own totals, when it is showing this session.
  if (state.activeSessionId === session.id) renderSessionSummary(session);
  renderCard();
  renderTrain();
  notifyTrainChanged();
  if (persist) cacheSessions();
}
