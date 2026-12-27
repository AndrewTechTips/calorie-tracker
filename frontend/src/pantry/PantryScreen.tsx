// The Pantry screen (was index.html's static
// #view-saved markup, ui.js's renderPantryList and app.js's listeners). Same
// ids and classes.
//
// A tap on a meal's card logs it (with an Undo toast, src/log/logging.ts's) and lifts a
// +kcal chip off the card; a My Foods card opens its editor; the … button
// opens a sheet to edit or delete either.
import { type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { getLocale, translate } from "../i18n/runtime";
import { savedMealPhotoUrl } from "./savedMealPhotos";
import { bandFor, logCountFor, monthlyRotation, shouldGroupIntoBands, wearTier } from "./savedMealStats";
import { closeSheet } from "../components/sheets";
import { vibrate } from "../lib/haptics";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { MacroMark } from "./MacroMark";
import { ReadyNow, RecipeSheet } from "./ReadyNowBand";
import {
  type CustomFood,
  emptyTextKey,
  newSavedType,
  type PantryFilter,
  type PantryItem,
  type PantryStats,
  pantryItems,
  type SavedMeal,
  takeSnapshot,
} from "./pantryModel";
import {
  addPop,
  closeInfo,
  closeItem,
  heldOrder,
  openInfo,
  openItem,
  openRecipe,
  pantryHooks,
  removePop,
  toggleFilter,
  usePantry,
} from "./pantryStore";

const stats = { logCountFor, wearTier, bandFor, shouldGroupIntoBands, monthlyRotation } as unknown as PantryStats;

export const ITEM_SHEET_ID = "pantry-item-sheet";
export const INFO_SHEET_ID = "pantry-info-sheet-overlay";

/** Slightly longer than .pantry-pop's own 1.25s: animationend never fires on
 *  a chip whose card went display:none mid-flight (leaving the screen), so
 *  this is the backstop that removes it. */
const POP_CLEANUP_MS = 2000;

// Count phrases need three forms: English singular, and Romanian's
// count-linking "de" from twenty up ("de 41 DE ori", but "de 5 ori"). The
// English Many entries repeat the plural so both dictionaries keep parity.
const RO_LINKING_DE_FROM = 20;
const countPhraseKey = (base: string, count: number) => (count === 1 ? `${base}One` : count >= RO_LINKING_DE_FROM ? `${base}Many` : base);

const BookmarkIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 4h12v16l-6-4-6 4V4z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);
const CustomFoodGlyph = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6.5 3.5h11a1.5 1.5 0 011.5 1.5v15.2a.6.6 0 01-.93.5L12 16.4l-6.07 4.3a.6.6 0 01-.93-.5V5a1.5 1.5 0 011.5-1.5z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path d="M9.2 9.3l1.9 1.9 3.7-3.9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const MoreIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="5.5" cy="12" r="1.6" fill="currentColor" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    <circle cx="18.5" cy="12" r="1.6" fill="currentColor" />
  </svg>
);
const InfoIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
    <path d="M12 11v5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="12" cy="8.2" r="1" fill="currentColor" />
  </svg>
);

/** The heading row: the way back, the name, its ⓘ, and the two creators. */
export function PantryHeading() {
  const t = useT();
  const { filters } = usePantry();
  return (
    <div className="section-heading">
      {/* The ⓘ sits with the name because it explains what this screen is;
          the two buttons on the right create things inside it. */}
      <div className="section-heading-title">
        {/* The Pantry has no nav button (Train took the slot), so it needs
            its own way back to the dashboard it was opened from. */}
        <button type="button" className="pantry-back-btn" id="pantry-back-btn" aria-label={t("saved.backAria")} onClick={() => pantryHooks().back()}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <h2>{t("saved.heading")}</h2>
        <button
          type="button"
          className="card-info-btn"
          id="pantry-info-btn"
          aria-label={t("saved.infoAria")}
          onClick={() => {
            openInfo();
            vibrate(8);
          }}
        >
          <InfoIcon />
        </button>
      </div>
      <div className="section-heading-actions">
        <button type="button" id="new-recipe-btn" className="section-action-btn" onClick={() => openRecipe()}>
          {t("saved.newRecipeBtn")}
        </button>
        {/* Creates in the kind the screen is filtered to, when that is
            unambiguous (newSavedType). It never logs anything. */}
        <button type="button" id="new-saved-meal-btn" className="section-action-btn" onClick={() => pantryHooks().newSaved(newSavedType(filters))}>
          {t("saved.newBtn")}
        </button>
      </div>
    </div>
  );
}

