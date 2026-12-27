// The Milestones card, its trophy shelf and the badge sheet.
import { InfoIcon, SparkIcon } from "../components/icons";
import { type AnimationEvent, type CSSProperties, type KeyboardEvent, memo, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { fireConfetti } from "../lib/confetti";
import { getLocale, translate } from "../i18n/runtime";
import { showToast } from "../components/toast";
import { vibrate } from "../lib/haptics";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { ThingArt } from "../coach/WardrobePanel";
import { getWardrobe, thingFor } from "../coach/wardrobe";
import { shellHost } from "../shell/shellHost";
import { openCardInfo } from "./cardInfo";
import { usePT } from "./i18n";
import { evaluateMilestones, MILESTONE_TIER_ICONS, type MilestoneState, milestoneFor, shelfOrder } from "./milestonesMath";
import { closeMilestone, getMilestones, openMilestone, shelfEntered, useMilestones } from "./milestonesStore";

/** A badge's copy, by its definition key. Not in the typed core keys because
 *  the keys are data (MILESTONE_DEFINITIONS); callers re-render on a
 *  language change through usePT(), which every user of this calls. */
const milestoneText = (key: string) => translate(`milestones.${key}`);

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const Badge = memo(function Badge({
  state,
  index,
  closest,
  justEarned,
  entering,
}: {
  state: MilestoneState;
  index: number;
  closest: boolean;
  justEarned: boolean;
  entering: boolean;
}) {
  const t = usePT();
  const { def, earned, frac, shown } = state;
  const name = milestoneText(def.key);
  const status = earned ? t("milestones.earned") : `${t("milestones.notYetEarned")} — ${shown}/${def.target}`;
  return (
    // A div, not a <button>: the badge's styles are written for one, and it
    // carries the role, the tab stop and the keys a button would.
    // biome-ignore lint/a11y/useSemanticElements: see above
    <div
      className={cx(
        "milestone-badge",
        earned && "earned",
        !earned && frac > 0.001 && "has-progress",
        closest && "is-closest",
        justEarned && "just-earned",
        entering && "entering",
      )}
      data-key={def.key}
      data-tier={def.tier}
      style={{ "--i": index, "--progress": frac.toFixed(3) } as CSSProperties}
      role="button"
      tabIndex={0}
      aria-label={`${name}, ${status}`}
    >
      <span className="milestone-badge-medallion">
        <span className="milestone-badge-icon" aria-hidden="true">
          {def.icon}
        </span>
      </span>
      <span className="milestone-badge-label">{name}</span>
      {closest ? (
        <span className="milestone-badge-progress mono" aria-hidden="true">
          {shown}/{def.target}
        </span>
      ) : null}
    </div>
  );
});

// 3D tilt. Mouse and pen follow the pointer; touch gets one fixed "pressed"
// tilt for the length of the touch, because following a finger would mean
// cancelling touchmove and breaking the page's vertical scroll under it.
const TILT_MAX_DEG = 9;

function resetTilt(card: HTMLElement) {
  card.style.transform = "";
  card.classList.remove("tilting");
}

function badgeOf(event: { target: EventTarget | null }): HTMLElement | null {
  return event.target instanceof Element ? event.target.closest<HTMLElement>(".milestone-badge") : null;
}

// .milestone-badge.entering's animation: how long each takes, and how far apart.
const ENTER_MS = 500;
const ENTER_STEP_MS = 45;

function Shelf() {
  const { stats, entering, justEarned, celebration } = useMilestones();
  const t = usePT();
  const states = useMemo(() => (stats ? evaluateMilestones(stats) : null), [stats]);
  const order = useMemo(() => (states ? shelfOrder(states) : null), [states]);
  const listRef = useRef<HTMLDivElement>(null);
  const activeCard = useRef<HTMLElement | null>(null);

  // The unlock moment: once per real locked → earned change (never for what
  // the first shelf after sign-in already holds), from the badge itself.
  const celebrated = useRef(celebration);
  useLayoutEffect(() => {
    if (celebration === celebrated.current) return;
    celebrated.current = celebration;
    const keys = getMilestones().justEarned;
    if (!keys.length) return;
    vibrate([20, 60, 20]);
    showToast(t("milestones.unlockedToast", { name: milestoneText(keys[0] as string) }), "success", null, { waitTurn: true });
    for (const key of keys) {
      const badge = listRef.current?.querySelector(`.milestone-badge[data-key="${key}"]`);
      if (badge) fireConfetti(badge);
    }
  }, [celebration, t]);

  // Counted from its first badge, by a timer: leaving the tab midway cancels
  // the animations, and none of them would end.
  const entrance = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(entrance.current), []);
  const onAnimationStart = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.animationName !== "milestone-enter" || entrance.current) return;
    const badges = event.currentTarget.querySelectorAll(".milestone-badge").length;
    entrance.current = setTimeout(() => {
      entrance.current = undefined; // the next account has its own
      shelfEntered();
    }, badges * ENTER_STEP_MS + ENTER_MS);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
    const card = badgeOf(event);
    if (card !== activeCard.current) {
      if (activeCard.current) resetTilt(activeCard.current);
      activeCard.current = card;
    }
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    card.classList.add("tilting");
    card.style.transform = `perspective(700px) rotateX(${(-py * TILT_MAX_DEG).toFixed(2)}deg) rotateY(${(px * TILT_MAX_DEG).toFixed(2)}deg) scale3d(1.04, 1.04, 1.04)`;
  };
  const onPointerLeave = () => {
    if (activeCard.current) resetTilt(activeCard.current);
    activeCard.current = null;
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    const card = badgeOf(event);
    if (!card) return;
    card.classList.add("tilting");
    card.style.transform = "perspective(700px) rotateX(-6deg) rotateY(6deg) scale3d(1.05, 1.05, 1.05)";
  };
  const releaseTouch = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    const card = badgeOf(event);
    if (card) resetTilt(card);
  };
  const open = (event: { target: EventTarget | null }) => {
    const key = badgeOf(event)?.dataset.key;
    if (key) openMilestone(key);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!badgeOf(event)) return;
    event.preventDefault();
    open(event);
  };

  let index = 0;
  const badge = (state: MilestoneState, closest: boolean) => (
    <Badge
      key={state.def.key}
      state={state}
      index={index++}
      closest={closest}
      justEarned={justEarned.includes(state.def.key)}
      entering={entering}
    />
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: delegates for the badges, which are the buttons
    <div
      id="milestones-groups"
      className="milestone-shelf"
      ref={listRef}
      onClick={open}
      onKeyDown={onKeyDown}
      onAnimationStart={onAnimationStart}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      onPointerDown={onPointerDown}
      onPointerUp={releaseTouch}
      onPointerCancel={releaseTouch}
    >
      {order ? (
        <>
          {order.closest.map((s) => badge(s, true))}
          {order.closest.length && (order.earned.length || order.rest.length) ? (
            <span className="milestone-shelf-divider" aria-hidden="true" />
          ) : null}
          {order.earned.map((s) => badge(s, false))}
          {order.rest.map((s) => badge(s, false))}
        </>
      ) : null}
    </div>
  );
}

