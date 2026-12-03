// The weekly plan's four sheets (UPGRADE_PLAN.md Phase 3.2d): one weekday's
// plan, "My routines", the routine picker and the routine editor. Same ids,
// markup and classes as index.html and js/workouts/routines.js had, so
// style.css styles them unchanged.
//
// The routine editor reuses js/workouts/exerciseSearch.js, the controller the
// session logger also uses, wired to elements React renders. React never puts
// children in the results container, so the controller owns it; it moves to
// React with the logger in 3.2e, and until then there is one search, not two.
import { type FormEvent, useEffect, useRef, useState } from "react";
import { getLocale } from "../../js/i18n.js";
import { getLanguage } from "../../js/i18n.js";
import { translateExerciseName } from "../../js/exerciseI18n.js";
import { createExerciseSearch } from "../../js/workouts/exerciseSearch.js";
import { Sheet, SheetClose } from "../components/Sheet";
import { useLanguage, useT } from "../i18n";
import { assignRoutine, clearDay, deleteRoutine, saveRoutine, usePlan } from "./planActions";
import { type EditorRow, editorRow, routinePayload, weekdayName, withTarget } from "./planModel";
import {
  closeDay,
  closeEditor,
  closePicker,
  closeRoutinesSheet,
  openEditor,
  openPicker,
  useRoutineSheets,
} from "./routineSheetsStore";
import { loadRoutines, type Routine } from "./weeklyPlan";

const exerciseLabel = (name: string) => translateExerciseName(name, getLanguage()) as string;

