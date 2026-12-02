// Settings → AI Limits data. Fetched on the section's first expand per
// Settings open (most visits never open it), stale-while-revalidate: the
// last numbers this tab saw paint at once from sessionStorage while a fresh
// GET /ai-usage runs. Quota state changes with every AI call, so the cache
// never outlives the tab.
import { useSyncExternalStore } from "react";
import { api } from "../../js/api.js";
import type { AiUsageSummary } from "./aiUsageModel";

export const USAGE_CACHE_KEY = "ironlog:ai-usage-cache";

export interface AiUsageState {
  summary: AiUsageSummary | null;
  /** Set only when there is nothing to show: a failed refresh keeps the last numbers. */
  error: string | null;
}

function readCache(): AiUsageSummary | null {
  try {
    const raw = sessionStorage.getItem(USAGE_CACHE_KEY);
    return raw ? (JSON.parse(raw) as AiUsageSummary) : null;
  } catch {
    return null;
  }
}

function writeCache(summary: AiUsageSummary): void {
  try {
    sessionStorage.setItem(USAGE_CACHE_KEY, JSON.stringify(summary));
  } catch {
    /* blocked storage: caching is only a nicety */
  }
}

let state: AiUsageState = { summary: null, error: null };
const listeners = new Set<() => void>();
let generation = 0;

function set(next: AiUsageState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function refreshAiUsage(): Promise<void> {
  const run = ++generation;
  const cached = readCache();
  set({ summary: cached, error: null });
  return api.getAIUsage().then(
    (summary: AiUsageSummary) => {
      if (run !== generation) return;
      writeCache(summary);
      // Identical numbers: leave the rows alone so they do not replay their entrance.
      if (cached && JSON.stringify(cached) === JSON.stringify(summary)) return;
      set({ summary, error: null });
    },
    (error: unknown) => {
      if (run !== generation || cached) return;
      set({ summary: null, error: error instanceof Error && error.message ? error.message : "" });
    },
  );
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = () => state;

export function useAiUsage(): AiUsageState {
  return useSyncExternalStore(subscribe, read, read);
}
