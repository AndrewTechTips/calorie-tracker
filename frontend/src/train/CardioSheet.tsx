// The cardio sheet (UPGRADE_PLAN.md Phase 3.2c): machine picker, per-machine
// inputs, a live estimate that carries its own provenance, optional interval
// segments. Same classes as js/workouts/cardio.js rendered, so style.css
// styles it unchanged.
//
// The estimate is computed locally (js/workouts/cardioMath.js) so it moves as
// the inputs do; what is SAVED is always the backend's own figure.
import { type ReactNode, useState } from "react";
import { api } from "../../js/api.js";
import { showToast, vibrate } from "../../js/ui.js";
import { estimateSegments } from "../../js/workouts/cardioMath.js";
import { sessionsForDate, todayIso } from "../../js/workouts/workoutState.js";
import { Sheet, SheetClose } from "../components/Sheet";
import { useT } from "../i18n";
import { useBodyweight } from "./bodyweight";
import {
  blankSegment,
  DURATION_FIELD,
  type FormSegment,
  hasDuration,
  MACHINES,
  MAX_SEGMENTS,
  type MachineField,
  machineById,
  segmentPayload,
} from "./cardioModel";
import { closeCardioSheet, useCardioSheet } from "./cardioSheetStore";
import { applySession } from "./reconcile";

interface SavedSession {
  id: string;
  calories_burned?: number | null;
}

function Field({ field, value, onChange }: { field: MachineField; value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <label className="cardio-field">
      <span className="cardio-field-label">
        {t(field.labelKey as "cardio.fieldSpeed")}
        {field.suffix ? (
          <>
            {" "}
            <span className="cardio-field-suffix">{field.suffix}</span>
          </>
        ) : null}
      </span>
      <input
        type="number"
        inputMode="decimal"
        step={field.step}
        min={field.min}
        max={field.max}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
    </label>
  );
}

