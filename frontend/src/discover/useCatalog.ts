// The whole recipe catalog for React (UPGRADE_PLAN.md Phase 3.3b-c): the
// shelves, Tonight's pick and the rail all read this one list.
import { useEffect, useState } from "react";
import { useLanguage } from "../i18n";
import { useDiscover } from "./discoverStore";
import { getBaselineRecipes, type Recipe } from "./recipes";

/** Asked for on every visit to the tab once it has been opened:
 *  getBaselineRecipes() answers from memory after the first time, so a
 *  visit only reaches the network when the last attempt failed. A failure
 *  is quiet: the caller keeps what it shows (a skeleton, nothing, or the
 *  list already there after a language switch that failed), and the next
 *  visit tries again. */
export function useCatalog(): Recipe[] | null {
  const lang = useLanguage();
  const { visits } = useDiscover();
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: visits and the language are the reasons to ask again
  useEffect(() => {
    if (!visits) return;
    let live = true;
    getBaselineRecipes().then(
      (list) => {
        if (live) setRecipes(list);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [visits, lang]);

  return recipes;
}