const FILTERS: { filter: PantryFilter; label: "saved.tabMeals" | "saved.tabProducts" | "saved.tabCustom" }[] = [
  { filter: "meal", label: "saved.tabMeals" },
  { filter: "product", label: "saved.tabProducts" },
  { filter: "custom", label: "saved.tabCustom" },
];

/** Additive toggles, not tabs: any combination is valid, and none on is the
 *  whole library, the state tabs could never show. */
function FilterChips() {
  const t = useT();
  const { filters } = usePantry();
  return (
    // A group so the toggles are read with their name; a <fieldset> would
    // bring a border and padding the chip row is not styled for.
    // biome-ignore lint/a11y/useSemanticElements: see above
    <div className="pantry-chips" id="saved-filter-chips" role="group" aria-label={t("saved.filterGroupLabel")}>
      {FILTERS.map(({ filter, label }) => {
        const on = filters.has(filter);
        return (
          <button
            key={filter}
            type="button"
            className={`pantry-chip${on ? " is-on" : ""}`}
            data-filter={filter}
            aria-pressed={on}
            onClick={() => {
              toggleFilter(filter);
              vibrate(8);
            }}
          >
            {t(label)}
          </button>
        );
      })}
    </div>
  );
}

/** A real scan photo when the meal was favourited from one, its macro mark
 *  otherwise; both the same circle, so a mixed list reads as one column. The
 *  photo's alt is empty: the card's label already names the food. */
function Tile({ meal, size = 40 }: { meal: SavedMeal; size?: number }) {
  const photo = savedMealPhotoUrl(meal.id) as string | undefined;
  if (photo) {
    return (
      <span className="pantry-mark is-photo">
        {/* Not lazy: an in-memory blob, nothing to defer, and lazy loading
            left the tile blank in a backgrounded tab. */}
        <img src={photo} alt="" decoding="async" />
      </span>
    );
  }
  return (
    <span className="pantry-mark">
      <MacroMark macros={meal} size={size} />
    </span>
  );
}

function Pop({ id, pop }: { id: string; pop: { key: number; calories: number } }) {
  const t = useT();
  useLayoutEffect(() => {
    const timer = window.setTimeout(() => removePop(id, pop.key), POP_CLEANUP_MS);
    return () => clearTimeout(timer);
  }, [id, pop.key]);
  return (
    // The toast already announces the log.
    <span className="pantry-pop" aria-hidden="true" onAnimationEnd={() => removePop(id, pop.key)}>
      {t("saved.logPop", { calories: pop.calories })}
    </span>
  );
}

function MealCard({ item, abbr }: { item: Extract<PantryItem, { kind: "meal" }>; abbr: [string, string, string] }) {
  const t = useT();
  const { data: meal, count, wear } = item;
  const servings = meal.servings > 0 ? meal.servings : 1;
  // A multi-serving recipe's stored figures are the whole batch, so the
  // per-serving figure is spelled out and a tap logs one serving.
  const base = servings > 1 ? t("saved.logOneServingAria", { name: meal.name }) : t("suggestions.logFoodBtn", { name: meal.name });
  // The count is in the label too: a screen reader never sees the tint.
  const kcal = Math.round(meal.calories / servings);
  const aria = count > 0 ? `${base}, ${kcal} kcal. ${translate(countPhraseKey("saved.logCountAria", count), { count })}` : `${base}, ${kcal} kcal`;
  return (
    <>
      <button
        type="button"
        className="pantry-card-hit"
        data-action="log-saved"
        data-wear={wear}
        aria-label={aria}
        onClick={() => {
          const calories = pantryHooks().logMeal(meal);
          // Null: nothing was logged (the day is closed), and the toast
          // already says why.
          if (calories !== null) addPop(meal.id, calories);
        }}
      >
        <Tile meal={meal} />
        <span className="pantry-body">
          <span className="pantry-name">{meal.name}</span>
          <span className="pantry-meta">
            {`${Math.round(meal.weight_g)}g · ${abbr[0]}${Math.round(meal.protein)} ${abbr[1]}${Math.round(meal.carbs)} ${abbr[2]}${Math.round(meal.fats)}`}
          </span>
          {servings > 1 ? (
            <span className="pantry-tag">{t("saved.servingsCaption", { servings, perServing: Math.round(meal.calories / servings) })}</span>
          ) : null}
        </span>
        <span className="pantry-right">
          <span className="pantry-cal">
            {Math.round(meal.calories)}
            <span className="pantry-cal-unit">kcal</span>
          </span>
          {/* A plain number, never a rank, and always there when the tint is. */}
          {count > 0 ? <span className="pantry-count">{`${count}×`}</span> : null}
        </span>
      </button>
      <MoreButton kind="meal" id={meal.id} name={meal.name} />
    </>
  );
}

