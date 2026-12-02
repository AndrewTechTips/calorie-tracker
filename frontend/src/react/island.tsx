// Mounting point for React "islands" inside the legacy app (UPGRADE_PLAN.md
// Phase 2.1).
//
// Load this module with a dynamic import() at the moment an island is
// needed, never statically from js/app.js: React and ReactDOM are ~60 kB gz,
// and a user who never opens a React surface should not download them. The
// bundle-size budget (scripts/check-bundle-size.mjs) fails the build if this
// ends up in the first-load script.
//
// Every island shares the app-wide QueryClient, so it reads the data the
// legacy code already loaded, and its own writes flow back to the legacy
// screen through src/data/legacyBridge.ts.
import { QueryClientProvider, skipToken, useQuery } from "@tanstack/react-query";
import { type ComponentType, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { type BootSlice, bootKeys, queryClient } from "../data/queryClient";

/** Render `Component` into `container`. Returns the unmount function. */
export function mountIsland<P extends object>(container: Element, Component: ComponentType<P>, props: P): () => void {
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <Component {...props} />
      </QueryClientProvider>
    </StrictMode>,
  );
  return () => root.unmount();
}

/** Read one boot slice from the shared cache, re-rendering when it changes.
 *  Never fetches: until the dashboard moves to React, js/app.js's loadAll()
 *  owns loading these, and a second fetch from here would be the exact
 *  duplicate request the bridge exists to prevent. */
export function useBootData<T>(slice: BootSlice): T | undefined {
  return useQuery<T>({ queryKey: bootKeys[slice], queryFn: skipToken }).data;
}
