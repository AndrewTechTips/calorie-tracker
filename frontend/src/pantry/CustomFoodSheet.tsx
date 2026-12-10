// The editor of one saved food (UPGRADE_PLAN.md Phase 3.8f; was static in
// index.html). The state is customFood.ts's.
import { useRef, useState, useSyncExternalStore } from "react";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { IngredientRows } from "../log/IngredientsView";
import { closeCustomFood, customFoodValues, forgetCustomFood, getCustomFood, saveCustomFood, subscribeCustomFood } from "./customFood";

/** What weight the values are being typed for. */
function Basis() {
  const t = useT();
  useSyncExternalStore(customFoodValues.subscribe, customFoodValues.getSnapshot);
  const weight = customFoodValues.liveAggregate().weight_g;
  return (
    <div className={`custom-food-basis${weight === 100 ? "" : " is-rescaled"}`} id="custom-food-basis" aria-live="polite">
      {weight === 100 ? t("customFoods.basisPer100") : t("customFoods.basisRescaled", { weight })}
    </div>
  );
}

function Form({ name: initial }: { name: string }) {
  const t = useT();
  const [name, setName] = useState(initial);
  const rows = useRef<HTMLDivElement>(null);
  const container = useRef(() => rows.current).current;
  const { saving } = useSyncExternalStore(subscribeCustomFood, getCustomFood);
  return (
    <form
      id="custom-food-form"
      onSubmit={(e) => {
        e.preventDefault();
        saveCustomFood(name);
      }}
    >
      <label className="field">
        <span>{t("customFoods.nameLabel")}</span>
        <input type="text" id="custom-food-name" maxLength={200} required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <Basis />
      <div id="custom-food-ingredients-list" className="ingredients-list" ref={rows}>
        <IngredientRows model={customFoodValues} container={container} />
      </div>
      <div className="sheet-actions">
        <button type="submit" className="btn btn-primary" id="custom-food-save" disabled={saving}>
          {t("common.save")}
        </button>
        <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
      </div>
      <button type="button" className="btn btn-danger-outline btn-block" id="custom-food-delete" onClick={forgetCustomFood}>
        {t("customFoods.forgetBtn")}
      </button>
    </form>
  );
}

export function CustomFoodSheet() {
  const t = useT();
  const { food, open, opening } = useSyncExternalStore(subscribeCustomFood, getCustomFood);
  return (
    <Sheet id="custom-food-sheet" open={open} onClose={closeCustomFood} label={t("customFoods.editTitle")}>
      <div className="custom-food-sheet-head">
        <h2>{t("customFoods.editTitle")}</h2>
        <span className="provenance-chip provenance-custom">
          <span className="provenance-chip-glyph" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M6.5 3.5h11a1.5 1.5 0 011.5 1.5v15.2a.6.6 0 01-.93.5L12 16.4l-6.07 4.3a.6.6 0 01-.93-.5V5a1.5 1.5 0 011.5-1.5z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path d="M9.2 9.3l1.9 1.9 3.7-3.9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="provenance-chip-text">{t("scan.trustYourLabel")}</span>
        </span>
      </div>
      <p className="custom-food-sheet-hint">{t("customFoods.editHint")}</p>
      {food ? <Form key={opening} name={food.display_name} /> : null}
    </Sheet>
  );
}
