// The one QueryClient the whole app shares (UPGRADE_PLAN.md Phase 2.1).
//
// Built on @tanstack/query-core, not the React package, on purpose: the
// legacy app (js/app.js) reads and writes this cache today, before any React
// is on screen, and query-core is ~12 kB gz where React is ~60. React islands
// (src/react/island.tsx) are loaded lazily and wrap THIS instance in a
// provider, so a screen that moves to React sees exactly the data the legacy
// code already loaded, with no second fetch.
//
// Defaults are chosen to keep the legacy behaviour identical while the two
// halves coexist:
//   * networkMode "always": query-core's default ("online") PAUSES a fetch
//     while navigator.onLine is false and resolves it only when the network
//     returns. js/app.js's loadAll() awaits these fetches and falls back to
//     the offline cache when they fail; a paused fetch would hang that boot
//     forever instead. js/api.js already reports offline as an error.
//   * retry 0: loadAll() has its own retry (the toast's button and pull to
//     refresh). A silent retry here would only delay that toast.
//   * gcTime 7 days: data must outlive the 5-minute default to be worth
//     persisting for an offline cold start (see persist.ts). Seven days is
//     the log retention window; the old snapshot this replaces never
//     expired, and an offline open a few days later should still show the
//     last known dashboard, with its age in the toast.
import { QueryClient } from "@tanstack/query-core";

export const PERSIST_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Query keys for the dashboard's boot data. One place, so a React island
 *  and the legacy code can never disagree about where a slice lives. */
export const bootKeys = {
  targets: ["targets"],
  logs: ["logs"],
  water: ["water", "today"],
  savedMeals: ["savedMeals"],
  dayState: ["dayState"],
  pet: ["pet"],
} as const;

export type BootSlice = keyof typeof bootKeys;
export const BOOT_SLICES = Object.keys(bootKeys) as BootSlice[];

/** The Train tab's sessions (src/train/sessionsStore.ts). Not a boot slice:
 *  js/app.js's state never holds them, so the legacy bridge has nothing to
 *  publish, but they are persisted per account exactly like the boot data. */
export const sessionsKey = ["workoutSessions"] as const;

/** Every query written to disk for the offline cold start. */
export const PERSISTED_KEYS: readonly (readonly string[])[] = [...Object.values(bootKeys), sessionsKey];

export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: "always",
        retry: 0,
        staleTime: 30_000,
        gcTime: PERSIST_MAX_AGE_MS,
        refetchOnWindowFocus: false,
      },
      mutations: { networkMode: "always", retry: 0 },
    },
  });
  // Boot slices (and the sessions) keep the exact object they were given. Structural sharing
  // hands back the PREVIOUS object when the content is equal, and both the
  // legacy render() and the bridge (legacyBridge.ts) decide what changed by
  // reference: a swapped reference reads as a write from somewhere else and
  // costs a second render.
  for (const key of PERSISTED_KEYS) client.setQueryDefaults(key, { structuralSharing: false });
  return client;
}

export const queryClient = createQueryClient();

