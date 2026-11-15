// Shared per-ingredient breakdown editor — mounted identically wherever a
// meal is created or edited (AI scan/describe/barcode result review in
// scan.js, manual entry / edit log / edit saved meal / new saved meal in
// app.js, and the "log a suggested recipe" portion editor in discover.js).
// Pure DOM + pure functions, no framework, following the same
// dependency-free pattern as nutritionMath.js.
//
// The aggregate (top-level weight/calories/protein/carbs/fats/fiber) is
// ALWAYS the computed sum of the ingredient rows — never an independently
// editable field — so there's never an ambiguity about which number is
// authoritative. This mirrors exactly how the backend finalizes an AI scan
// response (see gemini_service.py::_finalize_ingredients).
import { caloriesFromMacros, roundTo1, scaleMacrosByWeight } from "./nutritionMath.js";
import { t } from "./i18n.js";
import { isPresetActive, renderPortionChips, syncPortionScrollHints } from "./portionPresets.js";
import { escapeHtml } from "./ui.js";

// Phase 3 hardening — the frontend half of "one malformed ingredient
// shouldn't break the whole result" (the backend half lives in
// gemini_service.py's _resolve_ingredient_tolerant, which now drops a
// malformed ingredient before it's ever sent here, so in practice this is a
// backstop, not the primary defense). Coerces every field to a guaranteed-
// safe primitive regardless of what the source object actually contains —
// a genuinely unexpected shape (a stray null/number where a string was
// expected, an ingredient row that's a non-object) degrades to a blank-ish
// but renderable row instead of throwing when a render function later does
// something like `food_name.trim()`. Rounded here, unlike protein/carbs/
// fats below (which keep 1-decimal precision) — calories are always a whole
// number end-to-end, matching the top-level meal circle UI.
function sanitizeIngredient(source) {
  const safe = source && typeof source === "object" ? source : {};
  return {
    food_name: typeof safe.food_name === "string" ? safe.food_name : "",
    weight_g: Number(safe.weight_g) || 0,
    calories: Math.round(Number(safe.calories) || 0),
    protein: Number(safe.protein) || 0,
    carbs: Number(safe.carbs) || 0,
    fats: Number(safe.fats) || 0,
    fiber: Number(safe.fiber) || 0,
    sugar: Number(safe.sugar) || 0,
    sodium: Number(safe.sodium) || 0,
    // "usda"/"openfoodfacts"/"ai_estimate"/"user_stated", or null for "not
    // tagged" (see trustGlyphInfo below) — never guessed from a bad type.
    macro_source: typeof safe.macro_source === "string" ? safe.macro_source : null,
  };
}

// Every entry always has >= 1 ingredient — a plain single-food log is just a
// one-row list. Wraps a flat {food_name, weight_g, calories, protein, carbs,
// fats, fiber} result (an AI scan with no ingredients array, a legacy log/
// saved meal from before this feature, etc.) into that shape.
export function asImplicitIngredient(source) {
  return sanitizeIngredient(source);
}

function blankIngredient() {
  return { food_name: "", weight_g: 0, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, sugar: 0, sodium: 0 };
}

export function computeAggregate(ingredients) {
  const sum = (field, rounder) =>
    rounder(ingredients.reduce((total, i) => total + (Number(i[field]) || 0), 0));
  return {
    weight_g: sum("weight_g", roundTo1),
    calories: sum("calories", Math.round),
    protein: sum("protein", roundTo1),
    carbs: sum("carbs", roundTo1),
    fats: sum("fats", roundTo1),
    fiber: sum("fiber", roundTo1),
    // Not shown in the ingredient rows or the default totals chip strip below
    // (that grid is already dense on mobile) — summed here so callers (see
    // onTotalsChange) can surface them in their own separate "more nutrients"
    // detail view instead, per the same "don't clutter the macro row"
    // principle the dashboard follows.
    sugar: sum("sugar", roundTo1),
    sodium: sum("sodium", Math.round),
  };
}

// max values mirror this app's own backend bounds for a single ingredient
// (backend/models.py::IngredientItem — weight_g le=10000, calories le=20000,
// protein/carbs/fats le=2000, fiber le=500), except weight_g which is
// additionally tightened to 3000g client-side: that field is what a mistyped
// extra digit (e.g. "100000") turns into an absurd flex-row width, and no
// realistic single ingredient weighs anywhere near even 3000g, let alone the
// full backend ceiling. inputmode/pattern steer mobile keyboards to numeric
// entry and, for the integer fields, block a decimal-point keyboard key that
// step="1" would reject anyway.
//
// weight_g is deliberately FIRST here and is additionally pulled out of the
// grid by renderFieldGrid below into its own full-width primary field. It is
// the one number in this form the user is genuinely better placed to know
// than the backend is (portion mass is not recoverable from a photograph —
// see portionPresets.js's own header), and every other field on the row
// rescales from it. Sitting as one of six equal boxes made the single most
// correction-worthy value look like the least important one. FIELD_DEFS keeps
// it as a member so the input attributes, the value-sync loop in the change
// handler, and the scale tool's mirrored input all continue to read from one
// definition.
//
// `unit` is the suffix pinned inside each input's right edge, and it is what
// lets the i18n labels these fields read from drop the parenthesised unit
// they used to carry ("Proteine (g)" -> "Proteine"). That is not cosmetic on
// a 320px phone: the unit was riding on the END of a translated label, i.e.
// exactly the character run that ellipsises away first in a two-column grid,
// so the field most likely to lose its unit was the one with the longest
// name ("Carbohidrați (g)"). Pinned inside the input it cannot truncate,
// it sits next to the number it actually qualifies, and it buys the label
// back the width it was spending to say the same thing.
//
// Those five `field.*` strings are read nowhere else (field.calories is,
// but it never carried a unit), so shortening them touched nothing outside
// this grid. Weight declares its unit here for completeness only —
// renderFieldGrid pulls that field out of the grid entirely and it renders
// its own suffix (see .ingredient-weight-unit).
const FIELD_DEFS = [
  { key: "weight_g", labelKey: "field.weight", step: "1", min: "0", max: "3000", inputmode: "numeric", pattern: "[0-9]*", unit: "g" },
  { key: "calories", labelKey: "field.calories", step: "1", min: "0", max: "20000", inputmode: "numeric", pattern: "[0-9]*", unit: "kcal" },
  { key: "protein", labelKey: "field.protein", step: "0.1", min: "0", max: "2000", inputmode: "decimal", unit: "g" },
  { key: "carbs", labelKey: "field.carbs", step: "0.1", min: "0", max: "2000", inputmode: "decimal", unit: "g" },
  { key: "fats", labelKey: "field.fats", step: "0.1", min: "0", max: "2000", inputmode: "decimal", unit: "g" },
  { key: "fiber", labelKey: "field.fiber", step: "0.1", min: "0", max: "500", inputmode: "decimal", unit: "g" },
];

