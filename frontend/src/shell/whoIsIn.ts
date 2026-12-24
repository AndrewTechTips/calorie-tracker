// Whose name and picture the header shows (UPGRADE_PLAN.md Phase 3.8g; was
// ui.js's setGreeting and app.js's syncProfileUi). No React; the view is
// Header.tsx.
import { resolveAvatarUrl } from "../lib/avatar";

interface Account {
  display_name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
}
export interface HeaderState {
  name: string | null;
  avatar: string | null;
  streak: number;
}
const NOBODY: HeaderState = { name: null, avatar: null, streak: 0 };
let state = NOBODY;
const listeners = new Set<() => void>();
export const getHeader = (): HeaderState => state;
export function subscribeHeader(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The account's targets; null when signed out. */
export function showHeader(account: Account | null, streak = 0): void {
  const next = account
    ? { name: account.display_name || null, avatar: resolveAvatarUrl({ avatar_url: account.avatar_url, email: account.email, display_name: account.display_name }) as string, streak }
    : NOBODY;
  if (next.name === state.name && next.avatar === state.avatar && next.streak === state.streak) return;
  state = next;
  for (const fn of listeners) fn();
}

/** The journal's empty card turns at the same hours (dashboard/journal.ts). */
export function greetingKey(hour: number): "header.greetingMorning" | "header.greetingAfternoon" | "header.greetingEvening" {
  return hour < 12 ? "header.greetingMorning" : hour < 18 ? "header.greetingAfternoon" : "header.greetingEvening";
}
