// First: it reads the address before createClient() below consumes it.
import "./arrival";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../../js/config.js";
import type { Session } from "./session";

/** As much of supabase-js as the app uses. It comes from the CDN script in
 *  index.html, so there is no package to take the types from. */
interface AuthResult {
  error: { message: string; code?: string; status?: number } | null;
  // biome-ignore lint/suspicious/noExplicitAny: differs by call, and only the sign-in screen looks
  data: any;
}
interface SupabaseClient {
  auth: {
    getSession(): Promise<{ data: { session: Session | null } }>;
    onAuthStateChange(fn: (event: string, session: Session | null) => void): void;
    signOut(options?: { scope: "global" | "local" }): Promise<unknown>;
    signUp(options: object): Promise<AuthResult>;
    signInWithPassword(options: object): Promise<AuthResult>;
    signInWithOAuth(options: object): Promise<AuthResult>;
    resetPasswordForEmail(email: string, options?: object): Promise<AuthResult>;
    updateUser(attributes: object): Promise<AuthResult>;
  };
}
declare global {
  interface Window {
    supabase: { createClient(url: string, key: string): SupabaseClient };
  }
}

export const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
