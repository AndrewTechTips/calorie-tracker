// Discover → Workouts (UPGRADE_PLAN.md Phase 3.3a; was the workout-plan and
// exercise-library half of js/discover.js and its markup in index.html),
// mounted into #discover-panel-workouts. Same ids and classes, so style.css
// styles it unchanged.
//
// Two lists, both loaded the first time the tab is shown, not at boot: most
// sessions never open it.
//   PLANS      the curated catalog, localized server-side, so a language
//              switch refetches it. The unfiltered list is mirrored into
//              IndexedDB and painted from there first (offline included).
//   EXERCISES  a live wger.de search. An empty query answers the curated
//              popular list, which sw.js has already warmed for offline.
import { useEffect, useRef, useState } from "react";
import { api } from "../../js/api.js";
import { cacheDiscoverList, getCachedDiscoverList } from "../../js/db.js";
import { useLanguage } from "../i18n";
import { Chip } from "../components/primitives";
import { toast } from "../components/toast";
import { CARD_IMAGE_WIDTH, DEFAULT_PLAN_ICON, iconKeyFor, wikimediaThumb } from "./art";
import { DiscoverCard } from "./DiscoverCard";
import { type Exercise, openExercise, openPlan, useDiscover, type WorkoutPlan } from "./discoverStore";
import { type DiscoverT, useDT } from "./i18n";
import { levelLabel } from "./labels";

/** Goal filters over the plans; tapping the active one clears it. */
export const PLAN_GOAL_TAGS = ["bulk", "cut", "maintain"] as const;
/** wger is a third-party API with its own rate limits: wait for a pause. */
export const EXERCISE_SEARCH_DEBOUNCE_MS = 350;

const errorText = (err: unknown, dt: DiscoverT) => (err instanceof Error && err.message) || dt("discover.loadFailed");
const isAbort = (err: unknown) => err instanceof Error && err.name === "AbortError";

/** False until `active` is first true, then true for good. */
function useStarted(active: boolean): boolean {
  const [started, setStarted] = useState(active);
  if (active && !started) setStarted(true);
  return started || active;
}

function usePlans(active: boolean, tag: string | null) {
  const dt = useDT();
  const lang = useLanguage();
  const [plans, setPlans] = useState<WorkoutPlan[] | null>(null);
  // Whether the grid has cards: a failure only toasts over an empty one.
  const painted = useRef(false);
  const latest = useRef(0);
  // Loaded on the first visit, then kept: a later visit does not refetch.
  const started = useStarted(active);

  useEffect(() => {
    if (!started) return;
    const request = ++latest.current;
    // A filter tapped twice quickly must not let the older answer land last.
    const current = () => request === latest.current;
    void (async () => {
      if (!tag) {
        const cached = (await getCachedDiscoverList("workoutPlans", lang)) as WorkoutPlan[] | null;
        if (cached?.length && current()) {
          painted.current = true;
          setPlans(cached);
        }
      }
      try {
        const list = (await api.getWorkoutPlans({ ...(tag ? { tag } : {}), language: lang })) as WorkoutPlan[];
        if (!tag) void cacheDiscoverList("workoutPlans", lang, list);
        if (!current()) return;
        painted.current = list.length > 0;
        setPlans(list);
      } catch (err) {
        // Whatever was painted (the cached copy) stays; only an empty grid
        // is worth a toast.
        if (current() && !painted.current) toast(errorText(err, dt), { variant: "error" });
      }
    })();
    // dt changes only with lang, so it adds no extra loads.
  }, [started, tag, lang, dt]);

  return plans;
}

