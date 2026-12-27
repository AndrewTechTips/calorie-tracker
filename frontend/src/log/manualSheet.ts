// The manual sheet: what it is open on, and what saving it does. Its form is
// ManualForm.tsx over manualStore.ts.
//
// It logs a new food, today or on a past day, edits a logged one or a saved
// meal, or makes a saved meal, which logs nothing.
import { api } from "../api/api";
import { render } from "../app/render";
import { isBackdropTap } from "../components/backdrop";
import { closeSheet, openSheet } from "../components/sheets";
import { showToast } from "../components/toast";
import { thisVisit } from "../data/accountStorage";
import { type SavedMeal, state, todayDate } from "../data/appState";
import { t } from "../i18n";
import { vibrate } from "../lib/haptics";
import { updateSavedMeal } from "../pantry/library";
import { runWithViewTransition } from "../shell/views";
import { correctLog, findLog, type FoodLog, type NewLog, showChanged } from "./foodLogs";
import { asImplicitIngredient, type Ingredient } from "./ingredientsModel";
import { announceLoggedFood, blockIfDayLocked, submitNewLog } from "./logging";
import { mountManualForm } from "./manualMount";
import { clearManualDraft, getManual, getManualTargetDate, hasWorkoutTag, manualIngredients, openManual, resetManual, setManualBusy, setManualHooks } from "./manualStore";
import { type MealType, saveMeal } from "./saveMeal";
import { openScanSheetFresh, type ScanEditContext } from "./scan";
import { replaceScanThumbnail } from "./scanThumbs";

type OpenOn =
  /** A new entry; `date` is a past day, or null for today. */
  | { kind: "new"; date?: string | null }
  | { kind: "log"; log: FoodLog }
  | { kind: "meal"; meal: SavedMeal }
  | { kind: "newMeal"; type: MealType };

const sheet = () => document.getElementById("manual-sheet");
let openOn: OpenOn = { kind: "new" };

/** A photo taken with a Smart Tool while editing a log. It becomes the log's
 *  own only when that edit is saved, and is dropped with an edit given up,
 *  whichever way: any other opening of the sheet forgets it. */
let newPhoto: { logId: string; file: File } | null = null;

const MODES = { new: "new", log: "editLog", meal: "editMeal", newMeal: "newMeal" } as const;

export function openManualSheet(on: OpenOn = { kind: "new" }): void {
  openOn = on;
  newPhoto = null;
  const source = on.kind === "log" ? on.log : on.kind === "meal" ? on.meal : null;
  mountManualForm();
  openManual({
    mode: MODES[on.kind],
    name: on.kind === "log" ? on.log.food_name : on.kind === "meal" ? on.meal.name : "",
    workoutTag: on.kind === "log" ? on.log.workout_tag : undefined,
    ingredients: source ? rowsOf(source) : [],
    targetDate: on.kind === "new" ? on.date : null,
    todayDate: todayDate(),
    locked: state.dayState?.ended,
  });
  if (on.kind === "log" && on.log.ingredients === undefined) void fillInIngredients(on.log);
  openSheet("manual-sheet");
}

/** Its rows, or itself as the only one. */
function rowsOf(food: FoodLog | SavedMeal): Ingredient[] {
  if (food.ingredients?.length) return food.ingredients;
  return [asImplicitIngredient("name" in food ? { ...food, food_name: food.name } : food)];
}

/** GET /logs leaves out what each is made of: `undefined` is not asked yet,
 *  `null` is made of nothing else. Asked once; a failure is asked again by
 *  the next opening, and until then it is edited as one food. The log itself
 *  is written on: whoever holds it sees the answer. */
export async function withIngredients<T extends { id?: string; ingredients?: unknown }>(log: T): Promise<T> {
  if (!log.id || log.id.startsWith("temp-") || log.ingredients !== undefined) return log;
  try {
    const { ingredients } = await api.getLog(log.id);
    const rows = ingredients?.length ? ingredients : null;
    log.ingredients = rows;
    const held = state.logs.find(({ id }) => id === log.id);
    if (held) held.ingredients = rows;
  } catch {
    // offline, or deleted meanwhile
  }
  return log;
}

