// The dashboard's water card and the sheet it opens.
// What they show and do is water.ts.
//
// The classes that make the glass move (bump, pour, disturbed…) are water.ts's
// alone: every className here is constant, and has-water/at-target are set by
// hand, so a re-render can never cut an animation short.
import { type FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { getLocale } from "../i18n/runtime";
import { animateNumber } from "../components/motion";
import { showToast } from "../components/toast";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { useRowEntrance } from "../progress/useRowEntrance";
import {
  addWater,
  deleteWater,
  getWater,
  isWaterSheetOpen,
  glassFor,
  MAX_WATER_ENTRY_ML,
  QUICK_AMOUNTS,
  refreshWater,
  setWaterSheet,
  subscribeWater,
  WATER_GLASS_ML,
} from "./water";

const ENTRANCE_BUDGET = 6;
const DROP = "M12 3s7 7.5 7 12a7 7 0 11-14 0c0-4.5 7-12 7-12z";
const useWater = () => useSyncExternalStore(subscribeWater, getWater);

const Drop = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d={DROP} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

const SIX = [0, 1, 2, 3, 4, 5];

function Glass() {
  const { total_ml, target_ml } = useWater();
  const visual = useRef<HTMLDivElement>(null);
  const capsule = useRef<HTMLDivElement>(null);
  const liquid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const glass = glassFor(total_ml, target_ml);
    visual.current?.classList.toggle("at-target", total_ml > target_ml);
    const c = capsule.current;
    c?.classList.toggle("has-water", total_ml > 0);
    c?.style.setProperty("--surface-y", `${glass.surfaceY}px`);
    c?.style.setProperty("--drop-fall-distance", `${glass.fall}px`);
    c?.style.setProperty("--wave-reach", `${glass.waveReach}px`);
    if (liquid.current) liquid.current.style.height = `${glass.fill}%`;
  }, [total_ml, target_ml]);

  return (
    <div className="water-visual" id="water-visual" ref={visual}>
      <div className="water-capsule" id="water-capsule" ref={capsule}>
        <div className="water-liquid" id="water-liquid" ref={liquid}>
          <div className="water-wave water-wave-back" id="water-wave-back" aria-hidden="true" />
          <div className="water-wave water-wave-front" id="water-wave-front" aria-hidden="true" />
        </div>
        <div className="water-bubbles" aria-hidden="true">
          {SIX.map((i) => (
            <span key={i} className="water-bubble" />
          ))}
        </div>
        <div className="water-splash" id="water-splash" />
        <div className="water-splash-crown" id="water-splash-crown" aria-hidden="true">
          {SIX.map((i) => (
            <span key={i} className="crown-drop" />
          ))}
        </div>
        <div className="water-droplet" id="water-droplet" aria-hidden="true" />
      </div>
      <div className="water-puddle water-puddle-left" aria-hidden="true" />
      <div className="water-puddle water-puddle-right" aria-hidden="true" />
    </div>
  );
}

export function WaterCard() {
  const t = useT();
  const { total_ml, target_ml } = useWater();
  const open = useSyncExternalStore(subscribeWater, isWaterSheetOpen);
  // Counts up to the new total; its text is animateNumber's from then on.
  useEffect(() => animateNumber("water-current", total_ml), [total_ml]);

  return (
    <>
      <section className="water-card glass">
        <Glass />
        <div className="water-info">
          <p className="eyebrow">{t("dashboard.water")}</p>
          <p className="mono water-figure">
            <span id="water-current">0</span>
            <span className="dim">
              /<span id="water-target">{target_ml.toLocaleString(getLocale())}</span> ml
            </span>
          </p>
          <div className="water-actions-row">
            <button type="button" id="water-add-btn" className="btn btn-water" onClick={() => addWater(WATER_GLASS_ML)}>
              + {WATER_GLASS_ML} ml
            </button>
            <button
              type="button"
              id="water-manage-btn"
              className="btn btn-water btn-water-ghost"
              onClick={() => {
                setWaterSheet(true);
                void refreshWater();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <span>{t("dashboard.waterCustom")}</span>
            </button>
          </div>
        </div>
      </section>
      <Sheet id="water-sheet" open={open} onClose={() => setWaterSheet(false)} title={t("water.title")}>
        <CustomAmount />
        <div className="quick-amounts" id="water-quick-amounts">
          {QUICK_AMOUNTS.map((ml) => (
            <button key={ml} type="button" className="quick-amount-btn" data-amount={ml} onClick={() => addWater(ml)}>
              {ml} ml
            </button>
          ))}
        </div>
        <div className="section-heading">
          <h2>{t("water.todaysEntries")}</h2>
        </div>
        <Entries />
        <SheetClose className="btn btn-ghost-sm sheet-close">{t("water.close")}</SheetClose>
      </Sheet>
    </>
  );
}

function CustomAmount() {
  const t = useT();
  // Left to the browser: src/lib/numberInputs.ts clamps every number field to its min and max
  // as it is typed in.
  const field = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = field.current;
    if (!input) return;
    const amount = Math.round(Number(input.value));
    if (!amount || amount <= 0) return showToast(t("toast.enterAmountGreaterThanZero"), "error");
    if (amount > MAX_WATER_ENTRY_ML) return showToast(t("toast.maxAmountPerEntry", { max: MAX_WATER_ENTRY_ML.toLocaleString(getLocale()) }), "error");
    input.value = "";
    void addWater(amount);
  };
  return (
    <form id="water-custom-form" className="water-custom-form" onSubmit={submit}>
      <input
        ref={field}
        type="number"
        id="water-custom-amount"
        min={1}
        max={MAX_WATER_ENTRY_ML}
        step={1}
        inputMode="numeric"
        placeholder={t("water.customPlaceholder")}
        aria-label={t("water.customAriaLabel")}
      />
      <button type="submit" className="btn btn-primary">
        {t("water.addBtn")}
      </button>
    </form>
  );
}

function Entries() {
  const t = useT();
  const { entries } = useWater();
  const ids = useMemo(() => entries.map((e) => e.id), [entries]);
  const { animating, done } = useRowEntrance(ids, ENTRANCE_BUDGET);
  return (
    <ul id="water-entries-list" className="log-list">
      <li className="empty-state" id="water-entries-empty" hidden={entries.length > 0}>
        <span className="empty-state-icon" aria-hidden="true">
          <Drop />
        </span>
        <span>{t("water.empty")}</span>
      </li>
      {entries.map((entry) => (
        <li
          key={entry.id}
          data-id={entry.id}
          className={`log-item${entry._pending ? " log-item-pending" : ""}${animating.has(entry.id) ? " is-inserted" : ""}`}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) done(entry.id);
          }}
        >
          <div className="log-item-icon water-item-icon">
            <Drop />
          </div>
          <div className="log-item-body">
            <div className="log-item-name">
              {Math.round(entry.amount_ml).toLocaleString(getLocale())} ml
              {entry._pending ? (
                <span className="pending-sync-dot" role="img" aria-label={t("sync.pendingLabel")} title={t("sync.pendingLabel")} />
              ) : null}
            </div>
            <div className="log-item-meta">
              {new Date(entry.logged_at).toLocaleTimeString(getLocale(), { hour: "numeric", minute: "2-digit" })}
            </div>
          </div>
          <div className="log-item-actions">
            <button type="button" data-action="delete-water" aria-label={t("common.delete")} onClick={() => deleteWater(entry.id)}>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a1 1 0 001 1h6a1 1 0 001-1V7"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