function CardioForm({ initial, editingId, footer }: { initial: FormSegment[]; editingId: string | null; footer: ReactNode }) {
  const t = useT();
  const bodyweightKg = useBodyweight();
  const [segments, setSegments] = useState<FormSegment[]>(initial);
  const [saving, setSaving] = useState(false);
  const editing = editingId !== null;
  const currentMachine = segments[0]?.machine || "treadmill";

  const update = (index: number, change: (s: FormSegment) => FormSegment) =>
    setSegments((list) => list.map((s, i) => (i === index ? change(s) : s)));

  // Switching machine replaces the FIRST segment only: silently rewriting a
  // carefully-entered interval list because the picker was tapped would be
  // the worse surprise.
  const pickMachine = (id: string) => setSegments((list) => [blankSegment(id), ...list.slice(1)]);
  // A new segment inherits the last machine: intervals are one machine at
  // different efforts.
  const addSegment = () => setSegments((list) => [...list, blankSegment(list[list.length - 1]?.machine || "treadmill")]);

  // Priced from the same numbers the save would send.
  const estimate = estimateSegments(segments.map(segmentPayload), bodyweightKg, { net: true }) as { kcal: number; minutes: number; isEstimate: boolean };
  // The provenance line names the basis and the bodyweight, and says so
  // plainly when any segment fell back to a band or an extrapolation.
  const provenance =
    (estimate.isEstimate ? `${t("cardio.roughEstimate")} · ` : "") +
    [t("cardio.basisNet"), t("cardio.atBodyweight", { kg: Math.round(bodyweightKg) })].join(" · ");

  const save = async () => {
    if (saving) return;
    const usable = segments.filter(hasDuration);
    if (!usable.length) {
      showToast(t("cardio.needDuration"), "error");
      return;
    }
    setSaving(true);
    try {
      if (editingId !== null) {
        // A correction PATCHes its row; the server re-prices it from these
        // inputs against the current bodyweight and answers with the session.
        const saved: SavedSession = await api.updateCardio(editingId, { ...segmentPayload(usable[0] as FormSegment), net: true });
        applySession(saved);
        vibrate(12);
        closeCardioSheet();
        showToast(t("cardio.toastUpdated", { kcal: Math.round(saved.calories_burned || 0) }), "success");
        return;
      }
      // Cardio attaches to a session. Reuse today's open one: a bike finisher
      // after a lift belongs to the same session, not a second one beside it.
      let session = (sessionsForDate(todayIso()) as { id: string; ended_at?: string | null }[]).find((s) => !s.ended_at) || null;
      if (!session) {
        session = await api.createWorkoutSession({ session_date: todayIso() });
        if (session) applySession(session, { persist: false });
      }
      if (!session) throw new Error(t("workoutDiary.toastError"));
      const saved: SavedSession = await api.addCardio(session.id, { segments: usable.map(segmentPayload), net: true });
      applySession(saved);
      vibrate(12);
      closeCardioSheet();
      showToast(t("cardio.toastLogged", { kcal: Math.round(saved.calories_burned || 0) }), "success");
    } catch (err) {
      showToast((err as Error)?.message || t("workoutDiary.toastError"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="cardio-machines" id="cardio-machines" role="radiogroup" aria-label={t("cardio.machineAria")}>
        {MACHINES.map((m) => (
          // biome-ignore lint/a11y/useSemanticElements: a styled radio button, as before
          <button
            key={m.id}
            type="button"
            className={m.id === currentMachine ? "cardio-machine cardio-machine-active" : "cardio-machine"}
            role="radio"
            aria-checked={m.id === currentMachine}
            data-machine={m.id}
            onClick={() => pickMachine(m.id)}
          >
            <span className="cardio-machine-icon" aria-hidden="true">
              {m.icon}
            </span>
            <span className="cardio-machine-label">{t(m.labelKey as "cardio.machineBike")}</span>
          </button>
        ))}
      </div>

      <div id="cardio-segments">
        {segments.map((segment, index) => {
          const machine = machineById(segment.machine);
          return (
            // Segments have no identity of their own; removing one re-keys the
            // rest, which only matters for focus, and a removal moves focus anyway.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <div className="cardio-segment" key={`${index}-${segment.machine}`}>
              {segments.length > 1 ? (
                <div className="cardio-segment-head">
                  <span className="cardio-segment-label">{t("cardio.segmentLabel", { n: index + 1 })}</span>
                  <button
                    type="button"
                    className="cardio-segment-remove"
                    aria-label={t("cardio.removeSegmentAria")}
                    onClick={() => setSegments((list) => list.filter((_, i) => i !== index))}
                  >
                    ×
                  </button>
                </div>
              ) : null}
              <div className="cardio-field-grid">
                {machine.fields.map((field) => (
                  <Field
                    key={field.key}
                    field={field}
                    value={segment.params[field.key] ?? ""}
                    onChange={(v) => update(index, (s) => ({ ...s, params: { ...s.params, [field.key]: v } }))}
                  />
                ))}
                <Field field={DURATION_FIELD} value={segment.duration} onChange={(v) => update(index, (s) => ({ ...s, duration: v }))} />
              </div>
            </div>
          );
        })}
      </div>

      {/* An edit corrects ONE stored row, so it cannot offer more segments:
          they would have to be silently created or silently dropped. */}
      {editing || segments.length >= MAX_SEGMENTS ? null : (
        <button type="button" className="btn btn-ghost-sm btn-block" id="cardio-add-segment-btn" onClick={addSegment}>
          {t("cardio.addSegmentBtn")}
        </button>
      )}

      <div className="cardio-estimate" id="cardio-estimate" aria-live="polite" data-estimate={String(estimate.isEstimate)}>
        <div className="cardio-estimate-main">
          <span className="cardio-estimate-kcal mono" id="cardio-estimate-kcal">
            {estimate.kcal > 0 ? `${Math.round(estimate.kcal)} kcal` : "—"}
          </span>
          <span className="cardio-estimate-met mono" id="cardio-estimate-met">
            {estimate.minutes > 0 ? t("cardio.overMinutes", { minutes: Math.round(estimate.minutes) }) : ""}
          </span>
        </div>
        <p className="cardio-estimate-provenance" id="cardio-estimate-provenance">
          {provenance}
        </p>
      </div>

      <button type="button" className="btn btn-primary btn-block" id="cardio-save-btn" disabled={saving} onClick={save}>
        {t(editing ? "cardio.saveEditBtn" : "cardio.saveBtn")}
      </button>
      {footer}
    </>
  );
}

export function CardioSheet() {
  const t = useT();
  const { open, opens, initial, editingId } = useCardioSheet();
  return (
    <Sheet id="cardio-sheet" open={open} onClose={closeCardioSheet} title={t(editingId !== null ? "cardio.editTitle" : "cardio.title")}>
      <CardioForm
        key={opens}
        initial={initial}
        editingId={editingId}
        footer={<SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>}
      />
    </Sheet>
  );
}
