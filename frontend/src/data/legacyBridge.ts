// The bridge between the legacy app's `state` object (js/app.js) and the
// shared query cache (UPGRADE_PLAN.md section 7, Phase 2.1).
//
// Until the dashboard itself moves to React (Phase 3.8) both halves hold the
// boot data, and they must never disagree. Three paths keep them equal:
//
//   fetchBootSlice   legacy loadAll() fetches THROUGH the cache, so a second
//                    caller asking for the same slice while a request is in
//                    flight shares it instead of sending another (the class
//                    of the Phase 0 double-boot bug).
//   publishLegacyState  render() — the choke point every legacy mutation
//                    already ends in — copies `state` into the cache, so a
//                    React island and the offline cache see optimistic edits
//                    the moment the dashboard does.
//   onExternalUpdate a write that did NOT come from the legacy side (a React
//                    island saving new targets, an invalidation refetch) is
//                    handed back to the legacy code to put into `state` and
//                    re-render.
//
// Loop safety rests on one rule: data the bridge itself moved is remembered
// by reference (`seen`), and only data it has never seen is reported as
// external. That is also what keeps an optimistic edit safe: a fetch
// started before the edit lands as already-seen data and cannot be reported
// back over the newer state.
import { type BootSlice, BOOT_SLICES, bootKeys, queryClient } from "./queryClient";

const seen = new Map<BootSlice, unknown>();
// A slice is published only after this session has real data for it.
// Before that the legacy state holds placeholders ([] logs, 0 ml water), and
// publishing those would overwrite the account's cached dashboard with an
// empty one, which is exactly what an offline cold start would then show.
const loaded = new Set<BootSlice>();

const sliceByHash = new Map<string, BootSlice>(BOOT_SLICES.map((slice) => [JSON.stringify(bootKeys[slice]), slice]));

/** Fetch one boot slice through the shared cache. Always asks the server
 *  (staleTime 0), but joins a request for the same slice already in flight. */
export async function fetchBootSlice<T>(slice: BootSlice, fetcher: () => Promise<T>): Promise<T> {
  const data = await queryClient.fetchQuery({
    queryKey: bootKeys[slice],
    queryFn: async () => {
      const value = await fetcher();
      seen.set(slice, value);
      return value;
    },
    staleTime: 0,
  });
  loaded.add(slice);
  return data as T;
}

/** The last data this account's cache holds for a slice (restored from disk
 *  on sign-in), for the offline cold start. */
export function cachedBootSlice<T>(slice: BootSlice): { data: T; updatedAt: number } | null {
  // Deliberately not `status === "success"`: on an offline cold start the
  // fetch for a restored slice FAILS, which flips its status to "error"
  // while keeping the restored data. That data is exactly what is wanted.
  const state = queryClient.getQueryState(bootKeys[slice]);
  if (state?.data === undefined) return null;
  return { data: state.data as T, updatedAt: state.dataUpdatedAt };
}

/** Treat cached data adopted by the legacy state (the offline fallback) as
 *  loaded, so later optimistic edits on top of it are published. */
export function adoptCachedSlice(slice: BootSlice): void {
  const data = queryClient.getQueryData(bootKeys[slice]);
  if (data === undefined) return;
  seen.set(slice, data);
  loaded.add(slice);
}

export type LegacySlices = Partial<Record<BootSlice, unknown>>;

/** Copy the legacy state into the cache. Cheap when nothing changed: one
 *  reference comparison per slice. */
export function publishLegacyState(slices: LegacySlices): void {
  for (const slice of BOOT_SLICES) {
    const value = slices[slice];
    if (!loaded.has(slice) || value === undefined || value === null) continue;
    if (queryClient.getQueryData(bootKeys[slice]) === value) continue;
    seen.set(slice, value);
    queryClient.setQueryData(bootKeys[slice], value);
  }
}

/** Report cache writes the legacy side did not make. Returns unsubscribe. */
export function onExternalUpdate(listener: (slice: BootSlice, data: unknown) => void): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    const slice = sliceByHash.get(event.query.queryHash);
    if (!slice) return;
    const data = event.query.state.data;
    if (data === undefined || seen.get(slice) === data) return;
    seen.set(slice, data);
    loaded.add(slice);
    listener(slice, data);
  });
}

/** Sign-out / account switch: forget everything learned about the session. */
export function resetBridge(): void {
  seen.clear();
  loaded.clear();
}
