// Tonight's pick and "More that fit right now" (UPGRADE_PLAN.md Phase 3.3c;
// was renderTonightsPick/paintPickCard/renderMoreThatFit in js/discover.js
// and their two containers in index.html), mounted into #discover-fit-root.
// Same ids and classes, so style.css styles them unchanged. Both rank the
// catalog with fit.ts against the context src/app/render.ts pushes on every render.
//
//   the pick   the best eligible recipe for what is left of today, with a
//              "Next" that cycles the top few; a calm "you're there" card once
//              today's calories are spent; nothing before the first context
//              or without a catalog.
//   the rail   the next best four, never the recipe the pick shows.
import { useState } from "react";
import { CARD_IMAGE_WIDTH, DETAIL_IMAGE_WIDTH, iconKeyFor, wikimediaThumb } from "./art";
import { ArtPlaceholder, DiscoverCard, Photo } from "./DiscoverCard";
import { openRecipe, useDiscover } from "./discoverStore";
import { clamp01, type FitContext, type FitReason, fitReason, mealSlot, picksFor, type Ranked, railFor } from "./fit";
import { type DiscoverKey, type DiscoverT, useDT } from "./i18n";
import { useCatalog } from "./useCatalog";

const EYEBROW_KEY = {
  morning: "discover.pickEyebrowMorning",
  midday: "discover.pickEyebrowMidday",
  evening: "discover.pickEyebrowEvening",
} as const;

function SparkIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3l1.8 5.6L19.5 10l-5.7 1.4L12 17l-1.8-5.6L4.5 10l5.7-1.4L12 3z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

const reasonText = (dt: DiscoverT, reason: FitReason) =>
  (dt as (key: DiscoverKey, vars?: Record<string, number>) => string)(reason.key as DiscoverKey, reason.vars);

function PickMeter({ label, value, ratio, kind }: { label: string; value: string; ratio: number; kind: "calories" | "protein" }) {
  return (
    <div className="discover-pick-meter">
      <div className="discover-pick-meter-head">
        <span>{label}</span>
        <span className="mono">{value}</span>
      </div>
      <div className="discover-pick-meter-track">
        {/* A CSSOM write, not an inline style attribute: CSP-safe. */}
        <div className={`discover-pick-meter-fill is-${kind}`} style={{ transform: `scaleX(${ratio})` }} />
      </div>
    </div>
  );
}

function PickCard({ entry, ctx, now, onNext }: { entry: Ranked; ctx: FitContext; now: Date; onNext: (() => void) | null }) {
  const dt = useDT();
  const { recipe } = entry;
  // ctx.remaining is set: there is no pick without it.
  const rem = ctx.remaining as NonNullable<FitContext["remaining"]>;
  const iconKey = iconKeyFor(recipe.icon);
  const imageUrl = wikimediaThumb(recipe.image_url, DETAIL_IMAGE_WIDTH);
  const placeholderClass = "discover-pick-img discover-card-image-placeholder";
  // How much of what is left today this one plate uses. The bar stops at
  // full; the label carries the real numbers.
  const proteinLeft = Math.max(rem.protein, 0);
  const proteinRatio = proteinLeft > 0 ? clamp01(recipe.protein / proteinLeft) : 1;

  return (
    // The CTA is the keyboard's way in; a tap anywhere on the card is a
    // convenience for the same thing.
    // biome-ignore lint/a11y/useKeyWithClickEvents: the card's CTA button carries the keyboard path
    <article className="discover-pick-card" data-recipe-id={recipe.id} onClick={() => openRecipe(recipe)}>
      {imageUrl ? (
        <Photo key={imageUrl} src={imageUrl} className="discover-pick-img" placeholderClass={placeholderClass} iconKey={iconKey} lazy={false} />
      ) : (
        <ArtPlaceholder className={placeholderClass} iconKey={iconKey} />
      )}
      <div className="discover-pick-scrim" aria-hidden="true" />
      <div className="discover-pick-body">
        <p className="discover-pick-eyebrow">
          <SparkIcon />
          <span>{dt(EYEBROW_KEY[mealSlot(now)])}</span>
          {onNext ? (
            <button
              type="button"
              className="discover-pick-next"
              aria-label={dt("discover.pickNextAria")}
              onClick={(event) => {
                event.stopPropagation();
                onNext();
              }}
            >
              <span>{dt("discover.pickNext")}</span>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ) : null}
        </p>
        <h3 className="discover-pick-name">{recipe.name}</h3>
        <p className="discover-pick-reason">{reasonText(dt, fitReason(entry, ctx))}</p>
        <p className="discover-pick-facts mono">{dt("discover.recipeMeta", { calories: Math.round(recipe.calories), minutes: recipe.prep_minutes })}</p>
        <div className="discover-pick-meters">
          <PickMeter
            kind="calories"
            label={dt("discover.macroCalories")}
            value={dt("discover.pickBudgetCalories", { used: Math.round(recipe.calories), left: Math.round(rem.calories) })}
            ratio={clamp01(recipe.calories / rem.calories)}
          />
          <PickMeter
            kind="protein"
            label={dt("discover.macroProtein")}
            value={dt("discover.pickBudgetProtein", { used: Math.round(recipe.protein), left: Math.round(proteinLeft) })}
            ratio={proteinRatio}
          />
        </div>
        <button type="button" className="btn btn-primary btn-block discover-pick-cta">
          {dt("discover.pickCta")}
        </button>
      </div>
    </article>
  );
}

