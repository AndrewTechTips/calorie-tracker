// One place for "the server answered with this session" (UPGRADE_PLAN.md
// Phase 3.2c). Every write the Train parts make answers with the whole
// recomputed session, so they all reconcile the same way: replace it in the
// cache (src/train/sessionsStore.ts), which persists it for this account and
// re-renders everything that reads it.
import { replaceSession, type StoredSession } from "./sessionsStore";

export function applySession<T extends { id: string }>(session: T): void {
  replaceSession(session as unknown as StoredSession);
}
