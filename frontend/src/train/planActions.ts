// What the weekly plan's sheets do to the server and to the plan store
// (UPGRADE_PLAN.md Phase 3.2d). Same calls, same toasts, same undo windows as
// js/workouts/routines.js.
import { useSyncExternalStore } from "react";
import { api } from "../api/api";
import { deleteWithUndo } from "../components/deleteWithUndo";
import { showToast } from "../components/toast";
import { putBack } from "../data/undo";
import { t } from "../i18n";
import { closePicker, getRoutineSheets } from "./routineSheetsStore";
import { getPlanState, type PlanDay, type Routine, setPlan, setRoutines, subscribePlan } from "./weeklyPlan";

export function usePlan() {
  return useSyncExternalStore(subscribePlan, getPlanState);
}

function errorText(err: unknown): string {
  return (err instanceof Error && err.message) || t("routines.toastError");
}

/** Schedules `routine` on `weekday`. Resolves true when it was saved. */
export async function assignRoutine(weekday: number, routine: Routine): Promise<boolean> {
  try {
    const saved = (await api.assignWeeklyPlanDay(weekday, routine.id)) as PlanDay;
    setPlan([...getPlanState().plan.filter((d) => d.weekday !== weekday), saved]);
    // Only the picker that asked for this day closes; a newer one stays.
    if (getRoutineSheets().pickerFor === weekday) closePicker();
    showToast(t("routines.toastDayAssigned", { name: routine.name }), "success");
    return true;
  } catch (err) {
    showToast(errorText(err), "error");
    return false;
  }
}

export function clearDay(weekday: number): void {
  const previous = getPlanState().plan;
  deleteWithUndo({
    removeNow: () => setPlan(getPlanState().plan.filter((d) => d.weekday !== weekday)),
    restore: () => setPlan(putBack(getPlanState().plan, previous, weekday, (d) => d.weekday)),
    callDelete: () => api.clearWeeklyPlanDay(weekday),
    removedToastKey: "routines.toastDayCleared",
    revertToastKey: "routines.toastError",
  });
}

export function deleteRoutine(routine: Routine): void {
  const { routines: previousRoutines, plan: previousPlan } = getPlanState();
  deleteWithUndo({
    removeNow: () => {
      // The backend cascade-deletes the days that ran it; mirror that here
      // rather than refetch the plan.
      setRoutines(getPlanState().routines.filter((r) => r.id !== routine.id));
      setPlan(getPlanState().plan.filter((d) => d.routine_id !== routine.id));
    },
    restore: () => {
      const now = getPlanState();
      setRoutines(putBack(now.routines, previousRoutines, routine.id));
      // Its days come back, except one given to another routine meanwhile.
      const lost = previousPlan.filter((d) => d.routine_id === routine.id);
      setPlan(lost.reduce((plan, d) => putBack(plan, previousPlan, d.weekday, (x) => x.weekday), now.plan));
    },
    callDelete: () => api.deleteRoutine(routine.id),
    removedToastKey: "routines.toastRoutineDeleted",
    revertToastKey: "routines.toastError",
  });
}

/** Creates (`id` null) or updates a routine. Returns the saved row, or null
 *  after showing the error. */
export async function saveRoutine(id: string | null, payload: { name: string; exercises: unknown[] }): Promise<Routine | null> {
  try {
    const saved = (id ? await api.updateRoutine(id, payload) : await api.createRoutine(payload)) as Routine;
    const { routines, plan } = getPlanState();
    if (id) {
      setRoutines(routines.map((r) => (r.id === saved.id ? saved : r)));
      setPlan(plan.map((d) => (d.routine_id === saved.id ? { ...d, routine_name: saved.name, exercises: saved.exercises } : d)));
    } else {
      setRoutines([...routines, saved]);
    }
    showToast(t("routines.toastRoutineSaved"), "success");
    return saved;
  } catch (err) {
    showToast(errorText(err), "error");
    return null;
  }
}
