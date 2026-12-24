// Signing in and staying signed in, with Supabase. Only the auth part of
// supabase-js, set up as supabase-js would: the data goes through our own
// server (src/api/api.ts), and nothing here uses the rest of it.
//
// First: it reads the address before the client below consumes it.
import "./arrival";
import { AuthClient } from "@supabase/auth-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../config";
import { STORAGE_KEY } from "./remembered";

export const auth = new AuthClient({
  url: `${SUPABASE_URL}/auth/v1`,
  headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}`, apikey: SUPABASE_ANON_KEY },
  storageKey: STORAGE_KEY,
});
