// The account this device remembers: what the sign-in library keeps in
// localStorage, read without asking it. The library answers "nobody" both when
// nobody is signed in and when it could not reach Supabase to renew a session,
// which runs out after an hour. Only this tells the two apart: it removes the
// session itself once Supabase refuses it.
import { SUPABASE_URL } from "../config";
import type { SignedInUser } from "./profileFill";

/** supabase-js's own name for it. Under another, everyone would be signed out. */
export const STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;

export interface RememberedSession {
  access_token: string;
  user: SignedInUser;
}

export function rememberedSession(): RememberedSession | null {
  try {
    const kept = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<RememberedSession> & { refresh_token?: string } | null;
    return kept?.access_token && kept.refresh_token && kept.user?.id ? (kept as RememberedSession) : null;
  } catch {
    return null; // storage is blocked, or holds something else
  }
}
