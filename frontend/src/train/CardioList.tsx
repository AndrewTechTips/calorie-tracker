// The cardio logged against the open session (UPGRADE_PLAN.md Phase 3.2c),
// inside the session logger (SessionLogger.tsx renders it). Same markup and
// classes as js/workouts/cardioList.js rendered.
//
// Each row states its own provenance, exactly as the sheet's live preview
// does: a treadmill priced by the ACSM equation and an elliptical priced from
// a MET band must not look equally certain. Tapping a row reopens the sheet on
// it; deleting goes through the shared undo toast, like deleting a session.
import { api } from "../api/api";
import { deleteWithUndo } from "../components/deleteWithUndo";
import { useT } from "../i18n";
import { machineLabelKey, paramsSummary, type StoredCardio } from "./cardioModel";
import { withTrain } from "./lazy";
import { activeSessionId } from "./logger";
import { putBack } from "../data/undo";
import { applySession } from "./reconcile";
import { findSession } from "./sessionsStore";
import { useSessions } from "./useSessions";

interface SessionWithCardio {
  id: string;
  cardio?: StoredCardio[];
}

function remove(entry: StoredCardio) {
  const session = findSession(activeSessionId()) as SessionWithCardio | null;
  if (!session) return;
  deleteWithUndo({
    removeNow: () => {
      const current = findSession(session.id) as SessionWithCardio | null;
      if (!current) return;
      applySession({ ...current, cardio: (current.cardio || []).filter((c) => c.id !== entry.id) });
    },
    restore: () => {
      const current = findSession(session.id) as SessionWithCardio | null;
      if (current) applySession({ ...current, cardio: putBack(current.cardio || [], session.cardio || [], entry.id) });
    },
    // The DELETE answers with the whole recomputed session, so the burn
    // reconciles from the server's figure, not from the local subtraction.
    callDelete: async () => {
      const saved = await api.deleteCardio(entry.id);
      if (saved) applySession(saved);
    },
    removedToastKey: "cardio.toastDeleted",
    revertToastKey: "workoutDiary.toastError",
  });
}

export function CardioList() {
  const t = useT();
  useSessions();
  const session = findSession(activeSessionId()) as SessionWithCardio | null;
  const rows = session?.cardio || [];
  // Nothing at all rather than an empty panel: a strength session has no
  // cardio, and the logger should hold only what is being logged.
  if (!rows.length) return null;
  return (
    <section className="wd-cardio-section" id="wd-cardio-section">
      <p className="wk-card-label">{t("cardio.sessionLabel")}</p>
      <div className="wd-cardio-list" id="wd-cardio-list">
        {rows.map((row) => {
          const key = machineLabelKey(row.machine);
          const meta = [t("cardio.overMinutes", { minutes: Math.round(row.duration_minutes || 0) }), paramsSummary(row.params, (k) => t(k as "cardio.fieldResistance"))]
            .filter(Boolean)
            .join(" · ");
          return (
            <div key={row.id} className="wd-cardio-row" data-cardio-id={row.id} data-estimate={String(Boolean(row.is_estimate))}>
              <button type="button" className="wd-cardio-main" data-action="edit" onClick={() => withTrain((m) => m.openCardio(row))}>
                <span className="wd-cardio-name">{key ? t(key as "cardio.machineBike") : row.machine || "—"}</span>
                <span className="wd-cardio-meta">{meta}</span>
                <span className="wd-cardio-provenance">{row.is_estimate ? t("cardio.roughEstimate") : t("cardio.basisNet")}</span>
              </button>
              <span className="wd-cardio-kcal mono">{Math.round(row.calories_burned || 0)}</span>
              <button type="button" className="wd-cardio-delete" data-action="delete" aria-label={t("cardio.deleteAria")} onClick={() => remove(row)}>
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
          );
        })}
      </div>
    </section>
  );
}