function CustomCard({ food, abbr }: { food: CustomFood; abbr: [string, string, string] }) {
  const t = useT();
  return (
    <>
      {/* A per-100g reference value, not a meal: the tap opens its editor. */}
      <button
        type="button"
        className="pantry-card-hit"
        data-action="edit-custom"
        aria-label={`${t("customFoods.editAria", { name: food.display_name })}, ${Math.round(food.calories_per_100g)} kcal ${t("customFoods.per100g")}`}
        onClick={() => pantryHooks().editCustomFood(food)}
      >
        <span className="pantry-mark">
          <MacroMark macros={{ protein: food.protein_per_100g, carbs: food.carbs_per_100g, fats: food.fats_per_100g }} />
        </span>
        <span className="pantry-body">
          <span className="pantry-name">{food.display_name}</span>
          <span className="pantry-meta">
            {`${t("customFoods.per100g")} · ${abbr[0]}${Math.round(food.protein_per_100g)} ${abbr[1]}${Math.round(food.carbs_per_100g)} ${abbr[2]}${Math.round(food.fats_per_100g)}`}
          </span>
          <span className="pantry-tag pantry-tag-custom">
            <span className="pantry-tag-glyph" aria-hidden="true">
              <CustomFoodGlyph />
            </span>
            {t("scan.trustYourLabel")}
          </span>
        </span>
        <span className="pantry-right">
          <span className="pantry-cal">
            {Math.round(food.calories_per_100g)}
            <span className="pantry-cal-unit">kcal</span>
          </span>
        </span>
      </button>
      <MoreButton kind="custom" id={food.id} name={food.display_name} />
    </>
  );
}

function MoreButton({ kind, id, name }: { kind: "meal" | "custom"; id: string; name: string }) {
  const t = useT();
  return (
    <button
      type="button"
      className="pantry-more"
      data-action="pantry-more"
      aria-label={t("saved.moreActionsAria", { name })}
      onClick={() => {
        openItem(kind, id);
        vibrate(8);
      }}
    >
      <MoreIcon />
    </button>
  );
}

/** A quiet rule with a name and a count, separating runs inside one list. */
function BandHeader({ band, size }: { band: string; size: number }) {
  const t = useT();
  const label = translate(`saved.band${band.charAt(0).toUpperCase()}${band.slice(1)}`);
  return (
    // A sub-heading inside the list, named with its count. A role, not an
    // <h3>: the band rule is not styled for a heading's margins and size.
    // biome-ignore lint/a11y/useSemanticElements: see above
    <span className="pantry-band" role="heading" aria-level={3} aria-label={t("saved.bandAria", { band: label, count: size })}>
      <span className="pantry-band-label">{label}</span>
      <span className="pantry-band-count">{size}</span>
      <span className="pantry-band-rule" aria-hidden="true" />
    </span>
  );
}

/** Last month's rotation: a fact in the past tense, closing the list, with
 *  the food's own face. The month never starts the sentence, so the
 *  locale's own casing is right in both languages ("În august"). */
function RotationNote({ item }: { item: Extract<PantryItem, { kind: "rotation" }> }) {
  const t = useT();
  const { rotation, topMeal } = item;
  const month = new Date(rotation.year, rotation.monthIndex, 1).toLocaleDateString(getLocale() as string, { month: "long" });
  return (
    <span className="pantry-rotation">
      <span className="pantry-rotation-face">
        <Tile meal={topMeal} size={56} />
      </span>
      <span className="pantry-rotation-text">
        <span className="pantry-rotation-lead">{t("saved.rotationLead", { month, count: rotation.mealCount })}</span>
        <span className="pantry-rotation-sub">
          {translate(countPhraseKey("saved.rotationTop", rotation.topCount), { name: topMeal.name, count: rotation.topCount })}
        </span>
      </span>
    </span>
  );
}