export function MilestonesCard() {
  const pt = usePT();
  const { consistency } = useMilestones();
  return (
    <section
      className="glass-strong progress-card progress-milestones"
      data-accent="achievements"
      id="milestones-card"
      aria-labelledby="milestones-card-title"
    >
      <div className="section-heading">
        <span className="card-icon-badge" data-accent="achievements" aria-hidden="true">
          <SparkIcon />
        </span>
        <span className="progress-card-header-content">
          <span className="progress-card-header-title" id="milestones-card-title">
            {pt("milestones.title")}
          </span>
          <span className="progress-card-stat progress-card-stat-pill mono" id="consistency-score-stat">
            {consistency === null ? "" : pt("progress.consistencyScore", { score: consistency })}
          </span>
        </span>
        <div className="progress-card-header-actions">
          <button
            type="button"
            className="card-info-btn"
            data-info-key="achievements"
            aria-label={pt("milestones.sectionInfoAria")}
            onClick={() => openCardInfo("achievements")}
          >
            <InfoIcon />
          </button>
        </div>
      </div>
      <Shelf />
    </section>
  );
}

export function MilestoneSheet() {
  const t = useT();
  const pt = usePT();
  const { stats, detailKey, detailOpen } = useMilestones();
  const state = stats && detailKey ? milestoneFor(stats, detailKey) : null;
  const name = state ? milestoneText(state.def.key) : "";
  const tier = state?.def.tier;
  const gift = state && thingFor(state.def.key);
  return (
    <Sheet id="milestone-detail-sheet" open={detailOpen && !!state} onClose={closeMilestone} label={name} sheetClassName="sheet glass milestone-detail-sheet">
      <div className={cx("milestone-detail-icon", state?.earned && "earned")} id="milestone-detail-icon" data-tier={tier} aria-hidden="true">
        {state?.def.icon}
      </div>
      <span className="milestone-detail-tier" id="milestone-detail-tier" data-tier={tier}>
        {tier ? `${MILESTONE_TIER_ICONS[tier]} ${milestoneText(`tier${tier[0]?.toUpperCase()}${tier.slice(1)}`)}` : ""}
      </span>
      <h2 id="milestone-detail-title">{name}</h2>
      <span className={cx("milestone-detail-status", state?.earned && "earned")} id="milestone-detail-status">
        {state ? (state.earned ? pt("milestones.earned") : pt("milestones.notYetEarned")) : ""}
      </span>
      <p className="milestone-detail-desc" id="milestone-detail-desc">
        {state ? milestoneText(`${state.def.key}Desc`) : ""}
      </p>
      <div className="milestone-detail-progress">
        <div className="milestone-detail-progress-track">
          <div
            className="milestone-detail-progress-fill"
            id="milestone-detail-progress-fill"
            style={{ transform: `scaleX(${state ? state.shown / state.def.target : 0})` }}
          />
        </div>
        <span className="milestone-detail-progress-label mono" id="milestone-detail-progress-label">
          {state ? `${state.shown.toLocaleString(getLocale())} / ${state.def.target.toLocaleString(getLocale())}` : ""}
        </span>
      </div>
      {gift && (
        <div className="milestone-gift" id="milestone-gift">
          <ThingArt id={gift.id} />
          <span>{pt("wardrobe.gets", { thing: translate(`wardrobe.things.${gift.id}`) })}</span>
          {(state.earned || getWardrobe().owned.includes(gift.id)) && (
            <button
              type="button"
              className="milestone-gift-dress"
              onClick={() => {
                closeMilestone();
                shellHost.openCoach("wardrobe");
              }}
            >
              {pt("wardrobe.dress")}
            </button>
          )}
        </div>
      )}
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
    </Sheet>
  );
}
