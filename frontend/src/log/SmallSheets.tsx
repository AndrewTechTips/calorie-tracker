// The sheets with no screen of their own (UPGRADE_PLAN.md Phase 3.8f), in
// one island: each is opened from several places.
import { useSyncExternalStore } from "react";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { CustomFoodSheet } from "../pantry/CustomFoodSheet";
import { DaySheet, SavedPicker } from "./DaySheet";
import { chooseType, closeSaveChoice, getSaveChoice, type MealType, subscribeSaveChoice } from "./saveMeal";

function SaveOption({ type, name, about }: { type: MealType; name: string; about: string }) {
  return (
    <button type="button" className="add-option" id={`save-favorite-as-${type}-btn`} onClick={() => chooseType(type)}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 4h12v16l-6-4-6 4V4z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
      <div>
        <strong>{name}</strong>
        <span>{about}</span>
      </div>
    </button>
  );
}

/** "Save as…": what a logged entry is kept as. */
function SaveChoiceSheet() {
  const t = useT();
  const log = useSyncExternalStore(subscribeSaveChoice, getSaveChoice);
  return (
    <Sheet id="save-favorite-choice-sheet" open={log !== null} onClose={closeSaveChoice} title={t("saved.chooseTypeTitle")}>
      <div className="add-options">
        <SaveOption type="meal" name={t("saved.typeMeal")} about={t("saved.typeMealDesc")} />
        <SaveOption type="product" name={t("saved.typeProduct")} about={t("saved.typeProductDesc")} />
      </div>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
    </Sheet>
  );
}

export function SmallSheets() {
  return (
    <>
      <DaySheet />
      <SavedPicker />
      <SaveChoiceSheet />
      <CustomFoodSheet />
    </>
  );
}
