// Which list rows play the entrance animation (UPGRADE_PLAN.md Phase 3.4a).
// The same rule as ui.js's reconcileList, for a list React renders: a row
// animates once, when it first appears, and at most `budget` rows per change
// do — the rest sit below the collapsed list's fold, where nobody can see
// them arrive, so animating them is only cost. A row that merely becomes
// visible again (the sheet reopening) does not animate; one put back by an
// undo does, as reconcileList's re-created row did.
import { useCallback, useLayoutEffect, useRef, useState } from "react";

export function useRowEntrance(ids: readonly string[], budget: number) {
  const seen = useRef(new Set<string>());
  const [animating, setAnimating] = useState<ReadonlySet<string>>(() => new Set());

  useLayoutEffect(() => {
    const previous = seen.current;
    const fresh = ids.filter((id) => !previous.has(id));
    seen.current = new Set(ids);
    const play = fresh.slice(0, budget);
    if (play.length) setAnimating((prev) => new Set([...prev, ...play]));
  }, [ids, budget]);

  const done = useCallback((id: string) => {
    setAnimating((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  return { animating, done };
}
