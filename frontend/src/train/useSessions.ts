import { useSyncExternalStore } from "react";
import { getSessions, type StoredSession, subscribeSessions } from "./sessionsStore";

/** The cached workout sessions, re-rendering the caller when they change. */
export function useSessions(): StoredSession[] {
  return useSyncExternalStore(subscribeSessions, getSessions);
}
