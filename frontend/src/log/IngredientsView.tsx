// The shared ingredient editor's view (was the template strings of
// js/ingredientsList.js), mounted wherever a meal is created or edited: the
// scan review, manual entry and editing a log or a saved meal, a custom
// food, and Discover's recipe portion. The state and the arithmetic are
// ingredientsModel.ts; this only renders it, with the same classes,
// data-idx attributes and ARIA as before, so style.css and the callers'
// delegated listeners need nothing new.
//
// A single ingredient (most manual logs) renders flat: no card, no name
// field (the sheet's own name field names it), no duplicate or remove. Only
// a second row turns every row into a card with its own name and actions,
// which keeps the common case reading as a plain form rather than a
// builder. With `showTrust`, those cards are folded trust cards instead: a
// provenance glyph, name, weight, a protein/carbs/fats bar and calories,
// opening on a tap to the same fields.
//
// Number fields keep their own text while typed into, and only take a new
// value when the model's number differs from what the text means: "12."
// stays "12." (it is 12), and a weight set by a chip or rescaled by the
// other field replaces the text. That is what the legacy editor got by
// never writing to the input being typed in.
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { roundTo1 } from "../../js/nutritionMath.js";
import { useT } from "../i18n";
import { type IngredientsModel, type Ingredient, type MacroField, type Row, scaleRatio } from "./ingredientsModel";
import { isPresetActive, presetsFor, syncPortionScrollHints } from "./portionPresets";

type T = ReturnType<typeof useT>;

export interface EditorOptions {
  /** "Scale from label": manual entry only, the one sheet with no seeded
   *  baseline to rescale from. Elsewhere it would be a second, conflicting
   *  way to do what a weight edit already does. */
  enableScaleTool?: boolean;
  /** Folded trust cards once there are two or more rows. */
  showTrust?: boolean;
}

interface FieldDef {
  key: "weight_g" | MacroField;
  labelKey: "field.weight" | "field.calories" | "field.protein" | "field.carbs" | "field.fats" | "field.fiber";
  step: string;
  min: string;
  max: string;
  inputMode: "numeric" | "decimal";
  pattern?: string;
  unit: string;
}

// The maxima mirror backend/models.py::IngredientItem (calories 20000,
// macros 2000, fiber 500), except weight, tightened to 3000 g client-side:
// a mistyped extra digit there is what turns into an absurd row, and no
// single ingredient weighs anywhere near the backend's 10000. The unit sits
// inside each input's right edge, next to the number it qualifies, so the
// translated label above it (which ellipsises first on a 320 px phone)
// never has to carry it.
const WEIGHT: FieldDef = { key: "weight_g", labelKey: "field.weight", step: "1", min: "0", max: "3000", inputMode: "numeric", pattern: "[0-9]*", unit: "g" };
const MACROS: FieldDef[] = [
  { key: "calories", labelKey: "field.calories", step: "1", min: "0", max: "20000", inputMode: "numeric", pattern: "[0-9]*", unit: "kcal" },
  { key: "protein", labelKey: "field.protein", step: "0.1", min: "0", max: "2000", inputMode: "decimal", unit: "g" },
  { key: "carbs", labelKey: "field.carbs", step: "0.1", min: "0", max: "2000", inputMode: "decimal", unit: "g" },
  { key: "fats", labelKey: "field.fats", step: "0.1", min: "0", max: "2000", inputMode: "decimal", unit: "g" },
  { key: "fiber", labelKey: "field.fiber", step: "0.1", min: "0", max: "500", inputMode: "decimal", unit: "g" },
];

const GLYPH_VERIFIED = `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l7 3v6c0 4.6-3 8.5-7 9.7-4-1.2-7-5.1-7-9.7V6l7-3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 12l2 2 4-4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const GLYPH_ESTIMATE = `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
const GLYPH_MANUAL = `<svg viewBox="0 0 24 24" fill="none"><path d="M4 20l1-4L15 6l3 3L8 19l-4 1z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
// "Your label": a bookmark, deliberately not another shield. It outranks
// Verified (the user read this exact package; USDA is a category average),
// so it needs its own shape rather than reading as a variant of it.
const GLYPH_CUSTOM = `<svg viewBox="0 0 24 24" fill="none"><path d="M6.5 3.5h11a1.5 1.5 0 011.5 1.5v15.2a.6.6 0 01-.93.5L12 16.4l-6.07 4.3a.6.6 0 01-.93-.5V5a1.5 1.5 0 011.5-1.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.2 9.3l1.9 1.9 3.7-3.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const VERIFIED_SOURCES = new Set(["usda", "openfoodfacts", "user_stated"]);