function GoalMet() {
  const dt = useDT();
  return (
    <div className="discover-pick-met">
      <span className="discover-pick-met-icon">
        <SparkIcon />
      </span>
      <div>
        <p className="discover-pick-met-title">{dt("discover.pickGoalMetTitle")}</p>
        <p className="discover-pick-met-body">{dt("discover.pickGoalMetBody")}</p>
      </div>
    </div>
  );
}

export function FitPicks() {
  const dt = useDT();
  const { fit: ctx } = useDiscover();
  const recipes = useCatalog();
  // The "Next" position, kept only while the ranking it was counted in
  // holds: a log that reorders the candidates starts over at the best one.
  const [cycle, setCycle] = useState({ key: "", index: 0 });

  const now = new Date();
  const rem = ctx.remaining;
  // Spent calories need no catalog: the "you're there" card says so either
  // way. Otherwise nothing shows until both the context and the catalog are in.
  const picks = rem && rem.calories > 0 && recipes ? picksFor(recipes, ctx, now) : null;
  const state = !rem ? "none" : rem.calories <= 0 ? "met" : (picks?.state ?? "none");
  const candidates = picks?.candidates ?? [];
  const rankingKey = candidates.map((x) => x.recipe.id).join("|");
  const index = cycle.key === rankingKey ? cycle.index % Math.max(candidates.length, 1) : 0;
  const hero = state === "picks" ? (candidates[index] ?? null) : null;
  // The rail shows even when no recipe is eligible to headline (desserts).
  const rail = picks ? railFor(picks.ranked, hero?.recipe.id ?? null) : [];

  const next = candidates.length > 1 ? () => setCycle({ key: rankingKey, index: (index + 1) % candidates.length }) : null;

  return (
    <>
      <section className="discover-pick" id="discover-pick" hidden={state === "none"} aria-live="polite">
        {state === "met" ? <GoalMet /> : hero ? <PickCard entry={hero} ctx={ctx} now={now} onNext={next} /> : null}
      </section>

      <div className="discover-recommended" id="discover-recommended" hidden={!rail.length}>
        <p className="progress-group-label">
          <SparkIcon className="group-label-icon" />
          <span>{dt("discover.moreThatFitLabel")}</span>
        </p>
        <div className="discover-recommended-strip" id="discover-recommended-strip">
          {rail.map((entry) => (
            <DiscoverCard
              key={entry.recipe.id}
              imageUrl={wikimediaThumb(entry.recipe.image_url, CARD_IMAGE_WIDTH)}
              iconKey={iconKeyFor(entry.recipe.icon)}
              name={entry.recipe.name}
              meta={reasonText(dt, fitReason(entry, ctx))}
              badge={dt("discover.kcalBadge", { calories: Math.round(entry.recipe.calories) })}
              onClick={() => openRecipe(entry.recipe)}
            />
          ))}
        </div>
      </div>
    </>
  );
}
