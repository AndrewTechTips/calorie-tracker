// "Closing the loop" and "The Payoff" (UPGRADE_PLAN.md Phase 3.3d; was
// paintActivity/rotationCard/relogRotationRecipe/paintChallenge in
// js/discover.js and their markup in index.html). Same ids and classes, so
// style.css styles them unchanged.
//
//   Activity   (#discover-activity-root, top of the Recipes panel) the
//              "X of N cooked" counter, once anything has been cooked, and
//              "Your rotation": the recipes cooked more than once, where a
//              tap logs one standard serving again (no sheet).
//   Challenge  (#discover-challenge-root, above the type tabs) this week's
//              challenge, its bar and, once complete, whether Ollie's heart
//              has been paid out yet.
// Both ask on the tab's visits (activity.ts caches them for the session)
// and stay hidden until they have something to show.
import { useEffect, useRef, useState } from "react";
import { toast } from "../components/toast";
import { useLanguage } from "../i18n";
import { type Challenge, loadActivity, loadChallenge, useActivity } from "./activity";
import { CARD_IMAGE_WIDTH, iconKeyFor, wikimediaThumb } from "./art";
import { DiscoverCard } from "./DiscoverCard";
import { useDiscover } from "./discoverStore";
import { clamp01 } from "./fit";
import { useDT } from "./i18n";
import { persistRecipeLog, type Recipe, scaleServing } from "./recipes";
import { useCatalog } from "./useCatalog";

function RotationIcon() {
  return (
    <svg className="group-label-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 12a8 8 0 018-8 8 8 0 017 4M20 12a8 8 0 01-8 8 8 8 0 01-7-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M16 4v4h4M8 20v-4H4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 4h10v4a5 5 0 01-10 0V4z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M17 5h2.4a1 1 0 011 1c0 2-1.4 3.6-3.6 3.9M7 5H4.6a1 1 0 00-1 1c0 2 1.4 3.6 3.6 3.9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M12 13v3M9 20h6M10 20a2 2 0 014 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Re-logs a rotation recipe, one tap per recipe at a time. */
function useRelog() {
  const dt = useDT();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  // The guard itself is synchronous: two taps in one frame must not both
  // get through before React has re-rendered.
  const inFlight = useRef(new Set<string>());
  const relog = async (recipe: Recipe) => {
    if (inFlight.current.has(recipe.id)) return;
    inFlight.current.add(recipe.id);
    setBusy((prev) => new Set(prev).add(recipe.id));
    try {
      // Ollie reacts, and the after-log hook refreshes the dashboard and
      // this rail.
      await persistRecipeLog(recipe, scaleServing(recipe, 1));
      toast(dt("discover.rotationRelogged"), { variant: "success" });
    } catch (err) {
      toast((err instanceof Error && err.message) || dt("discover.recipeLogFailed"), { variant: "error" });
    } finally {
      inFlight.current.delete(recipe.id);
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(recipe.id);
        return next;
      });
    }
  };
  return { busy, relog };
}