interface Trust {
  cls: "custom" | "verified" | "estimate" | "manual";
  svg: string;
  title: string;
  /** Null for the untagged tier: a hand-added row has nothing to claim, and
   *  labelling it would be noise on the most common row in the app. */
  sourceLabel: string | null;
}

// Four tiers, by how far the number can be trusted: the user's own saved
// label (custom_foods), a confident database match or a figure typed into a
// description (verified), the model's recall (estimate), and untagged
// (manual: never says "guessed", because it was not).
function trustOf(ing: Ingredient, t: T): Trust {
  const source = ing.macro_source;
  if (source === "user_custom") {
    const label = t("scan.trustYourLabel");
    return { cls: "custom", svg: GLYPH_CUSTOM, title: label, sourceLabel: label };
  }
  if (source && VERIFIED_SOURCES.has(source)) {
    const label = t("scan.verifiedBadge");
    return { cls: "verified", svg: GLYPH_VERIFIED, title: label, sourceLabel: label };
  }
  if (source === "ai_estimate") {
    const label = t("scan.trustEstimate");
    return { cls: "estimate", svg: GLYPH_ESTIMATE, title: label, sourceLabel: label };
  }
  return { cls: "manual", svg: GLYPH_MANUAL, title: t("scan.trustManual"), sourceLabel: null };
}

function Svg({ className, svg, title }: { className: string; svg: string; title?: string }) {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: constant glyphs defined in this file
  return <span className={className} title={title} aria-hidden={title ? undefined : true} dangerouslySetInnerHTML={{ __html: svg }} />;
}

// The provenance chip next to a row's name. Nothing for the untagged tier,
// so a hand-typed entry looks as plain as ever. The claim is the element's
// aria-label, because its visible text is the first thing to go on a narrow
// phone (style.css drops it below ~430 px, leaving the glyph).
function ProvenanceChip({ ing, t }: { ing: Ingredient; t: T }) {
  const trust = trustOf(ing, t);
  if (!trust.sourceLabel) return null;
  return (
    <span className={`provenance-chip provenance-${trust.cls}`} title={trust.title} role="img" aria-label={trust.sourceLabel}>
      <Svg className="provenance-chip-glyph" svg={trust.svg} />
      <span className="provenance-chip-text" aria-hidden="true">
        {trust.sourceLabel}
      </span>
    </span>
  );
}

/** A number field that keeps its own text while typed into; see the header.
 *  A resting "0" clears on focus, and an empty field reads "0" again when
 *  left, without touching the number (which was 0 all along). */
function NumberInput({
  idx,
  def,
  field,
  value,
  emptyWhenZero = false,
  className,
  placeholder,
  onValue,
}: {
  idx: number;
  def: Pick<FieldDef, "step" | "min" | "max" | "inputMode" | "pattern">;
  field: string;
  value: number;
  emptyWhenZero?: boolean;
  className: string;
  placeholder?: string;
  onValue: (n: number, text: string) => void;
}) {
  const [text, setText] = useState(() => (emptyWhenZero && !value ? "" : String(value)));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    if ((Number(text) || 0) !== value) setText(String(value));
  }
  return (
    <input
      type="number"
      className={className}
      data-idx={idx}
      data-field={field}
      step={def.step}
      min={def.min}
      max={def.max}
      inputMode={def.inputMode}
      pattern={def.pattern}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onValue(Number(e.target.value) || 0, e.target.value);
      }}
      onFocus={() => {
        if (text === "0") setText("");
      }}
      onBlur={() => {
        if (text.trim() === "") setText("0");
      }}
    />
  );
}