/** The form does not wait for them. They take the place of its one row only
 *  if nobody has touched it since. */
async function fillInIngredients(log: FoodLog): Promise<void> {
  const { session } = getManual();
  const shown = JSON.stringify(manualIngredients.getIngredients());
  await withIngredients(log);
  if (!log.ingredients?.length || getManual().session !== session) return;
  if (JSON.stringify(manualIngredients.getIngredients()) === shown) manualIngredients.setIngredients(log.ingredients);
}

/** Sign-out. */
export function resetManualSheet(): void {
  openOn = { kind: "new" };
  newPhoto = null;
  resetManual();
}

// ----------------------------------------------------------------- Smart Tools
// They are the scan sheet's: it opens in the place of this one, on the same
// day. A new entry is then logged from there. An edit comes back here with the
// rows it found added, and is saved here as any other.
async function openSmartTool(mode: "photo" | "describe" | "barcode"): Promise<void> {
  const date = getManualTargetDate();
  const on = openOn;
  const { session } = getManual();
  // Tapped before its rows arrived: they must not be replaced by one.
  if (on.kind === "log") await withIngredients(on.log);
  if (getManual().session !== session || sheet()?.hidden) return; // given up
  runWithViewTransition(() => {
    // Not a dismissal: what was typed is kept, to come back to.
    closeSheet("manual-sheet");
    if (openScanSheetFresh(mode, date, editContext(on))) openSheet("scan-sheet");
  });
}

function editContext(on: OpenOn): ScanEditContext | null {
  if (on.kind === "log") return { kind: "log", id: on.log.id, existingIngredients: rowsOf(on.log) };
  if (on.kind === "meal") return { kind: "savedMeal", id: on.meal.id, existingIngredients: rowsOf(on.meal) };
  return null;
}

/** The scan sheet's way back to an edit. */
export function returnToEdit(context: ScanEditContext, ingredients: Ingredient[], photo: File | null, corrected: number[] = []): void {
  runWithViewTransition(() => {
    const log = context.kind === "log" ? findLog(context.id) : undefined;
    const meal = context.kind === "savedMeal" ? state.savedMeals.find((m) => m.id === context.id) : undefined;
    // Gone meanwhile: what was found can still be a new entry.
    openManualSheet(log ? { kind: "log", log } : meal ? { kind: "meal", meal } : { kind: "new" });
    if (log && photo) newPhoto = { logId: log.id, file: photo };
    manualIngredients.setIngredients(ingredients, corrected);
  });
}

// ---------------------------------------------------------------------- saving
type Entry = NewLog;

async function submit(): Promise<void> {
  const form = getManual();
  const name = form.name.trim();
  const ingredients = manualIngredients.getIngredients();
  // A single row shows no name of its own: the form's is its name.
  if (ingredients.length === 1 && ingredients[0]) ingredients[0] = { ...ingredients[0], food_name: name };
  const entry: Entry = {
    food_name: name,
    ...manualIngredients.getAggregate(),
    ingredients,
    workout_tag: hasWorkoutTag(form.mode) ? form.workoutTag : undefined,
  };
  // The server refuses it, and by then it would be on the screen.
  if (entry.weight_g <= 0) {
    showToast(t("toast.needsWeight"), "error");
    return;
  }
  if (openOn.kind === "meal") await saveSavedMeal(openOn.meal, entry);
  else if (openOn.kind === "newMeal") await createSavedMeal(openOn.type, entry);
  else if (openOn.kind === "log") await saveLog(openOn.log, entry);
  else logNew(entry);
}

/** Runs a save the form waits for, and closes it if that worked (`save`
 *  throws, or answers false when it has already said why). A form closed, or
 *  opened on something else meanwhile, is left alone; and nothing is said to
 *  whoever signed in since. */