// ---------------------------------------------------------------------------
// One weekday
// ---------------------------------------------------------------------------
function PlanDaySheet() {
  const t = useT();
  useLanguage();
  const { selected, dayOpen } = useRoutineSheets();
  const { plan } = usePlan();
  const day = plan.find((d) => d.weekday === selected) ?? null;

  return (
    <Sheet id="plan-day-sheet" open={dayOpen} onClose={closeDay} title={weekdayName(selected, getLocale(), "long")}>
      <div id="plan-day-detail-body">
        {day ? (
          <>
            <div className="plan-day-exercises">
              {day.exercises.length ? (
                day.exercises.map((ex, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a routine may list the same exercise twice; order is the identity
                  <div key={i} className="plan-day-exercise-row">
                    <span className="plan-day-exercise-name">{exerciseLabel(ex.exercise_name)}</span>
                    {ex.target_sets && ex.target_reps ? (
                      <span className="plan-day-exercise-scheme mono">
                        {ex.target_sets}×{ex.target_reps}
                      </span>
                    ) : null}
                  </div>
                ))
              ) : (
                <p className="empty-state">
                  <span>{t("routines.noExercisesYet")}</span>
                </p>
              )}
            </div>
            <div className="plan-day-actions">
              <button type="button" className="section-action-btn" id="plan-day-change-btn" onClick={() => showPicker(selected)}>
                {t("routines.changeBtn")}
              </button>
              <button type="button" className="section-action-btn" id="plan-day-clear-btn" onClick={() => clearDay(selected)}>
                {t("routines.clearBtn")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="empty-state plan-day-empty">
              <span className="empty-state-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M4 12h16M4 9v6M7 8v8M17 8v8M20 9v6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </span>
              <span>{t("routines.emptyDayHint")}</span>
            </p>
            <div className="plan-day-actions">
              <button type="button" className="section-action-btn plan-day-assign-btn" id="plan-day-assign-btn" onClick={() => showPicker(selected)}>
                {t("routines.assignBtn")}
              </button>
            </div>
          </>
        )}
      </div>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// The routine picker: whatever is cached at once, then refreshed behind it
// ---------------------------------------------------------------------------
function showPicker(weekday: number) {
  openPicker(weekday);
  loadRoutines();
}

function RoutinePickerSheet() {
  const t = useT();
  const { pickerFor } = useRoutineSheets();
  const { routines } = usePlan();
  const [busy, setBusy] = useState(false);

  const pick = async (routine: Routine) => {
    if (pickerFor === null || busy) return;
    setBusy(true);
    await assignRoutine(pickerFor, routine);
    setBusy(false);
  };

  return (
    <Sheet id="routine-picker-sheet" open={pickerFor !== null} onClose={closePicker} title={t("routines.pickerTitle")}>
      <div className="wd-exercise-search-results" id="routine-picker-list">
        {routines.length ? (
          routines.map((routine) => (
            <button key={routine.id} type="button" className="wd-exercise-result" disabled={busy} onClick={() => pick(routine)}>
              <span className="wd-exercise-result-name">{routine.name}</span>
              <span className="wd-exercise-result-meta">{t("routines.exerciseCount", { count: routine.exercises.length })}</span>
            </button>
          ))
        ) : (
          <p className="empty-state">
            <span>{t("routines.noRoutinesYet")}</span>
          </p>
        )}
      </div>
      <button
        type="button"
        className="btn btn-ghost-sm btn-block"
        id="routine-picker-new-btn"
        onClick={() => {
          const weekday = pickerFor;
          closePicker();
          openEditor(null, weekday);
        }}
      >
        {t("routines.newRoutineBtn")}
      </button>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// My routines
// ---------------------------------------------------------------------------
function RoutinesSheet() {
  const t = useT();
  const { routinesOpen } = useRoutineSheets();
  const { routines } = usePlan();

  return (
    <Sheet id="routines-sheet" open={routinesOpen} onClose={closeRoutinesSheet} title={t("routines.myRoutinesHeading")}>
      <p className="empty-state" id="plan-routines-empty" hidden={routines.length > 0}>
        <span>{t("routines.noRoutinesYet")}</span>
      </p>
      <div className="wd-set-list" id="plan-routines-list">
        {routines.map((routine) => (
          <div key={routine.id} className="plan-routine-row" data-routine-id={routine.id}>
            <span className="plan-routine-row-name">{routine.name}</span>
            <span className="plan-routine-row-count mono">{t("routines.exerciseCount", { count: routine.exercises.length })}</span>
            <div className="plan-routine-row-actions">
              <button
                type="button"
                className="plan-routine-row-btn"
                data-action="edit"
                aria-label={t("routines.editRoutineAriaLabel", { name: routine.name })}
                onClick={() => openEditor(routine)}
              >
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M4 21l4.5-1L20 8.5a1.5 1.5 0 000-2.1l-1.4-1.4a1.5 1.5 0 00-2.1 0L5 16.5 4 21z"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                className="plan-routine-row-btn plan-routine-row-btn-delete"
                data-action="delete"
                aria-label={t("routines.deleteRoutineAriaLabel", { name: routine.name })}
                onClick={() => deleteRoutine(routine)}
              >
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
          </div>
        ))}
      </div>
      <button type="button" className="btn btn-primary btn-block" id="plan-new-routine-btn" onClick={() => openEditor(null)}>
        {t("routines.newRoutineBtn")}
      </button>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.close")}</SheetClose>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// The routine editor: a name and an ordered list built by tapping
// ---------------------------------------------------------------------------
function RoutineEditorForm({ routine, assignTo }: { routine: Routine | null; assignTo: number | null }) {
  const t = useT();
  useLanguage();
  const [name, setName] = useState(routine?.name ?? "");
  const [rows, setRows] = useState<EditorRow[]>(() => (routine?.exercises ?? []).map((ex, i) => editorRow(ex, i)));
  const [busy, setBusy] = useState(false);
  const nextKey = useRef(rows.length);
  const nameRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  // Focus the name once the sheet has taken focus for itself.
  useEffect(() => {
    nameRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const input = searchRef.current;
    const results = resultsRef.current;
    if (!input || !results) return;
    const search = createExerciseSearch({
      input,
      results,
      onSelect: (exerciseName: string, category: string | null) => {
        const key = nextKey.current++;
        setRows((current) => [...current, editorRow({ exercise_name: exerciseName, category }, key)]);
        search.reset();
      },
    });
    return () => search.reset();
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    const saved = await saveRoutine(routine?.id ?? null, routinePayload(name, rows));
    setBusy(false);
    if (!saved) return;
    closeEditor();
    // Reached through the picker's "+ New routine": finish that flow by
    // scheduling what was just built, rather than sending the user back to
    // the picker to tap it.
    if (!routine && assignTo !== null) await assignRoutine(assignTo, saved);
  };

  return (
    <form id="routine-editor-form" className="add-form" onSubmit={submit}>
      <label className="field">
        <span>{t("routines.nameLabel")}</span>
        <input
          ref={nameRef}
          type="text"
          id="routine-editor-name"
          maxLength={100}
          required
          placeholder={t("routines.namePlaceholder")}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <div className="routine-editor-exercises" id="routine-editor-exercises">
        {rows.map((row, idx) => (
          <div key={row.key} className="routine-exercise-row">
            <span className="routine-exercise-name">{exerciseLabel(row.exercise_name)}</span>
            <input
              type="number"
              className="routine-exercise-target"
              data-field="target_sets"
              min={1}
              max={20}
              value={row.setsText}
              aria-label={t("routines.setsLabel")}
              onChange={(e) => setRows((current) => current.map((r, i) => (i === idx ? withTarget(r, "sets", e.target.value) : r)))}
            />
            <span className="routine-exercise-target-sep">×</span>
            <input
              type="number"
              className="routine-exercise-target"
              data-field="target_reps"
              min={1}
              max={200}
              value={row.repsText}
              aria-label={t("routines.repsLabel")}
              onChange={(e) => setRows((current) => current.map((r, i) => (i === idx ? withTarget(r, "reps", e.target.value) : r)))}
            />
            <button
              type="button"
              className="routine-exercise-remove"
              aria-label={t("routines.removeExerciseAriaLabel", { name: row.exercise_name })}
              onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M6 6l12 12M6 18L18 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        ))}
      </div>
      <p className="empty-state" id="routine-editor-exercises-empty" hidden={rows.length > 0}>
        <span>{t("routines.noExercisesYet")}</span>
      </p>

      <label className="field">
        <span>{t("routines.addExerciseLabel")}</span>
        <input
          ref={searchRef}
          type="text"
          id="routine-exercise-search-input"
          placeholder={t("workoutDiary.exerciseSearchPlaceholder")}
          maxLength={100}
          autoComplete="off"
        />
      </label>
      <div className="wd-exercise-search-results" id="routine-exercise-search-results" ref={resultsRef} />

      <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
        {t("routines.saveBtn")}
      </button>
    </form>
  );
}

function RoutineEditorSheet() {
  const t = useT();
  const { editor } = useRoutineSheets();
  return (
    <Sheet
      id="routine-editor-sheet"
      open={editor.open}
      onClose={closeEditor}
      title={t(editor.routine ? "routines.editorTitleEdit" : "routines.editorTitleNew")}
    >
      {/* Keyed by the open count: every open starts from the routine as
          saved, never from the last visit's unsaved draft. */}
      <RoutineEditorForm key={editor.opens} routine={editor.routine} assignTo={editor.assignTo} />
    </Sheet>
  );
}

export function RoutineSheets() {
  return (
    <>
      <PlanDaySheet />
      <RoutinesSheet />
      <RoutinePickerSheet />
      <RoutineEditorSheet />
    </>
  );
}