function Plans({ active }: { active: boolean }) {
  const dt = useDT();
  const [tag, setTag] = useState<string | null>(null);
  const plans = usePlans(active, tag);
  return (
    <>
      <p className="settings-group-label">
        <span>{dt("discover.plansLabel")}</span>
      </p>
      <div className="discover-filter-chips discover-filter-chips-goal" id="discover-plans-goal-filters">
        {PLAN_GOAL_TAGS.map((goal) => (
          // The Chip primitive is this exact element (Phase 2.2 matched it
          // to these chips); the goal class adds its per-goal tint.
          <Chip key={goal} className="discover-chip-goal" data-tag={goal} selected={tag === goal} onClick={() => setTag((now) => (now === goal ? null : goal))}>
            {dt(`discover.tag.${goal}`)}
          </Chip>
        ))}
      </div>
      <div className="discover-grid" id="discover-plans-grid">
        {(plans ?? []).map((plan) => (
          <DiscoverCard
            key={plan.id}
            imageUrl={wikimediaThumb(plan.image_url, CARD_IMAGE_WIDTH)}
            iconKey={iconKeyFor(plan.icon)}
            name={plan.name}
            meta={dt("discover.planMeta", { days: plan.days.length, level: levelLabel(plan.level) })}
            tags={plan.tags}
            onClick={() => openPlan(plan)}
          />
        ))}
      </div>
    </>
  );
}

function ExerciseLibrary({ active }: { active: boolean }) {
  const dt = useDT();
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState<string | null>(null);
  const [results, setResults] = useState<Exercise[] | null>(null);
  const shown = useRef(false);
  const controller = useRef<AbortController | null>(null);

  const search = (q: string) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    (api.searchExercises(q ? { q } : {}, { signal: abort.signal }) as Promise<Exercise[]>).then(
      (list) => {
        if (abort.signal.aborted) return;
        setResults(list);
        setSearched(q);
      },
      (err: unknown) => {
        if (isAbort(err) || abort.signal.aborted) return; // superseded by a newer search
        toast(errorText(err, dt), { variant: "error" });
      },
    );
  };

  // The popular list, the first time the tab is shown.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on first show
  useEffect(() => {
    if (!active || shown.current) return;
    shown.current = true;
    search(query.trim());
  }, [active]);

  // Typing: wait for a pause. Skipped until the first load, which covers it.
  const typed = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: search reads the latest state itself
  useEffect(() => {
    if (!typed.current) return;
    const timer = setTimeout(() => search(query.trim()), EXERCISE_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => () => controller.current?.abort(), []);

  const empty = results !== null && results.length === 0;
  return (
    <>
      <p className="settings-group-label discover-section-spaced">
        <span>{dt("discover.exerciseLibraryLabel")}</span>
      </p>
      <p className="section-subtitle">{dt("discover.exerciseLibrarySubtitle")}</p>
      <div className="discover-search-row">
        <input
          type="search"
          id="discover-exercises-search"
          maxLength={50}
          placeholder={dt("discover.searchExercisesPlaceholder")}
          aria-label={dt("discover.searchExercisesPlaceholder")}
          value={query}
          onChange={(event) => {
            typed.current = true;
            setQuery(event.target.value);
          }}
        />
      </div>
      <div className="discover-grid" id="discover-exercises-grid">
        {(results ?? []).map((exercise) => (
          <DiscoverCard
            key={exercise.id}
            imageUrl={wikimediaThumb(exercise.image_url, CARD_IMAGE_WIDTH)}
            iconKey={DEFAULT_PLAN_ICON}
            name={exercise.name}
            meta={exercise.category}
            onClick={() => openExercise(exercise)}
          />
        ))}
      </div>
      <p className="empty-state" id="discover-exercises-empty" hidden={!empty}>
        <span className="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
            <path d="M9.5 9.5l5 5m0-5l-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </span>
        <span>{searched ? dt("discover.exercisesNoResults") : dt("discover.exercisesEmpty")}</span>
      </p>
    </>
  );
}

export function WorkoutsPanel() {
  const active = useDiscover().panel === "workouts";
  return (
    <>
      <Plans active={active} />
      <ExerciseLibrary active={active} />
    </>
  );
}