// Household measures ("1 palm", "1 fist") set the weight directly, because
// grams are not the unit anyone perceives a portion in. Tapping the lit chip
// clears the weight, so a mistap is undone where it happened.
function PortionChips({ model, idx, ing, t }: { model: IngredientsModel; idx: number; ing: Ingredient; t: T }) {
  const presets = presetsFor(ing.food_name);
  if (!presets.length) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a fieldset of form controls
    <div className="portion-chips" role="group" aria-label={t("portion.groupLabel")}>
      <span className="portion-chips-hint">{t("portion.hint")}</span>
      <div className="portion-chips-scroller">
        <div className="portion-chips-row">
          {presets.map((p, i) => {
            const active = isPresetActive(p, ing.weight_g);
            return (
              <button
                // By position, not by preset: when the name changes, the
                // specific measures arrive IN FRONT of the ones shown, and an
                // inserted node would make the browser re-snap the row to the
                // chip it was resting on (scroll-snap keeps its target across
                // a layout change), scrolling it to its end and hiding the new
                // chips off the left edge. Reused nodes just change content.
                // biome-ignore lint/suspicious/noArrayIndexKey: deliberate, see above
                key={i}
                type="button"
                className={`portion-chip${active ? " is-active" : ""}`}
                data-idx={idx}
                data-portion-grams={p.grams}
                aria-pressed={active}
                onClick={() => model.setWeight(idx, active ? 0 : p.grams)}
              >
                <Svg className="portion-chip-icon" svg={p.icon} />
                <span className="portion-chip-text">
                  <span className="portion-chip-label">{t(p.labelKey)}</span>
                  <span className="portion-chip-grams">{p.grams}g</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ScaleSection({ model, idx, row, t, container }: { model: IngredientsModel; idx: number; row: Row; t: T; container: () => Element | null }) {
  const open = Boolean(row.scale);
  const { ref, actual, ratio } = scaleRatio(row);
  const toggle = () => {
    // Rendered now, inside the tap, so the focus below can open a phone's
    // keyboard (iOS only does that from within the gesture).
    flushSync(() => model.toggleScale(idx));
    if (model.getSnapshot().rows[idx]?.scale) {
      container()?.querySelector<HTMLInputElement>(`.ingredient-row[data-idx="${idx}"] .ingredient-scale-ref`)?.focus();
    }
  };
  return (
    <>
      <button type="button" className={`ingredient-scale-toggle${open ? " active" : ""}`} data-idx={idx} aria-pressed={open} onClick={toggle}>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M11.3 3.5H6a2.5 2.5 0 00-2.5 2.5v5.3c0 .53.21 1.04.59 1.41l8.3 8.3a2 2 0 002.82 0l5.3-5.3a2 2 0 000-2.82l-8.3-8.3a2 2 0 00-1.41-.59z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="8" cy="8" r="1.4" fill="currentColor" />
        </svg>
        <span>{t("ingredients.scaleToggle")}</span>
      </button>
      {open ? (
        <div className="ingredient-scale-panel">
          <div className="ingredient-scale-inputs">
            <label className="ingredient-scale-field">
              <span>{t("ingredients.scaleRefLabel")}</span>
              <div className="ingredient-scale-field-row">
                <NumberInput
                  idx={idx}
                  field="reference_weight"
                  def={{ step: "1", min: "1", max: "10000", inputMode: "numeric", pattern: "[0-9]*" }}
                  value={ref}
                  emptyWhenZero
                  placeholder="100"
                  className="ingredient-input ingredient-scale-ref"
                  onValue={(_n, text) => model.setReferenceWeight(idx, text)}
                />
                <span className="ingredient-scale-unit">g</span>
              </div>
            </label>
            <span className="ingredient-scale-arrow" aria-hidden="true">
              →
            </span>
            <label className="ingredient-scale-field">
              <span>{t("ingredients.scaleActualLabel")}</span>
              <div className="ingredient-scale-field-row">
                <NumberInput
                  idx={idx}
                  field="weight_g"
                  def={WEIGHT}
                  value={actual}
                  emptyWhenZero
                  placeholder="0"
                  className="ingredient-input ingredient-scale-actual"
                  onValue={(n) => model.setWeight(idx, n)}
                />
                <span className="ingredient-scale-unit">g</span>
              </div>
            </label>
          </div>
          <p className={`ingredient-scale-status${ratio === null ? " is-hint" : ""}`}>
            {ratio === null
              ? t("ingredients.scaleHint")
              : t("ingredients.scaleApplied", { ratio: roundTo1(ratio), ref, actual })}
          </p>
        </div>
      ) : null}
    </>
  );
}

// Weight leads the row, at input size, with the measures under it; the
// derived macros follow in the grid. That order is the data flow: every
// other field rescales from the weight. Each macro field's class tints its
// label with that macro's colour, which survives the truncation text does
// not when four identical boxes sit two to a row.
function FieldGrid(props: { model: IngredientsModel; idx: number; row: Row; t: T; scaleTool: boolean; container: () => Element | null }) {
  const { model, idx, row, t, scaleTool } = props;
  return (
    <>
      {scaleTool ? <ScaleSection {...props} /> : null}
      <div className="ingredient-weight-primary">
        <label className="ingredient-field ingredient-field-weight">
          <span>{t(WEIGHT.labelKey)}</span>
          <div className="ingredient-weight-input-row">
            <NumberInput
              idx={idx}
              field="weight_g"
              def={WEIGHT}
              value={row.ing.weight_g}
              className="ingredient-input ingredient-input-weight"
              onValue={(n) => model.setWeight(idx, n)}
            />
            <span className="ingredient-weight-unit" aria-hidden="true">
              g
            </span>
          </div>
        </label>
        <PortionChips model={model} idx={idx} ing={row.ing} t={t} />
      </div>
      <div className="ingredient-row-fields">
        {MACROS.map((f) => (
          <label key={f.key} className={`ingredient-field ingredient-field-${f.key}`}>
            <span>{t(f.labelKey)}</span>
            <div className="ingredient-field-input-row">
              <NumberInput
                idx={idx}
                field={f.key}
                def={f}
                value={row.ing[f.key as MacroField]}
                className="ingredient-input"
                onValue={(n) => model.setMacro(idx, f.key as MacroField, n)}
              />
              <span className="ingredient-field-unit" aria-hidden="true">
                {f.unit}
              </span>
            </div>
          </label>
        ))}
      </div>
    </>
  );
}

// The name and its actions. The two buttons are grouped so the narrow-phone
// split is explicit (.ingredient-row-head in style.css): the actions and the
// glyph never shrink, the badge's text ellipsises, the name takes the rest.
function RowHead({ model, idx, ing, t }: { model: IngredientsModel; idx: number; ing: Ingredient; t: T }) {
  return (
    <div className="ingredient-row-head">
      <input
        type="text"
        className="ingredient-name"
        data-idx={idx}
        maxLength={100}
        placeholder={t("ingredients.namePlaceholder")}
        value={ing.food_name}
        onChange={(e) => model.setName(idx, e.target.value)}
      />
      <ProvenanceChip ing={ing} t={t} />
      <div className="ingredient-row-head-actions">
        <button type="button" className="ingredient-duplicate" data-idx={idx} aria-label={t("ingredients.duplicateAriaLabel")} onClick={() => model.duplicate(idx)}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="8" y="8" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.6" />
            <path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
        <button type="button" className="ingredient-remove" data-idx={idx} aria-label={t("ingredients.removeAriaLabel")} onClick={() => model.remove(idx)}>
          ×
        </button>
      </div>
    </div>
  );
}

const grow = (n: number): CSSProperties => ({ flexGrow: Math.max(Number(n) || 0, 0) });

// A folded trust card. Toggling it only flips `expanded` (the CSS collapses
// .trust-row-detail off that class), so no other card re-renders or replays
// its entrance animation, which is what once made a tap feel slow.
function TrustRow(props: { model: IngredientsModel; idx: number; row: Row; t: T; scaleTool: boolean; container: () => Element | null }) {
  const { model, idx, row, t } = props;
  const ing = row.ing;
  const trust = trustOf(ing, t);
  const name = ing.food_name.trim() || t("ingredients.unnamed");
  return (
    <div className={`ingredient-row trust-row${row.expanded ? " expanded" : ""}`} data-idx={idx}>
      <button type="button" className="trust-row-summary" data-idx={idx} aria-expanded={row.expanded} onClick={() => model.toggleExpanded(idx)}>
        <Svg className={`trust-glyph ${trust.cls}`} svg={trust.svg} title={trust.title} />
        <span className="trust-mid">
          <span className="trust-name">{name}</span>
          <span className="trust-weight">{trust.sourceLabel ? `${ing.weight_g}g · ${trust.sourceLabel}` : `${ing.weight_g}g`}</span>
          <span className="trust-bar" data-idx={idx}>
            <span className="trust-bar-protein" style={grow(ing.protein)} />
            <span className="trust-bar-carbs" style={grow(ing.carbs)} />
            <span className="trust-bar-fats" style={grow(ing.fats)} />
          </span>
        </span>
        <span className="trust-cal">{Math.round(Number(ing.calories) || 0)}</span>
        <svg className="trust-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="trust-row-detail">
        <div className="trust-row-detail-inner">
          <RowHead model={model} idx={idx} ing={ing} t={t} />
          <FieldGrid {...props} />
        </div>
      </div>
    </div>
  );
}

function useEditor(model: IngredientsModel) {
  return useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
}

/** The rows. Rendered straight into the caller's list element (`container`),
 *  which it reads for focus and for the chip scrollers' measurements. */
export function IngredientRows({ model, container, enableScaleTool = false, showTrust = false }: EditorOptions & { model: IngredientsModel; container: () => Element | null }) {
  const t = useT();
  const { rows } = useEditor(model);
  const flat = rows.length === 1;
  const cards = showTrust && !flat;

  // The chip scrollers' edge fades are measured (portionPresets.ts), and the
  // measurement goes stale whenever either box changes width: the scroller
  // when the sheet opens or a card expands, the track when the chips change
  // with the name or the language, or the web fonts land and every chip
  // grows. Both are observed, re-pointed after every render; the observer's
  // first callback doubles as the post-render sync.
  const observer = useRef<ResizeObserver | null>(null);
  useLayoutEffect(() => {
    const root = container();
    if (!root || typeof ResizeObserver === "undefined") return;
    observer.current ??= new ResizeObserver(() => syncPortionScrollHints(root));
    const ro = observer.current;
    ro.disconnect();
    for (const node of root.querySelectorAll(".portion-chips-scroller, .portion-chips-row")) ro.observe(node);
  });
  useEffect(() => {
    const root = container();
    // `scroll` does not bubble: one capturing listener covers every row.
    const onScroll = (e: Event) => {
      const scroller = (e.target as Element).closest?.(".portion-chips-scroller");
      if (scroller) syncPortionScrollHints(scroller.parentElement ?? root);
    };
    root?.addEventListener("scroll", onScroll, true);
    return () => {
      root?.removeEventListener("scroll", onScroll, true);
      observer.current?.disconnect();
    };
  }, [container]);

  return (
    <>
      {rows.map((row, idx) => {
        const props = { model, idx, row, t, scaleTool: enableScaleTool, container };
        if (cards) return <TrustRow key={row.key} {...props} />;
        let head: ReactNode = null;
        if (!flat) head = <RowHead model={model} idx={idx} ing={row.ing} t={t} />;
        else if (trustOf(row.ing, t).sourceLabel) {
          // A flat row has no head, but still deserves its provenance: it is
          // by far the most common row in the app.
          head = (
            <div className="ingredient-flat-provenance">
              <ProvenanceChip ing={row.ing} t={t} />
            </div>
          );
        }
        return (
          <div key={row.key} className={`ingredient-row${flat ? " ingredient-row-flat" : ""}`} data-idx={idx}>
            {head}
            <FieldGrid {...props} />
          </div>
        );
      })}
    </>
  );
}

/** The totals strip (calories, the three macros, fiber, weight). */
export function IngredientTotals({ model }: { model: IngredientsModel }) {
  const t = useT();
  useEditor(model);
  const agg = model.liveAggregate();
  return (
    <>
      <span className="ingredient-total-chip chip-calories">
        {agg.calories} {t("field.calories")}
      </span>
      <span className="ingredient-total-chip chip-protein">
        {agg.protein}g {t("dashboard.macroAbbrProtein")}
      </span>
      <span className="ingredient-total-chip chip-carbs">
        {agg.carbs}g {t("dashboard.macroAbbrCarbs")}
      </span>
      <span className="ingredient-total-chip chip-fats">
        {agg.fats}g {t("dashboard.macroAbbrFats")}
      </span>
      <span className="ingredient-total-chip chip-fiber">
        {agg.fiber}g {t("dashboard.fiber")}
      </span>
      <span className="ingredient-total-chip chip-weight">{agg.weight_g}g</span>
    </>
  );
}

/** Adds a row from a button outside the list, and puts the cursor in its
 *  name, rendered first and inside the tap so a phone opens its keyboard.
 *  It is also where the first row grows its own name field. */
export function addRowAndFocus(model: IngredientsModel, container: Element | null): void {
  flushSync(() => model.add());
  const last = model.getSnapshot().rows.length - 1;
  container?.querySelector<HTMLInputElement>(`.ingredient-row[data-idx="${last}"] .ingredient-name`)?.focus();
}

/** The legacy mount (js/app.js, js/scan.js): the rows into `listEl`, the
 *  totals portalled into `totalsEl`, the add button wired. */
export function LegacyEditor({
  model,
  listEl,
  totalsEl,
  addBtnEl,
  ...options
}: EditorOptions & { model: IngredientsModel; listEl: Element; totalsEl: Element | null; addBtnEl: Element | null }) {
  const container = useRef(() => listEl).current;
  useEffect(() => {
    if (!addBtnEl) return;
    const onAdd = () => addRowAndFocus(model, listEl);
    addBtnEl.addEventListener("click", onAdd);
    return () => addBtnEl.removeEventListener("click", onAdd);
  }, [model, listEl, addBtnEl]);
  return (
    <>
      <IngredientRows model={model} container={container} {...options} />
      {totalsEl ? createPortal(<IngredientTotals model={model} />, totalsEl) : null}
    </>
  );
}