export function ActivityPanel() {
  const dt = useDT();
  const { visits } = useDiscover();
  const { activity } = useActivity();
  const recipes = useCatalog();
  const { busy, relog } = useRelog();

  useEffect(() => {
    if (visits) void loadActivity();
  }, [visits]);

  // Shown once something has been cooked: a new user never sees "0 of 50".
  const counter = activity && activity.cooked_count > 0 && activity.total_recipes > 0 ? activity : null;
  // A rotation entry whose recipe left the catalog is skipped.
  const byId = new Map((recipes ?? []).map((r) => [r.id, r]));
  const rotation = (activity?.rotation ?? []).flatMap((entry) => {
    const recipe = byId.get(entry.recipe_id);
    return recipe ? [{ recipe, entry }] : [];
  });

  return (
    <>
      <div className="discover-cooked" id="discover-cooked" hidden={!counter}>
        <div className="discover-cooked-head">
          <span className="discover-cooked-label">{dt("discover.cookedCounterLabel")}</span>
          <span className="discover-cooked-count mono" id="discover-cooked-count">
            {counter ? dt("discover.cookedCounter", { count: counter.cooked_count, total: counter.total_recipes }) : ""}
          </span>
        </div>
        <div className="discover-cooked-track">
          {/* A CSSOM write, not an inline style attribute: CSP-safe. */}
          <div
            className="discover-cooked-fill"
            id="discover-cooked-fill"
            style={counter ? { transform: `scaleX(${clamp01(counter.cooked_count / counter.total_recipes)})` } : undefined}
          />
        </div>
      </div>
      <div className="discover-recommended" id="discover-rotation" hidden={!rotation.length}>
        <p className="progress-group-label">
          <RotationIcon />
          <span>{dt("discover.rotationLabel")}</span>
        </p>
        <div className="discover-recommended-strip" id="discover-rotation-strip">
          {rotation.map(({ recipe, entry }) => (
            <DiscoverCard
              key={recipe.id}
              className={busy.has(recipe.id) ? "discover-rotation-card is-logging" : "discover-rotation-card"}
              ariaLabel={dt("discover.rotationRelogAria", { name: recipe.name })}
              imageUrl={wikimediaThumb(recipe.image_url, CARD_IMAGE_WIDTH)}
              iconKey={iconKeyFor(recipe.icon)}
              name={recipe.name}
              meta={dt("discover.rotationCookedTimes", { count: entry.times_cooked })}
              badge={dt("discover.kcalBadge", { calories: Math.round(recipe.calories) })}
              onClick={() => void relog(recipe)}
            />
          ))}
        </div>
      </div>
    </>
  );
}

function ChallengeCard({ challenge: s }: { challenge: Challenge }) {
  const dt = useDT();
  // Once the backend has stamped it complete, it stays full even if a later
  // live recount reads lower (a cook deleted afterwards): the heal is not
  // clawed back, so the bar does not half-empty either.
  const done = s.completed ? s.target : Math.min(s.progress, s.target);
  const ratio = s.completed ? 1 : s.target > 0 ? clamp01(s.progress / s.target) : 0;
  const status = !s.completed ? "" : s.heart_awarded ? dt("discover.challengeCompleteHealed") : dt("discover.challengeCompletePending");
  return (
    <div className={s.completed ? "discover-challenge-card is-complete" : "discover-challenge-card"}>
      <div className="discover-challenge-head">
        <span className="discover-challenge-eyebrow">
          <TrophyIcon />
          <span>{dt("discover.challengeEyebrow")}</span>
        </span>
        {s.earned_badge_count > 0 ? (
          <span className="discover-challenge-badges" title={dt("discover.challengeBadgeCountAria", { count: s.earned_badge_count })}>
            {dt("discover.challengeBadgeCount", { count: s.earned_badge_count })}
          </span>
        ) : null}
      </div>
      <p className="discover-challenge-title">{s.title}</p>
      <p className="discover-challenge-desc">{s.description}</p>
      <div className="discover-challenge-track">
        <div className="discover-challenge-fill" style={{ transform: `scaleX(${ratio})` }} />
      </div>
      <div className="discover-challenge-foot">
        <span className="discover-challenge-progress mono">{dt("discover.challengeProgress", { done, target: s.target })}</span>
        <span className="discover-challenge-status">{status}</span>
      </div>
    </div>
  );
}

export function ChallengePanel() {
  const lang = useLanguage();
  const { visits } = useDiscover();
  const { challenge } = useActivity();

  // The title and description are localized server-side: a new language
  // asks again (the card keeps the old copy until the answer arrives).
  // biome-ignore lint/correctness/useExhaustiveDependencies: lang is a reason to ask again
  useEffect(() => {
    if (visits) void loadChallenge();
  }, [visits, lang]);

  return (
    <section className="discover-challenge" id="discover-challenge" hidden={!challenge} aria-live="polite">
      {challenge ? <ChallengeCard challenge={challenge} /> : null}
    </section>
  );
}