// Same tag glyph the old (removed) label-mode toggle used — kept for visual
// continuity, it's the one icon in this file's history that's already been
// vetted against the app's palette for "this row has label-style scaling
// available" at a glance.
const SCALE_ICON = `<svg viewBox="0 0 24 24" fill="none"><path d="M11.3 3.5H6a2.5 2.5 0 00-2.5 2.5v5.3c0 .53.21 1.04.59 1.41l8.3 8.3a2 2 0 002.82 0l5.3-5.3a2 2 0 000-2.82l-8.3-8.3a2 2 0 00-1.41-.59z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/></svg>`;

// Trust glyphs (scan.js's Bento review only, gated by the `showTrust` option
// below) — visualize `macro_source`, a field the backend already computes
// per ingredient (usda/openfoodfacts/user_stated = a real database match,
// ai_estimate = the model's own recall, null/undefined = not tagged at all,
// e.g. a manually-added or duplicated row) and that scan.js's own
// macroSourceConfidence already reads for the confidence badge — this is
// the same trust ordering, just made visible per row instead of folded into
// one aggregate word. Every other mount site (manual entry, the recipe
// portion editor) never sets `showTrust`, so this never runs there.
const VERIFIED_SOURCES = new Set(["usda", "openfoodfacts", "user_stated"]);
const TRUST_GLYPH_VERIFIED = `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l7 3v6c0 4.6-3 8.5-7 9.7-4-1.2-7-5.1-7-9.7V6l7-3z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 12l2 2 4-4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const TRUST_GLYPH_ESTIMATE = `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
const TRUST_GLYPH_MANUAL = `<svg viewBox="0 0 24 24" fill="none"><path d="M4 20l1-4L15 6l3 3L8 19l-4 1z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
// "Your label" — a bookmark/label tag, deliberately NOT another shield or
// checkmark: this tier outranks Verified (the user read the actual package;
// USDA is an averaged reference for a category), so it needs its own shape
// rather than reading as a variant of the database badge.
const TRUST_GLYPH_CUSTOM = `<svg viewBox="0 0 24 24" fill="none"><path d="M6.5 3.5h11a1.5 1.5 0 011.5 1.5v15.2a.6.6 0 01-.93.5L12 16.4l-6.07 4.3a.6.6 0 01-.93-.5V5a1.5 1.5 0 011.5-1.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.2 9.3l1.9 1.9 3.7-3.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// Four tiers, ordered by how much the number can actually be trusted:
//
//   user_custom .. the user read this exact product's own label and saved it
//                  (backend: public.custom_foods). Outranks everything —
//                  it is the only source describing THIS product rather
//                  than a category average or a guess.
//   verified ..... a confident USDA / Open Food Facts match, or a figure the
//                  user typed straight into a description ("300 kcal").
//   estimate ..... the model's own recall, reached only when both databases
//                  missed. Honest about being a guess.
//   manual ....... untagged: a hand-added row, a duplicated row, or a
//                  barcode-attached item. Never says "guessed", because it
//                  isn't — it just carries no provenance.
//
// `sourceLabel` is intentionally null for the manual tier: an untagged row
// has nothing meaningful to claim, and labelling it would be noise on the
// most common row in the app.
function trustGlyphInfo(ing) {
  const source = ing.macro_source;
  if (source === "user_custom") {
    const label = t("scan.trustYourLabel");
    return { cls: "custom", svg: TRUST_GLYPH_CUSTOM, title: label, sourceLabel: label };
  }
  if (source && VERIFIED_SOURCES.has(source)) {
    const label = t("scan.verifiedBadge");
    return { cls: "verified", svg: TRUST_GLYPH_VERIFIED, title: label, sourceLabel: label };
  }
  if (source === "ai_estimate") {
    const label = t("scan.trustEstimate");
    return { cls: "estimate", svg: TRUST_GLYPH_ESTIMATE, title: label, sourceLabel: label };
  }
  return { cls: "manual", svg: TRUST_GLYPH_MANUAL, title: t("scan.trustManual"), sourceLabel: null };
}

// The provenance chip rendered next to an ingredient's own name, in the row
// head (renderRowHead below) — so it shows in a flat single-ingredient row
// and inside an expanded trust card alike, not only in the collapsed trust
// summary the chip's own glyph already appears in.
//
// Returns "" for the untagged tier on purpose. A badge on every row would
// make the common case (manual entry) noisier without telling the user
// anything, and would dilute the two badges that DO carry a claim.
// `aria-label` carries the whole claim rather than leaving it to the visible
// text, because that text is the first thing to go when space runs out: it
// ellipsises as the row head shrinks and is dropped entirely below ~430px
// (see .provenance-chip-text in style.css), leaving a glyph-only pill. The
// glyph alone is enough for a sighted user who has met the badge before — a
// screen reader has no such memory, so the label is stated on the element
// itself and the glyph is hidden from the tree. `title` stays for the
// pointer tooltip on desktop.
function provenanceChip(ing) {
  const glyph = trustGlyphInfo(ing);
  if (!glyph.sourceLabel) return "";
  return `<span class="provenance-chip provenance-${glyph.cls}" title="${escapeHtml(glyph.title)}"
                role="img" aria-label="${escapeHtml(glyph.sourceLabel)}">
      <span class="provenance-chip-glyph" aria-hidden="true">${glyph.svg}</span>
      <span class="provenance-chip-text" aria-hidden="true">${escapeHtml(glyph.sourceLabel)}</span>
    </span>`;
}

