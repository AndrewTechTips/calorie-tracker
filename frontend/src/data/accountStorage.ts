// localStorage that belongs to an account, not to the device (UPGRADE_PLAN.md
// Phase 3.8a). A phone can hold two accounts, and several small things were
// kept under one key for the whole device: the second account inherited the
// first one's running fast, streak freeze, taps on Ollie, synced timezone
// (so its own was never sent) and unfinished deletes.
//
// Each name is stored as "<name>:<user id>". The old device-wide value is
// adopted by the first account that has none of its own, then deleted: on
// the usual one-person device nothing is lost, and on a shared one nobody
// sees more than they already did.
//
// src/app/session.ts says whose device it is now (setAccount). Signed out there is no
// account: everything reads as absent and nothing is written.

let account: string | null = null;
// Goes up with each change: the same account back again is a new visit.
let visit = 0;
const listeners = new Set<() => void>();

/** Whose device it is now; null signed out. */
export const currentAccount = (): string | null => account;

export function setAccount(userId: string | null): void {
  if (userId === account) return;
  account = userId;
  visit++;
  for (const fn of listeners) fn();
}

/** Before waiting for something: the returned function says whether it is
 *  still the same visit of the same account. An answer to one that has left
 *  must not be shown to, or kept for, whoever is there now. */
export function thisVisit(): () => boolean {
  const mine = visit;
  return () => mine === visit;
}

/** Told after the account changed, to drop or reload what it holds. */
export function onAccountChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// Blocked or full storage reads as absent and keeps nothing: everything here
// is a convenience, never the only copy of something logged.
function read(name: string, adopt: boolean): string | null {
  if (!account) return null;
  const key = `${name}:${account}`;
  const own = localStorage.getItem(key);
  if (own !== null || !adopt) return own;
  const device = localStorage.getItem(name);
  if (device === null) return null;
  localStorage.setItem(key, device);
  localStorage.removeItem(name);
  return device;
}

/** `adopt: false` for a value that would be wrong for another account, and
 *  is cheap to work out again. */
export function readAccountItem(name: string, { adopt = true } = {}): string | null {
  try {
    return read(name, adopt);
  } catch {
    return null;
  }
}

export function writeAccountItem(name: string, value: string): void {
  if (!account) return;
  try {
    // First, so the device-wide value cannot be adopted by another account
    // later.
    read(name, true);
    localStorage.setItem(`${name}:${account}`, value);
  } catch {
    // see read
  }
}
