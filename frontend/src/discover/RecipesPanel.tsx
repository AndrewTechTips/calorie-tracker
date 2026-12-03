// Discover → Recipes: the search, the editorial shelves, a collection drilled
// into, and the search results (UPGRADE_PLAN.md Phase 3.3b; was the shelves,
// collection and search half of js/discover.js and its markup in
// index.html), mounted into #discover-recipes-root. Same ids and classes, so
// style.css styles it unchanged. The cooked counter and the rotation above it
// are still js/discover.js's until 3.3d.
//
// Three views, one at a time:
//   SHELVES     the default: one shelf per collection, built from the whole
//               catalog (recipes.ts), the goal's shelf first.
//   COLLECTION  one shelf drilled into, as a grid; its bar goes back.
//   SEARCH      a server-side text search, as a grid. Clearing the field goes
//               back to the shelves.
import { useEffect, useRef, useState } from "react";
import { toast } from "../components/toast";
import { useLanguage } from "../i18n";
import { CARD_IMAGE_WIDTH, ICONS, iconKeyFor, iconTint, wikimediaThumb } from "./art";
import { DiscoverCard } from "./DiscoverCard";
import { openRecipe, useDiscover } from "./discoverStore";
import { type DiscoverKey, type DiscoverT, useDT } from "./i18n";
import { collectionById, getBaselineRecipes, type Recipe, SHELF_STRIP_MAX, searchRecipes, shelvesFor } from "./recipes";

/** The backend allows 10 requests per 10 seconds; wait for a pause. */
export const RECIPE_SEARCH_DEBOUNCE_MS = 300;

const errorText = (err: unknown, dt: DiscoverT) => (err instanceof Error && err.message) || dt("discover.loadFailed");
// The collection ids are data, so the key is built; none of them takes vars.
const collectionText = (dt: DiscoverT, id: string, part: "title" | "blurb") => (dt as (key: DiscoverKey) => string)(`discover.collection.${id}.${part}` as DiscoverKey);

function RecipeCard({ recipe, withTags }: { recipe: Recipe; withTags: boolean }) {
  const dt = useDT();
  return (
    <DiscoverCard
      imageUrl={wikimediaThumb(recipe.image_url, CARD_IMAGE_WIDTH)}
      iconKey={iconKeyFor(recipe.icon)}
      name={recipe.name}
      meta={dt("discover.recipeMeta", { calories: Math.round(recipe.calories), minutes: recipe.prep_minutes })}
      badge={dt("discover.kcalBadge", { calories: Math.round(recipe.calories) })}
      tags={withTags ? recipe.tags : undefined}
      onClick={() => openRecipe(recipe)}
    />
  );
}

/** Covers the first paint, before the catalog has answered. */
function ShelfSkeletons() {
  return (
    <>
      {[0, 1].map((n) => (
        <div key={n} className="discover-shelf discover-shelf-skeleton" aria-hidden="true">
          <div className="skeleton-block discover-shelf-skeleton-head" />
          <div className="discover-shelf-strip">
            <div className="skeleton-block discover-shelf-skeleton-card" />
            <div className="skeleton-block discover-shelf-skeleton-card" />
            <div className="skeleton-block discover-shelf-skeleton-card" />
          </div>
        </div>
      ))}
    </>
  );
}