// Creates a self-contained editor bound to a list container + (optional)
// totals strip container. Callers only ever need setIngredients() (to seed
// from an AI/barcode result, an existing log, or a blank new entry) and
// getIngredients() (to read the current rows back out at submit time) — all
// row add/remove/edit/rescale/re-render logic lives here so every mount site
// behaves identically.
// enableScaleTool gates the "Scale from label" mini-calculator (see
// renderScaleSection/applyScale below). It only belongs in the purely manual
// entry flow: the AI scan/describe/barcode review sheet (scan.js) and the
// recipe portion editor (discover.js) already auto-rescale macros
// proportionally from their own AI/recipe baseline whenever weight_g
// changes (see the plain `originals`-based rescale further down in the
// input listener), so a second, conflicting scaling tool there would be
// redundant at best and confusing at worst. Defaults to off; only app.js's
// manual-entry mount opts in.
// showTrust gates the Bento "trust card" row treatment (a collapsed
// glyph+weight+mini-bar summary, expanding to the exact same name/macro
// fields on tap) — see trustGlyphInfo's own comment above. Only meaningful
// once ingredients.length > 1 (a single-ingredient result stays the
// existing flat field grid, unchanged); only scan.js's mount opts in.
export function createIngredientsEditor({ listEl, totalsEl, addBtnEl, onTotalsChange, enableScaleTool = false, showTrust = false }) {
  let ingredients = [blankIngredient()];
  // Parallel array: the snapshot each row had when it was first seeded (from
  // an AI/barcode/saved source), or last had its weight scaled from — lets a
  // plain weight edit auto-rescale the rest of that row proportionally (e.g.
  // "I actually ate 250g of what the AI scanned, not 200g"). A brand new
  // manually-added row has no known per-gram density to scale from, so its
  // slot here is null and weight edits on it are accepted as-is with no
  // auto-rescale. Ignored for a row whose "Scale from label" tool is open
  // (see scaleTool below) — that tool drives the rescale instead, from its
  // own basis, while it's active.
  let originals = [null];
  // Parallel array: null when row idx's "Scale from label" mini-tool is
  // collapsed. When open: { basis, referenceWeight }. `basis` is a one-time
  // snapshot — {calories, protein, carbs, fats, fiber, sugar, sodium} — of
  // this row's fields taken the instant the tool was opened, i.e. "the
  // label's own numbers, at referenceWeight grams". `referenceWeight` is
  // whatever the user has typed into the tool's own "Label says" field.
  // Every time referenceWeight or this row's weight_g changes while the tool
  // is open, applyScale() below recomputes calories/protein/carbs/fats/
  // fiber/sugar/sodium as basis*ratio and writes the result straight into
  // the SAME fields the plain grid shows and getIngredients() reads — there
  // is no second "resolve at read time" step the way the old per-100g
  // checkbox mode had, so nothing about what's on screen can ever diverge
  // from what gets submitted.
  let scaleTool = [null];
  // Parallel array: whether row idx's trust card is expanded to its editable
  // detail (showTrust mode only — see renderTrustRow below). A freshly
  // added or duplicated row starts expanded (there's something to type into
  // right away); a freshly seeded row from an AI/barcode result starts
  // collapsed, matching scaleTool's own "nothing to scale from until asked"
  // default.
  let trustExpanded = [false];
  // One observer for the whole editor, re-pointed at the current rows after
  // every render by observeChipScrollers() below. Guarded rather than
  // assumed: this module is also loaded in older WebViews where
  // ResizeObserver may be absent, and a missing edge fade is a cosmetic
  // loss, never a broken editor.
  const chipResizeObserver =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => syncPortionScrollHints(listEl));

  function renderTotals() {
    const agg = computeAggregate(ingredients);
    if (totalsEl) {
      totalsEl.innerHTML = `
        <span class="ingredient-total-chip chip-calories">${agg.calories} ${t("field.calories")}</span>
        <span class="ingredient-total-chip chip-protein">${agg.protein}g ${t("dashboard.macroAbbrProtein")}</span>
        <span class="ingredient-total-chip chip-carbs">${agg.carbs}g ${t("dashboard.macroAbbrCarbs")}</span>
        <span class="ingredient-total-chip chip-fats">${agg.fats}g ${t("dashboard.macroAbbrFats")}</span>
        <span class="ingredient-total-chip chip-fiber">${agg.fiber}g ${t("dashboard.fiber")}</span>
        <span class="ingredient-total-chip chip-weight">${agg.weight_g}g</span>
      `;
    }
    // Lets a caller (scan.js's "More nutrients" section) stay in sync with
    // sugar/sodium live, without this module needing to know anything about
    // where/how those are displayed.
    onTotalsChange?.(agg);
  }

  // Recomputes row idx's calories/protein/carbs/fats/fiber/sugar/sodium from
  // its scale-tool basis at the current ratio (actual weight ÷ reference
  // weight) and writes the results directly into that row's own visible
  // inputs — the one place this tool ever touches those fields. A ratio that
  // isn't resolvable yet (reference weight not typed, or weight_g still 0)
  // leaves the fields exactly as they are: still showing whatever the user
  // last typed, never a guessed or blanked value.
  function applyScale(idx, row) {
    const tool = scaleTool[idx];
    if (!tool) return;
    const ref = Number(tool.referenceWeight) || 0;
    const actual = Number(ingredients[idx].weight_g) || 0;
    if (ref > 0 && actual > 0) {
      const ratio = actual / ref;
      const b = tool.basis;
      ingredients[idx] = {
        ...ingredients[idx],
        calories: Math.round(b.calories * ratio),
        protein: roundTo1(b.protein * ratio),
        carbs: roundTo1(b.carbs * ratio),
        fats: roundTo1(b.fats * ratio),
        fiber: roundTo1(b.fiber * ratio),
        sugar: roundTo1(b.sugar * ratio),
        sodium: Math.round(b.sodium * ratio),
      };
      FIELD_DEFS.forEach((f) => {
        if (f.key === "weight_g") return;
        const fieldInput = row?.querySelector(`.ingredient-input[data-field="${f.key}"]`);
        if (fieldInput) fieldInput.value = ingredients[idx][f.key];
      });
    }
    updateScaleStatus(idx, row, ref, actual);
    renderTotals();
  }

  // Surgical update of the panel's one line of live feedback — either the
  // resolved "×N, from Xg to Yg" readout or, before both weights are known,
  // a plain instruction. Never a full re-render, so it can run on every
  // keystroke in either weight field without disturbing focus.
  function updateScaleStatus(_idx, row, ref, actual) {
    const statusEl = row?.querySelector(".ingredient-scale-status");
    if (!statusEl) return;
    if (ref > 0 && actual > 0) {
      statusEl.textContent = t("ingredients.scaleApplied", { ratio: roundTo1(actual / ref), ref, actual });
      statusEl.classList.remove("is-hint");
    } else {
      statusEl.textContent = t("ingredients.scaleHint");
      statusEl.classList.add("is-hint");
    }
  }

  // The "Scale from label" toggle + (when open) its panel, rendered above
  // the plain field grid. Collapsed by default on every row — a user who
  // just wants to type final numbers never sees this at all, per the brief's
  // "no friction for direct typers" requirement.
  function renderScaleSection(idx) {
    if (!enableScaleTool) return "";
    const tool = scaleTool[idx];
    const ing = ingredients[idx];
    const toggle = `
      <button type="button" class="ingredient-scale-toggle${tool ? " active" : ""}" data-idx="${idx}"
              aria-pressed="${tool ? "true" : "false"}">
        ${SCALE_ICON}<span>${t("ingredients.scaleToggle")}</span>
      </button>`;
    if (!tool) return toggle;
    const ref = Number(tool.referenceWeight) || 0;
    const actual = Number(ing.weight_g) || 0;
    const hasRatio = ref > 0 && actual > 0;
    return `
      ${toggle}
      <div class="ingredient-scale-panel">
        <div class="ingredient-scale-inputs">
          <label class="ingredient-scale-field">
            <span>${t("ingredients.scaleRefLabel")}</span>
            <div class="ingredient-scale-field-row">
              <input type="number" class="ingredient-input ingredient-scale-ref" data-idx="${idx}" data-field="reference_weight"
                     step="1" min="1" max="10000" inputmode="numeric" pattern="[0-9]*" placeholder="100"
                     value="${tool.referenceWeight || ""}" />
              <span class="ingredient-scale-unit">g</span>
            </div>
          </label>
          <span class="ingredient-scale-arrow" aria-hidden="true">→</span>
          <label class="ingredient-scale-field">
            <span>${t("ingredients.scaleActualLabel")}</span>
            <div class="ingredient-scale-field-row">
              <input type="number" class="ingredient-input ingredient-scale-actual" data-idx="${idx}" data-field="weight_g"
                     step="1" min="0" max="3000" inputmode="numeric" pattern="[0-9]*" placeholder="0"
                     value="${actual || ""}" />
              <span class="ingredient-scale-unit">g</span>
            </div>
          </label>
        </div>
        <p class="ingredient-scale-status${hasRatio ? "" : " is-hint"}">${
          hasRatio ? t("ingredients.scaleApplied", { ratio: roundTo1(actual / ref), ref, actual }) : t("ingredients.scaleHint")
        }</p>
      </div>`;
  }

  function fieldInputHtml(idx, f, value, extraClass = "") {
    return `<input type="number" class="ingredient-input${extraClass ? " " + extraClass : ""}"
                   data-idx="${idx}" data-field="${f.key}"
                   step="${f.step}" min="${f.min}" max="${f.max}" inputmode="${f.inputmode}"
                   ${f.pattern ? `pattern="${f.pattern}"` : ""} value="${value}" />`;
  }

  // Weight leads the row on its own, at input size, with the household-measure
  // chips directly under it; the four derived macros follow in the grid. The
  // ordering encodes the actual data flow — weight is the input the rest is
  // computed from (see the weight_g branch of the change handler, which
  // rescales every other field off it) — rather than presenting all six as
  // peers the user is equally expected to hand-verify.
  //
  // Each macro field carries its own `ingredient-field-<key>` class purely so
  // style.css can tint that field's label with the macro colour the rest of
  // the app already uses for it (the totals chips above this list, the
  // dashboard rings). At two columns on a phone, the label is the only thing
  // distinguishing four visually identical number boxes, and a translated
  // label that has ellipsised to "Carbohid…" distinguishes them poorly —
  // colour survives the truncation that text does not.
  function renderFieldGrid(idx) {
    const ing = ingredients[idx];
    const weightDef = FIELD_DEFS.find((f) => f.key === "weight_g");
    const macroDefs = FIELD_DEFS.filter((f) => f.key !== "weight_g");
    return `
      ${renderScaleSection(idx)}
      <div class="ingredient-weight-primary">
        <label class="ingredient-field ingredient-field-weight">
          <span>${t(weightDef.labelKey)}</span>
          <div class="ingredient-weight-input-row">
            ${fieldInputHtml(idx, weightDef, ing.weight_g, "ingredient-input-weight")}
            <span class="ingredient-weight-unit" aria-hidden="true">g</span>
          </div>
        </label>
        ${renderPortionChips(idx, ing.food_name, ing.weight_g)}
      </div>
      <div class="ingredient-row-fields">
        ${macroDefs
          .map(
            (f) => `
          <label class="ingredient-field ingredient-field-${f.key}">
            <span>${t(f.labelKey)}</span>
            <div class="ingredient-field-input-row">
              ${fieldInputHtml(idx, f, ing[f.key])}
              <span class="ingredient-field-unit" aria-hidden="true">${f.unit}</span>
            </div>
          </label>`
          )
          .join("")}
      </div>
    `;
  }

  // A single-ingredient entry (the overwhelming majority of manual logs) is
  // the default and renders completely flat — no card border/background, no
  // per-ingredient name field (the caller's own top-level food-name field
  // already names it — see app.js/scan.js syncing that into this sole row's
  // food_name at submit time), no duplicate/remove icons. It's only once a
  // second ingredient exists — "+ Add ingredient", or an AI/barcode scan
  // that genuinely found multiple foods — that every row switches to the
  // full bordered-card treatment with its own name/duplicate/remove, since a
  // real composite meal needs those. This is what keeps the common case
  // reading as a plain simple form instead of a "builder".
  // The name/duplicate/remove row — shown above the field grid whenever a
  // row isn't the lone-ingredient flat case (see renderRows' own isFlat
  // check), and reused as-is inside a trust card's expanded detail below,
  // so editing an AI scan's ingredients stays exactly as capable as it
  // always was, just behind a tap in that one mode.
  //
  // The two icon buttons are wrapped in their own group rather than sitting
  // as loose siblings of the name input. Four peer flex children — a
  // stretchy input, a nowrap badge, and two fixed 32px circles — had no
  // stable answer for "what gives way first" on a narrow phone: the badge
  // and the buttons were both unshrinkable, so the input absorbed the entire
  // deficit and, once it hit its own content floor, the row simply ran past
  // the card's edge. Grouping the actions makes the split explicit — the
  // action group and the glyph never shrink, the badge's text ellipsises,
  // the input takes the rest — which is what the CSS can then actually
  // enforce (see .ingredient-row-head in style.css).
  function renderRowHead(idx) {
    const ing = ingredients[idx];
    return `
      <div class="ingredient-row-head">
        <input type="text" class="ingredient-name" data-idx="${idx}" maxlength="100"
               placeholder="${t("ingredients.namePlaceholder")}" value="${escapeHtml(ing.food_name)}" />
        ${provenanceChip(ing)}
        <div class="ingredient-row-head-actions">
          <button type="button" class="ingredient-duplicate" data-idx="${idx}"
                  aria-label="${t("ingredients.duplicateAriaLabel")}">
            <svg viewBox="0 0 24 24" fill="none"><rect x="8" y="8" width="12" height="12" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" stroke="currentColor" stroke-width="1.6"/></svg>
          </button>
          <button type="button" class="ingredient-remove" data-idx="${idx}"
                  aria-label="${t("ingredients.removeAriaLabel")}">&times;</button>
        </div>
      </div>`;
  }

  // Collapsed-by-default trust card (showTrust mode, ingredients.length > 1
  // only — see trustGlyphInfo's own comment): a glyph reading macro_source,
  // the name/weight/source label, a P/C/F mini bar (painted by
  // paintTrustBars below — flex-grow can't be set from a template string,
  // see that function's own comment), and calories. Tapping the summary
  // expands the exact same name+field grid a plain row already renders.
  function renderTrustRow(idx) {
    const ing = ingredients[idx];
    const expanded = !!trustExpanded[idx];
    const glyph = trustGlyphInfo(ing);
    const name = ing.food_name.trim() || t("ingredients.unnamed");
    const weightLabel = glyph.sourceLabel ? `${ing.weight_g}g · ${glyph.sourceLabel}` : `${ing.weight_g}g`;
    return `
      <div class="ingredient-row trust-row${expanded ? " expanded" : ""}" data-idx="${idx}">
        <button type="button" class="trust-row-summary" data-idx="${idx}" aria-expanded="${expanded}">
          <span class="trust-glyph ${glyph.cls}" title="${glyph.title}">${glyph.svg}</span>
          <span class="trust-mid">
            <span class="trust-name">${escapeHtml(name)}</span>
            <span class="trust-weight">${weightLabel}</span>
            <span class="trust-bar" data-idx="${idx}">
              <span class="trust-bar-protein"></span><span class="trust-bar-carbs"></span><span class="trust-bar-fats"></span>
            </span>
          </span>
          <span class="trust-cal">${Math.round(Number(ing.calories) || 0)}</span>
          <svg class="trust-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <div class="trust-row-detail">
          <div class="trust-row-detail-inner">
            ${renderRowHead(idx)}
            ${renderFieldGrid(idx)}
          </div>
        </div>
      </div>`;
  }

  // A trust row's P/C/F mini bar is 3 flex segments whose width has to be
  // proportional to that ingredient's own protein/carbs/fats grams — not
  // expressible in the template strings above (this app's own convention is
  // no inline style="" attribute in markup, see style.css's .skeleton-block
  // comment), so it's painted here in a follow-up DOM pass instead, the same
  // way js/ui.js's renderDashboard sets the calorie ring's stroke-dashoffset
  // directly on the element rather than templating it.
  function paintTrustBarSegments(idx) {
    const bar = listEl.querySelector(`.trust-bar[data-idx="${idx}"]`);
    if (!bar) return;
    const ing = ingredients[idx];
    const [proteinSeg, carbsSeg, fatsSeg] = bar.children;
    proteinSeg.style.flexGrow = String(Math.max(Number(ing.protein) || 0, 0));
    carbsSeg.style.flexGrow = String(Math.max(Number(ing.carbs) || 0, 0));
    fatsSeg.style.flexGrow = String(Math.max(Number(ing.fats) || 0, 0));
  }
  function paintTrustBars() {
    ingredients.forEach((_ing, idx) => paintTrustBarSegments(idx));
  }

  // A collapsed trust card's summary line (name/weight/kcal/mini-bar) stays
  // visible even while its own detail is expanded for editing (see
  // renderTrustRow) — without this, typing a new weight/macro value in the
  // expanded fields would leave the still-visible summary above it showing
  // stale numbers until the next full renderRows(). Called from the input
  // listener below for exactly the row being edited; a no-op outside
  // showTrust mode.
  function syncTrustRowSummary(idx, row) {
    if (!showTrust || !row) return;
    const ing = ingredients[idx];
    const glyph = trustGlyphInfo(ing);
    const nameEl = row.querySelector(".trust-name");
    if (nameEl) nameEl.textContent = ing.food_name.trim() || t("ingredients.unnamed");
    const weightEl = row.querySelector(".trust-weight");
    if (weightEl) weightEl.textContent = glyph.sourceLabel ? `${ing.weight_g}g · ${glyph.sourceLabel}` : `${ing.weight_g}g`;
    const calEl = row.querySelector(".trust-cal");
    if (calEl) calEl.textContent = Math.round(Number(ing.calories) || 0);
    paintTrustBarSegments(idx);
  }

  function renderRows() {
    const isFlat = ingredients.length === 1;
    const useTrustCards = showTrust && !isFlat;
    listEl.innerHTML = ingredients
      .map((ing, idx) => {
        if (useTrustCards) return renderTrustRow(idx);
        // A flat row deliberately has no row head (no name field, no
        // duplicate/remove) — but it still deserves its provenance, and it
        // is by far the most common row in the app, so the chip is rendered
        // on its own instead. Empty string for the untagged tier, so a
        // hand-typed manual entry looks exactly as plain as it always did.
        const flatChip = isFlat ? provenanceChip(ing) : "";
        return `
      <div class="ingredient-row${isFlat ? " ingredient-row-flat" : ""}" data-idx="${idx}">
        ${isFlat ? (flatChip ? `<div class="ingredient-flat-provenance">${flatChip}</div>` : "") : renderRowHead(idx)}
        ${renderFieldGrid(idx)}
      </div>`;
      })
      .join("");
    renderTotals();
    if (useTrustCards) paintTrustBars();
    observeChipScrollers();
  }

  // The chip scrollers' edge fades are measured, not declared (see
  // portionPresets.js's syncPortionScrollHints), so something has to re-take
  // that measurement every time it can go stale — and the rows are rebuilt
  // wholesale by renderRows, so the observation has to be rebuilt with them.
  //
  // It observes BOTH boxes per row, and that pairing is the whole point:
  //   - the scroller is the viewport, and changes width when the sheet opens,
  //     the device rotates, or a trust card expands;
  //   - the track inside it is the content, and changes width when the chip
  //     set changes with the food name, when a language switch makes
  //     "1 lingură" wider than "1 tbsp", and — the case that actually caught
  //     this — when the web fonts finish loading and every chip silently
  //     grows. Measured on a fresh load at 320px: the row overflowed by 38px
  //     once Space Grotesk/JetBrains Mono had swapped in, and by nothing at
  //     all while the fallback metrics were still in use. A one-shot
  //     post-render measurement (even a double-rAF one) reliably ran in that
  //     earlier window and concluded the row fitted, so a genuinely
  //     scrollable row shipped with no hint on it.
  // Observing the list container alone would see neither: its own box is
  // unchanged by both.
  //
  // ResizeObserver delivers an initial callback on observe(), so this doubles
  // as the post-render sync — there is no separate first measurement to keep
  // in step with this one. Toggling the hint classes only changes a
  // mask-image, never a size, so this cannot feed itself.
  function observeChipScrollers() {
    if (!chipResizeObserver) return;
    chipResizeObserver.disconnect();
    listEl.querySelectorAll(".portion-chips-scroller, .portion-chips-row").forEach((node) => {
      chipResizeObserver.observe(node);
    });
  }

  // The one place a new weight for row `idx` is applied, shared by the weight
  // input itself and by the household-measure chips (see the click handler
  // below). `sourceInput` is the DOM node the user is actually typing into,
  // when there is one — it is left untouched so a mid-keystroke edit is never
  // fought, while the scale tool's mirrored "You ate" input (same data-field,
  // a second node while that panel is open) is synced to match. A chip click
  // passes null, so both weight inputs get written.
  function applyWeight(idx, value, row, sourceInput) {
    ingredients[idx].weight_g = value;
    row?.querySelectorAll('.ingredient-input[data-field="weight_g"]').forEach((node) => {
      if (node !== sourceInput) node.value = String(value);
    });

    if (scaleTool[idx]) {
      applyScale(idx, row);
    } else if (originals[idx]?.weight_g) {
      const scaled = scaleMacrosByWeight(originals[idx], value);
      ingredients[idx] = {
        ...ingredients[idx],
        weight_g: value,
        calories: scaled.calories,
        protein: scaled.protein,
        carbs: scaled.carbs,
        fats: scaled.fats,
        // Scale fiber like every other macro, full stop. This used to fall
        // back to estimateFiberFromCarbs() — a keyword guess off the food
        // name — whenever the original had no fiber, which quietly
        // fabricated a number the backend had deliberately refused to
        // invent: nutrition_db_service.lookup() OMITS fiber/sugar/sodium
        // when the winning source is silent on them, precisely so that
        // "unverified" stays distinguishable from "verified zero" (see that
        // function's own docstring). Guessing it back on the client, during
        // an unrelated weight edit, threw that distinction away and put a
        // made-up figure behind the same UI as a USDA-sourced one. Zero
        // scaled by any ratio is zero, which is the honest answer.
        fiber: scaled.fiber,
        sugar: scaled.sugar,
        sodium: scaled.sodium,
      };
      FIELD_DEFS.forEach((f) => {
        if (f.key === "weight_g") return;
        const fieldInput = row?.querySelector(`.ingredient-input[data-field="${f.key}"]`);
        if (fieldInput) fieldInput.value = ingredients[idx][f.key];
      });
    }

    syncPortionChips(idx, row);
    syncTrustRowSummary(idx, row);
    renderTotals();
  }

  // Repaints only the chips' pressed state for row `idx`. Deliberately not a
  // renderRows() call: a full re-render would blur the weight input the user
  // may still be typing in, and replay every trust row's entrance animation
  // (the same reason the trust-summary toggle below patches classes instead).
  function syncPortionChips(idx, row) {
    const grams = Number(ingredients[idx]?.weight_g) || 0;
    row?.querySelectorAll(".portion-chip").forEach((chip) => {
      // Reuses portionPresets' own tolerance rather than restating it, so
      // "which chip counts as applied" has exactly one definition.
      const active = isPresetActive({ grams: Number(chip.dataset.portionGrams) }, grams);
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", String(active));
    });
  }

  listEl.addEventListener("input", (e) => {
    const input = e.target.closest(".ingredient-input, .ingredient-name");
    if (!input) return;
    const idx = Number(input.dataset.idx);
    const row = listEl.querySelector(`.ingredient-row[data-idx="${idx}"]`);
    if (input.classList.contains("ingredient-name")) {
      ingredients[idx].food_name = input.value;
      syncTrustRowSummary(idx, row);
      return;
    }
    const field = input.dataset.field;
    const value = Number(input.value) || 0;

    // The scale-tool's own "Label says" field — never touches a macro field
    // itself, only feeds applyScale, which does.
    if (field === "reference_weight") {
      if (scaleTool[idx]) scaleTool[idx].referenceWeight = input.value;
      applyScale(idx, row);
      syncTrustRowSummary(idx, row);
      return;
    }

    // Weight — edited from either the main grid's own input or the scale
    // tool's mirrored "You ate" input (same data-field, two DOM nodes while
    // the tool is open; see renderScaleSection). Whichever one fired, sync
    // the other one to match (never touching the node that's actually being
    // typed into, so a mid-keystroke edit is never fought), then rescale:
    // from the scale-tool's basis if it's open, otherwise from `originals`
    // exactly as before.
    if (field === "weight_g") {
      applyWeight(idx, value, row, input);
      return;
    }

    // A direct hand-edit to calories/protein/carbs/fats/fiber while the
    // scale tool is open means the user is overriding its output — collapse
    // the tool now rather than silently clobbering that edit the next time
    // a weight field changes (applyScale would otherwise overwrite it from
    // the tool's now-stale basis).
    if (scaleTool[idx]) {
      scaleTool[idx] = null;
      row?.querySelector(".ingredient-scale-panel")?.remove();
      const toggleBtn = row?.querySelector(".ingredient-scale-toggle");
      toggleBtn?.classList.remove("active");
      toggleBtn?.setAttribute("aria-pressed", "false");
    }

    ingredients[idx][field] = value;
    // Reactive math: tweaking protein/carbs/fats recomputes THIS row's own
    // calories from the standard energy-density formula (see
    // nutritionMath.js's caloriesFromMacros), live — a user editing a macro
    // by hand should never have to separately go work out and retype the
    // new calorie total themselves. Calories itself (and fiber, which this
    // app doesn't fold into the calorie total — see caloriesFromMacros' own
    // comment) stays a plain directly-editable field with no reverse
    // cascade: a single calorie number can't be un-mixed back into a
    // protein/carb/fat split.
    if (field === "protein" || field === "carbs" || field === "fats") {
      ingredients[idx].calories = caloriesFromMacros(ingredients[idx]);
      const calInput = row?.querySelector('.ingredient-input[data-field="calories"]');
      if (calInput) calInput.value = ingredients[idx].calories;
    }
    syncTrustRowSummary(idx, row);
    renderTotals();
  });

  // Zero-clear focus UX: a field showing exactly "0" (the common resting
  // state for an untouched macro field) clears itself the moment it's
  // focused, so the user can start typing the real number immediately
  // instead of having to select-all/backspace the placeholder zero first. A
  // field left empty on blur reverts to "0" — never any other value is ever
  // touched by this, and no state update is needed for either direction
  // (the underlying ingredients[idx] value was already 0 the whole time,
  // since an "input" event only ever fires from an actual keystroke). Every
  // numeric input in this editor — including the scale tool's own reference/
  // actual-weight fields — shares the one ".ingredient-input" class, so this
  // behavior covers all of them automatically with no special-casing.
  // `scroll` does not bubble, so this is a capturing listener on the list
  // rather than one per chip scroller — same single-delegated-listener shape
  // as every other handler in this file, and it means a row added or removed
  // later never needs its own listener attached or torn down.
  listEl.addEventListener("scroll", (e) => {
    const scroller = e.target.closest?.(".portion-chips-scroller");
    if (scroller) syncPortionScrollHints(scroller.parentElement || listEl);
  }, true);

  listEl.addEventListener("focusin", (e) => {
    const input = e.target.closest(".ingredient-input");
    if (input && input.value === "0") input.value = "";
  });
  listEl.addEventListener("focusout", (e) => {
    const input = e.target.closest(".ingredient-input");
    if (input && input.value.trim() === "") input.value = "0";
  });

  listEl.addEventListener("click", (e) => {
    // Household-measure chips. Tapping the already-active chip clears the
    // weight back to 0 rather than being a no-op, so a mistap is undoable
    // with a second tap on the same target instead of forcing the user into
    // the number field to fix it.
    const portionChip = e.target.closest(".portion-chip");
    if (portionChip) {
      const idx = Number(portionChip.dataset.idx);
      const grams = Number(portionChip.dataset.portionGrams) || 0;
      const alreadyActive = portionChip.getAttribute("aria-pressed") === "true";
      applyWeight(idx, alreadyActive ? 0 : grams, portionChip.closest(".ingredient-row"), null);
      return;
    }

    const trustSummary = showTrust ? e.target.closest(".trust-row-summary") : null;
    if (trustSummary) {
      // Surgical toggle, deliberately NOT a renderRows() call: a full
      // re-render destroys and recreates every .trust-row DOM node, which
      // re-triggers that row's own entrance animation (scan-reveal-in, up to
      // a 540ms animation-delay + 450ms duration in style.css) on every
      // single card, not just the tapped one — that replay was the entire
      // source of the multi-hundred-ms "tap feels unresponsive" delay.
      // Expand/collapse never changes any ingredient data, so flipping the
      // one class the CSS keys off of (see .trust-row.expanded in
      // style.css's grid-template-rows collapse) is both correct and instant.
      const idx = Number(trustSummary.dataset.idx);
      const expanded = !trustExpanded[idx];
      trustExpanded[idx] = expanded;
      const row = trustSummary.closest(".trust-row");
      row?.classList.toggle("expanded", expanded);
      trustSummary.setAttribute("aria-expanded", String(expanded));
      return;
    }

    const scaleToggle = enableScaleTool ? e.target.closest(".ingredient-scale-toggle") : null;
    if (scaleToggle) {
      const idx = Number(scaleToggle.dataset.idx);
      if (scaleTool[idx]) {
        scaleTool[idx] = null;
      } else {
        const ing = ingredients[idx];
        // Snapshot whatever's currently in the row's own fields as the
        // basis — "the label's numbers, at referenceWeight grams". This is
        // deliberately taken once, at open time, not kept live-synced to
        // further hand-edits (see the input listener's auto-close above) —
        // otherwise a user typing the label's macro numbers AFTER opening
        // the tool, then adjusting the reference/actual weight, could end up
        // scaling a half-typed number mid-keystroke.
        scaleTool[idx] = {
          basis: {
            calories: ing.calories,
            protein: ing.protein,
            carbs: ing.carbs,
            fats: ing.fats,
            fiber: ing.fiber,
            sugar: ing.sugar,
            sodium: ing.sodium,
          },
          referenceWeight: null,
        };
      }
      renderRows();
      if (scaleTool[idx]) {
        listEl.querySelector(`.ingredient-row[data-idx="${idx}"] .ingredient-scale-ref`)?.focus();
      }
      return;
    }

    const removeBtn = e.target.closest(".ingredient-remove");
    if (removeBtn) {
      const idx = Number(removeBtn.dataset.idx);
      ingredients.splice(idx, 1);
      originals.splice(idx, 1);
      scaleTool.splice(idx, 1);
      trustExpanded.splice(idx, 1);
      if (ingredients.length === 0) {
        ingredients.push(blankIngredient());
        originals.push(null);
        scaleTool.push(null);
        trustExpanded.push(false);
      }
      renderRows();
      return;
    }

    const duplicateBtn = e.target.closest(".ingredient-duplicate");
    if (duplicateBtn) {
      const idx = Number(duplicateBtn.dataset.idx);
      // A shallow copy, right after the source row — including its
      // weight-scaling snapshot (if any), so the clone behaves like the row
      // it came from instead of resetting to a brand-new manually-typed row.
      // Its scale tool always starts collapsed, even if the source row's was
      // open — a basis snapshot is specific to the moment it was taken, not
      // something that should silently carry over to a second row.
      ingredients.splice(idx + 1, 0, { ...ingredients[idx] });
      originals.splice(idx + 1, 0, originals[idx] ? { ...originals[idx] } : null);
      scaleTool.splice(idx + 1, 0, null);
      // Starts expanded (unlike a freshly-seeded AI/barcode row) — the whole
      // point of duplicating a row is usually to immediately tweak the copy.
      trustExpanded.splice(idx + 1, 0, true);
      renderRows();
      return;
    }
  });

  if (addBtnEl) {
    addBtnEl.addEventListener("click", () => {
      ingredients.push(blankIngredient());
      originals.push(null);
      scaleTool.push(null);
      trustExpanded.push(true); // starts expanded — there's nothing typed into it yet
      renderRows();
      // Focus the newly added row's name field — this can be a multi-step
      // add-several-ingredients flow, so the next keystroke should land
      // straight in the field the user needs, not require an extra tap.
      // (Also the point where the *first* row grows its own name field for
      // the first time, now that there are 2+ ingredients — see isFlat.)
      const lastRow = listEl.querySelector(`.ingredient-row[data-idx="${ingredients.length - 1}"]`);
      lastRow?.querySelector(".ingredient-name")?.focus();
    });
  }

  return {
    setIngredients(list) {
      // Every incoming row — this is the path a real multi-ingredient AI/
      // barcode/saved source takes — goes through the same sanitizeIngredient
      // coercion asImplicitIngredient uses, not just a calories round: the
      // backend's own per-ingredient tolerance (gemini_service.py's
      // _resolve_ingredient_tolerant) already drops anything malformed
      // before it gets this far, but this is the cheap backstop for a
      // genuinely unexpected shape reaching the renderer, and `originals`
      // below snapshots straight off of whatever's ingested, so an
      // un-sanitized seed here would otherwise survive untouched in a row
      // the user never rescales by weight.
      ingredients = (list?.length ? list : [blankIngredient()]).map(sanitizeIngredient);
      originals = ingredients.map((ing) => (ing.weight_g > 0 ? { ...ing } : null));
      // Always starts every row's scale tool collapsed, even when
      // re-seeding: a caller supplying a real source (AI scan, saved meal,
      // existing log) already has absolute numbers, so there's nothing to
      // scale from until the user explicitly opens it.
      scaleTool = ingredients.map(() => null);
      // Same reasoning — a freshly seeded AI/barcode/saved result starts
      // every trust card collapsed; nothing here needs immediate editing.
      trustExpanded = ingredients.map(() => false);
      renderRows();
    },
    getIngredients() {
      // Every row's fields are always the real, final absolute numbers —
      // applyScale() already wrote the scaled totals straight into them, so
      // there's no separate resolve-at-read-time step here. Drop fully-empty
      // trailing rows a user added then abandoned (no name, no weight)
      // rather than submitting a junk zero-value ingredient.
      const cleaned = ingredients.filter((ing, idx) => idx === 0 || ing.food_name.trim() || ing.weight_g > 0);
      return cleaned.map((ing) => ({ ...ing, food_name: ing.food_name.trim() || t("ingredients.unnamed") }));
    },
    getAggregate() {
      return computeAggregate(this.getIngredients());
    },
  };
}