/** Rows that move (a card deleted, a new one arriving, a band appearing)
 *  glide to their new place rather than jump: the gap a deleted card leaves
 *  closes, the rows below ease up into it. Positions are kept relative to
 *  the list, so a scroll in between is not read as movement. Transform only,
 *  so it stays on the compositor. */
function useFlip(listRef: RefObject<HTMLUListElement | null>) {
  const last = useRef(new Map<string, { top: number; left: number }>());
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const base = list.getBoundingClientRect();
    // Hidden (the screen is off): nothing to compare against next time.
    if (!base.width) {
      last.current = new Map();
      return;
    }
    const next = new Map<string, { top: number; left: number }>();
    for (const node of list.children) {
      const li = node as HTMLElement;
      const id = li.dataset.id;
      if (!id) continue;
      const rect = li.getBoundingClientRect();
      const pos = { top: rect.top - base.top, left: rect.left - base.left };
      next.set(id, pos);
      const prev = last.current.get(id);
      if (!prev) continue;
      const dx = prev.left - pos.left;
      const dy = prev.top - pos.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      li.style.transition = "none";
      li.style.transform = `translate(${dx}px, ${dy}px)`;
      void li.offsetHeight;
      requestAnimationFrame(() => {
        li.style.transition = "transform 0.32s var(--ease)";
        li.style.transform = "";
        const cleanup = (e: TransitionEvent) => {
          if (e.target !== li) return;
          li.style.transition = "";
          li.removeEventListener("transitionend", cleanup);
        };
        li.addEventListener("transitionend", cleanup);
      });
    }
    last.current = next;
  });
}