function Shelves({ recipes, onOpen }: { recipes: Recipe[] | null; onOpen: (id: string) => void }) {
  const dt = useDT();
  const { goalType } = useDiscover();
  return (
    <div className="discover-shelves" id="discover-recipes-shelves">
      {recipes === null ? (
        <ShelfSkeletons />
      ) : (
        shelvesFor(recipes, goalType).map(({ collection, items }) => (
          <section key={collection.id} className="discover-shelf" data-collection={collection.id}>
            <button type="button" className="discover-shelf-head" onClick={() => onOpen(collection.id)}>
              <span
                className={`discover-shelf-icon discover-icon-${iconTint(collection.icon)}`}
                // biome-ignore lint/security/noDangerouslySetInnerHtml: constant markup authored in art.ts, never data
                dangerouslySetInnerHTML={{ __html: ICONS[collection.icon] ?? "" }}
              />
              <span className="discover-shelf-text">
                <span className="discover-shelf-title">{collectionText(dt, collection.id, "title")}</span>
                <span className="discover-shelf-blurb">{collectionText(dt, collection.id, "blurb")}</span>
              </span>
              <span className="discover-shelf-see">
                {dt("discover.collectionSeeAll", { count: items.length })}
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </button>
            <div className="discover-shelf-strip">
              {items.slice(0, SHELF_STRIP_MAX).map((recipe) => (
                <RecipeCard key={recipe.id} recipe={recipe} withTags={false} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function RecipeGrid({ recipes }: { recipes: Recipe[] | null }) {
  const dt = useDT();
  return (
    <>
      <div className="discover-grid" id="discover-recipes-grid">
        {(recipes ?? []).map((recipe) => (
          <RecipeCard key={recipe.id} recipe={recipe} withTags />
        ))}
      </div>
      <p className="empty-state" id="discover-recipes-empty" hidden={!(recipes && recipes.length === 0)}>
        <span className="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 4h12v16l-6-4-6 4V4z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </span>
        <span>{dt("discover.recipesEmpty")}</span>
      </p>
    </>
  );
}

/** The whole catalog, asked for on every visit to the tab once it has been
 *  opened: getBaselineRecipes() answers from memory after the first time,
 *  so a visit only reaches the network when the last attempt failed. A
 *  failure is quiet, as it always was for the shelves: they keep their
 *  skeleton, or the list already shown (a language switch that fails), and
 *  the next visit tries again. A collection can only be opened from a
 *  shelf, so it never waits on a catalog that is not there. */
function useCatalog() {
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

/** Server-side search results for `search` (empty: none asked for). */
function useSearch(search: string) {
  const dt = useDT();
  const lang = useLanguage();
  const [results, setResults] = useState<Recipe[] | null>(null);
  const shown = useRef<Recipe[] | null>(null);
  shown.current = results;

  // biome-ignore lint/correctness/useExhaustiveDependencies: searchRecipes sends the language, so a switch searches again
  useEffect(() => {
    if (!search) {
      setResults(null);
      return;
    }
    const abort = new AbortController();
    searchRecipes(search, abort.signal).then(
      (list) => {
        if (!abort.signal.aborted) setResults(list);
      },
      (err: unknown) => {
        if (abort.signal.aborted || (err instanceof Error && err.name === "AbortError")) return; // superseded
        // Earlier results stay on screen; only an empty grid needs a toast.
        if (!shown.current?.length) toast(errorText(err, dt), { variant: "error" });
      },
    );
    return () => abort.abort();
  }, [search, lang, dt]);

  return results;
}

export function RecipesPanel() {
  const dt = useDT();
  const [query, setQuery] = useState("");
  // The query the view follows, applied after a pause in typing.
  const [applied, setApplied] = useState("");
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const collection = collectionById(collectionId);
  const recipes = useCatalog();
  const results = useSearch(applied);

  useEffect(() => {
    const next = query.trim();
    if (next === applied) return;
    const timer = setTimeout(() => {
      setApplied(next);
      // Typing leaves a collection: the field searches the whole catalog.
      setCollectionId(null);
    }, RECIPE_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, applied]);

  const openCollection = (id: string) => {
    setQuery("");
    setApplied("");
    setCollectionId(id);
  };

  let view: React.ReactNode;
  if (applied) view = <RecipeGrid recipes={results} />;
  else if (collection)
    view = (
      <>
        {/* Doubles as the way back to all the collections. */}
        <button type="button" className="discover-collection-bar" id="discover-recipes-collection-bar" onClick={() => setCollectionId(null)}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span id="discover-recipes-collection-title">{collectionText(dt, collection.id, "title")}</span>
        </button>
        <RecipeGrid recipes={recipes?.filter(collection.match) ?? null} />
      </>
    );
  else view = <Shelves recipes={recipes} onOpen={openCollection} />;

  return (
    <>
      <div className="discover-search-row">
        <input
          type="search"
          id="discover-recipes-search"
          maxLength={50}
          placeholder={dt("discover.searchRecipesPlaceholder")}
          aria-label={dt("discover.searchRecipesPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {view}
    </>
  );
}