async function whileBusy(label: "updating" | "saving", save: () => Promise<boolean>): Promise<void> {
  const { session } = getManual();
  const visiting = thisVisit();
  setManualBusy(label);
  let saved = false;
  try {
    saved = await save();
  } catch (err) {
    if (visiting()) said(err, t("toast.couldNotUpdateEntry"));
  }
  if (getManual().session !== session) return;
  setManualBusy(null);
  if (saved) closeSheet("manual-sheet");
}

const said = (err: unknown, otherwise: string) => showToast((err as Error).message || otherwise, "error");

function saveSavedMeal(meal: SavedMeal, { food_name, workout_tag: _, ...food }: Entry): Promise<void> {
  const visiting = thisVisit();
  return whileBusy("updating", async () => {
    // The whole meal is replaced: its type and servings, which the form does
    // not show, go back as they were.
    await updateSavedMeal(meal.id, { name: food_name, ...food, type: meal.type || "meal", servings: meal.servings || 1 });
    if (visiting()) showToast(t("toast.updated"), "success");
    return true;
  });
}

const createSavedMeal = (type: MealType, entry: Entry): Promise<void> => whileBusy("saving", async () => !!(await saveMeal(entry, type)));

async function saveLog(log: FoodLog, entry: Entry): Promise<void> {
  const { id } = log;
  const visiting = thisVisit();
  const photo = newPhoto?.logId === id ? newPhoto.file : null;
  const saved = (now: Awaited<ReturnType<typeof correctLog>>) => {
    showChanged(id, now);
    const loggedAt = findLog(id)?.logged_at;
    if (photo) void replaceScanThumbnail(now.id, photo, now.food_name, now.calories, loggedAt, () => render());
  };

  // Another food: the server prices it, and its numbers cannot be shown
  // before that.
  if (entry.food_name && entry.food_name !== log.food_name) {
    const { food_name, weight_g, workout_tag } = entry;
    await whileBusy("updating", async () => {
      const now = await correctLog(id, { food_name, weight_g, workout_tag });
      if (!visiting()) return false;
      showToast(t("toast.updated"), "success");
      saved(now);
      return true;
    });
    return;
  }

  // The same food: what is in the form is what is saved, so it can show now.
  const corrected = manualIngredients.getCorrected();
  showChanged(id, entry);
  closeSheet("manual-sheet");
  showToast(t("toast.updated"), "success");
  vibrate(12);
  try {
    const now = await correctLog(id, { ...entry, corrected });
    if (!visiting()) return;
    saved(now);
    // The server decides whether the correction was worth keeping for next
    // time. Said, or nobody would know they need not do it again.
    if (now.custom_food_saved) showToast(t("toast.customFoodSaved"), "learned");
  } catch (err) {
    if (!visiting()) return;
    showChanged(id, log);
    said(err, t("toast.couldNotUpdateEntryReverted"));
  }
}

function logNew(entry: Entry): void {
  const { saveFavorite, favoriteType } = getManual();
  const log: NewLog = { ...entry, source: "manual" };
  const date = getManualTargetDate();
  if (date) log.log_date = date;
  // The form may have been open since before the day was ended.
  if (blockIfDayLocked(log.log_date)) return;
  announceLoggedFood(log);
  closeSheet("manual-sheet");
  clearManualDraft();
  void submitNewLog(log, { favoriteName: saveFavorite ? entry.food_name : undefined, favoriteType });
}

/** Boot. The backdrop is a deliberate dismissal, like Cancel (ManualForm's):
 *  the draft goes. */
export function initManualSheet(): void {
  sheet()?.addEventListener("click", (e) => {
    if (isBackdropTap(e)) clearManualDraft();
  });
  setManualHooks({ submit: () => void submit(), openSmartTool: (mode) => void openSmartTool(mode) });
}