/** The chips and the list (one host, so the chips stay above it). */
export function PantryList() {
  const t = useT();
  const { savedMeals, logs, customFoods, filters, version, orderEpoch, pops } = usePantry();
  const listRef = useRef<HTMLUListElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version and orderEpoch are why it recomputes (the tally and photos are read inside)
  const items = useMemo(
    () =>
      pantryItems({
        savedMeals,
        customFoods,
        filters,
        snapshot: heldOrder(() => takeSnapshot(savedMeals, logs, stats)),
        stats,
      }),
    [savedMeals, logs, customFoods, filters, version, orderEpoch],
  );
  useFlip(listRef);
  const abbr: [string, string, string] = [t("dashboard.macroAbbrProtein"), t("dashboard.macroAbbrCarbs"), t("dashboard.macroAbbrFats")];

  return (
    <>
      <FilterChips />
      <ul id="saved-meals-list" className="pantry-list" ref={listRef}>
        {/* One empty state, whose text depends on why the list is empty. */}
        <li className="empty-state" id="saved-empty" hidden={items.length > 0}>
          <span className="empty-state-icon" aria-hidden="true">
            <BookmarkIcon />
          </span>
          <span id="saved-empty-text">{t(emptyTextKey(filters))}</span>
        </li>
        {items.map((item) => {
          const extra = item.kind === "band" ? " is-band" : item.kind === "rotation" ? " is-rotation" : item.kind === "custom" ? " is-custom" : "";
          let content: ReactNode;
          if (item.kind === "band") content = <BandHeader band={item.band} size={item.size} />;
          else if (item.kind === "rotation") content = <RotationNote item={item} />;
          else if (item.kind === "custom") content = <CustomCard food={item.data} abbr={abbr} />;
          else content = <MealCard item={item} abbr={abbr} />;
          const pop = pops.get(item.id);
          return (
            <li key={item.id} className={`pantry-card${extra}`} data-id={item.id}>
              {content}
              {pop ? <Pop key={pop.key} id={item.id} pop={pop} /> : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}

const EditIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4 20l4-1 11-11-3-3L5 16l-1 4z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);
const DeleteIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a1 1 0 001 1h6a1 1 0 001-1V7"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

/** Edit or delete one card's item. A bottom sheet, titled with the item's
 *  own name, so there is no doubt which row the actions apply to. */
export function ItemSheet() {
  const t = useT();
  const { item, savedMeals, customFoods } = usePantry();
  const meal = item?.kind === "meal" ? savedMeals.find((m) => m.id === item.id) : undefined;
  const food = item?.kind === "custom" ? customFoods.find((f) => f.id === item.id) : undefined;
  const custom = item?.kind === "custom";
  const name = meal?.name ?? food?.display_name ?? "";
  // Closed directly first, so the sheet opened next stacks on a settled page.
  const act = (fn: () => void) => {
    closeSheet(ITEM_SHEET_ID);
    fn();
  };
  return (
    <Sheet id={ITEM_SHEET_ID} open={!!(meal || food)} onClose={closeItem} label={name} header={<h2 id="pantry-item-sheet-title">{name}</h2>}>
      <p className="settings-hint" id="pantry-item-sheet-sub">
        {t(custom ? "saved.itemSheetSubCustom" : "saved.itemSheetSubMeal")}
      </p>
      <div className="add-options">
        <button
          type="button"
          className="add-option"
          id="pantry-item-edit"
          onClick={() => act(() => (food ? pantryHooks().editCustomFood(food) : meal && pantryHooks().editMeal(meal)))}
        >
          <EditIcon />
          <div>
            <strong>{t("common.edit")}</strong>
            <span>{t(custom ? "saved.editCustomDesc" : "saved.editMealDesc")}</span>
          </div>
        </button>
        <button
          type="button"
          className="add-option pantry-item-danger"
          id="pantry-item-delete"
          onClick={() => act(() => (food ? pantryHooks().deleteCustomFood(food) : meal && pantryHooks().deleteMeal(meal.id)))}
        >
          <DeleteIcon />
          <div>
            <strong>{t("common.delete")}</strong>
            <span>{t(custom ? "saved.deleteCustomDesc" : "saved.deleteMealDesc")}</span>
          </div>
        </button>
      </div>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
    </Sheet>
  );
}

/** What the screen is: saved meals and products, where My Foods comes from,
 *  and what Ready now ranks. Rows rather than one paragraph, because these
 *  are three separate things; the icons are the ones on the surfaces they
 *  describe. */
export function InfoSheet() {
  const t = useT();
  const { infoOpen } = usePantry();
  return (
    <Sheet
      id={INFO_SHEET_ID}
      open={infoOpen}
      onClose={closeInfo}
      label={t("saved.infoTitle")}
      sheetClassName="sheet glass card-info-sheet"
      header={
        <div className="card-info-sheet-header">
          {/* data-accent gives .card-icon-badge its tinted plate; calories is
              the Pantry's colour (every card's kcal carries it). */}
          <span className="card-info-sheet-icon card-icon-badge" data-accent="calories" aria-hidden="true">
            <BookmarkIcon />
          </span>
          <h2>{t("saved.infoTitle")}</h2>
          <SheetClose className="card-info-sheet-close" label={t("common.close")}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </SheetClose>
        </div>
      }
    >
      <p className="card-info-sheet-body">{t("saved.infoIntro")}</p>
      <div className="trust-info-list">
        <div className="trust-info-row">
          <span className="trust-info-icon saved" aria-hidden="true">
            <BookmarkIcon />
          </span>
          <span className="trust-info-text">
            <strong>{t("saved.infoSavedTitle")}</strong>
            <span>{t("saved.infoSavedBody")}</span>
          </span>
        </div>
        <div className="trust-info-row">
          <span className="trust-info-icon custom" aria-hidden="true">
            <CustomFoodGlyph />
          </span>
          <span className="trust-info-text">
            <strong>{t("saved.infoCustomTitle")}</strong>
            <span>{t("saved.infoCustomBody")}</span>
          </span>
        </div>
        <div className="trust-info-row">
          <span className="trust-info-icon verified" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" />
              <path d="M12 7.5V12l3 1.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="trust-info-text">
            <strong>{t("saved.infoReadyTitle")}</strong>
            <span>{t("saved.infoReadyBody")}</span>
          </span>
        </div>
      </div>
    </Sheet>
  );
}

/** The heading and Ready now (each portalled into its own host, so they
 *  keep their place above the chips), the chips and the list, and the three
 *  sheets. */
export function PantryIsland({ headHost, readyHost }: { headHost: Element; readyHost: Element }) {
  return (
    <>
      {createPortal(<PantryHeading />, headHost)}
      {createPortal(<ReadyNow />, readyHost)}
      <PantryList />
      <ItemSheet />
      <InfoSheet />
      <RecipeSheet />
    </>
  );
}
