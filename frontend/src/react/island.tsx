// Mounts a React screen, sheet or bar into its place in index.html. The app is
// many of these rather than one tree, so each is downloaded when it is needed.
//
// Load this module with a dynamic import() at the moment an island is
// needed, never statically from what src/main.ts loads: React and ReactDOM are
// ~60 kB gz, and main.js starts without them. The bundle-size budget
// (scripts/check-bundle-size.mjs) fails the build if they end up inside it;
// index.html asks for them beside it (scripts/first-screen.mjs).
//
// Every island shares the app-wide QueryClient, so it reads the data the
// boot already loaded, and its own writes reach the app's state through
// src/data/cacheBridge.ts.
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
 *  Never fetches: src/app/load.ts's loadAll()
 *  owns loading these, and a second fetch from here would be the exact
 *  duplicate request the bridge exists to prevent. */
export function useBootData<T>(slice: BootSlice): T | undefined {
  return useQuery<T>({ queryKey: bootKeys[slice], queryFn: skipToken }).data;
}
