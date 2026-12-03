// The Workout Diary (UPGRADE_PLAN.md Phase 3.2b): the month calendar and the
// sessions of the selected day, one tap behind the Train tab's "Calendar".
// Same markup, ids and classes as index.html had, so style.css styles it
// unchanged; backButton.js closes it through its .fullscreen-view-close.
//
// Things that stay true from the legacy calendar.js:
//   - Selecting a day inside the month on screen only moves the selection.
//     The grid is keyed by month, so its 42 buttons (and their entrance
//     animation) are rebuilt only when the month changes; a rebuild mid-month
//     flashed every greyed-out day to full opacity.
//   - A dot marks every day with at least one session, kept in step with the
//     cached sessions on every notifyTrainChanged().
import { useSyncExternalStore } from "react";
import { getLocale } from "../../js/i18n.js";
import { lockAppScroll, unlockAppScroll } from "../../js/ui.js";
import { renderTrain } from "../../js/workouts/trainView.js";
import { parseIsoDate, sessionDateSet, sessionsForDate, state, todayIso } from "../../js/workouts/workoutState.js";
import { useLanguage, useT } from "../i18n";
import { monthCells, weekdayLabels } from "./calendarModel";
import { firstOfMonth, getDiary, setDiary, subscribeDiary } from "./diaryStore";
import { closeSession, openSession, startOrOpenSession } from "./logger";
import { deleteSession } from "./sessionActions";
import { notifyTrainChanged } from "./sessionsSignal";
import { useTrainVersion } from "./useTrainVersion";

interface DiarySession {
  id: string;
  name?: string | null;
  calories_burned?: number | null;
  started_at: string;
  sets?: unknown[];
}

/** "5 sets · 18:30" */
function sessionMeta(session: DiarySession, t: ReturnType<typeof useT>): string {
  const time = new Date(session.started_at).toLocaleTimeString(getLocale(), { hour: "numeric", minute: "2-digit" });
  return `${t("workoutDiary.sessionSetsCount", { count: (session.sets || []).length })} · ${time}`;
}

export function openDiary(): void {
  setDiary({ open: true, cursor: firstOfMonth(parseIsoDate(state.selectedDate)) });
  lockAppScroll();
}

export function closeDiary(): void {
  setDiary({ open: false });
  unlockAppScroll();
  closeSession();
  // The diary overlays the Train tab, whose Today card and week strip may
  // both have changed while it was open.
  renderTrain();
}

function selectDate(iso: string): void {
  state.selectedDate = iso;
  const picked = parseIsoDate(iso);
  const { cursor } = getDiary();
  if (picked.getMonth() !== cursor.getMonth() || picked.getFullYear() !== cursor.getFullYear()) {
    setDiary({ cursor: firstOfMonth(picked) });
  }
  closeSession();
  notifyTrainChanged();
}

function moveMonth(delta: number): void {
  const { cursor } = getDiary();
  setDiary({ cursor: new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1) });
}

const CLOSE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

function Calendar({ cursor }: { cursor: Date }) {
  const t = useT();
  useLanguage();
  const locale = getLocale();
  const withSessions = sessionDateSet() as Set<string>;
  const today = todayIso();
  const selected = state.selectedDate;
  return (
    <section className="wd-calendar wk-card" data-accent="workout">
      <div className="wd-calendar-nav">
        <button type="button" className="wd-calendar-nav-btn" id="wd-cal-prev" aria-label={t("workoutDiary.calendarPrevAriaLabel")} onClick={() => moveMonth(-1)}>
          ‹
        </button>
        <span className="wd-calendar-title mono" id="wd-cal-title">
          {cursor.toLocaleDateString(locale, { month: "long", year: "numeric" })}
        </span>
        <button type="button" className="wd-calendar-nav-btn" id="wd-cal-next" aria-label={t("workoutDiary.calendarNextAriaLabel")} onClick={() => moveMonth(1)}>
          ›
        </button>
      </div>
      <div className="wd-calendar-weekdays" id="wd-cal-weekdays">
        {weekdayLabels(locale).map((label) => (
          <span key={label} className="wd-calendar-weekday">
            {label}
          </span>
        ))}
      </div>
      <div className="wd-calendar-grid" id="wd-cal-grid" key={`${cursor.getFullYear()}-${cursor.getMonth()}`}>
        {monthCells(cursor).map(({ date, iso, otherMonth }) => {
          const classes = ["wd-calendar-day"];
          if (otherMonth) classes.push("wd-other-month");
          if (iso === today) classes.push("wd-today");
          if (iso === selected) classes.push("wd-selected");
          return (
            <button key={iso} type="button" className={classes.join(" ")} data-date={iso} aria-pressed={iso === selected} onClick={() => selectDate(iso)}>
              {date.getDate()}
              {withSessions.has(iso) ? <span className="wd-calendar-day-dot" /> : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function DayDetail() {
  const t = useT();
  useLanguage();
  const sessions = sessionsForDate(state.selectedDate) as DiarySession[];
  const open = (id: string) => openSession(id);
  return (
    <section className="wk-card" id="wd-day-detail" data-accent="workout">
      <div className="section-heading">
        <h2 className="mono" id="wd-day-detail-date">
          {parseIsoDate(state.selectedDate).toLocaleDateString(getLocale(), { weekday: "long", month: "long", day: "numeric" })}
        </h2>
        <button type="button" className="section-action-btn wd-start-btn" id="wd-start-workout-btn" onClick={() => void startOrOpenSession()}>
          {t("workoutDiary.startWorkoutBtn")}
        </button>
      </div>
      {sessions.length ? null : (
        <p className="empty-state" id="wd-day-detail-empty">
          <span>{t("workoutDiary.dayDetailEmpty")}</span>
        </p>
      )}
      <ul className="log-list" id="wd-session-list">
        {sessions.map((s) => (
          // A row holding its own delete button cannot itself be a <button>,
          // and every .log-item list in the app opens on a row tap the same way.
          // biome-ignore lint/a11y/useKeyWithClickEvents: parity with every other .log-item list
          <li key={s.id} className="log-item" data-id={s.id} onClick={() => open(s.id)}>
            <div className="log-item-body">
              <div className="log-item-name">{s.name || t("workoutDiary.sessionUntitled")}</div>
              <div className="log-item-meta">{sessionMeta(s, t)}</div>
            </div>
            <div className="log-item-cal">{s.calories_burned ? `${Math.round(s.calories_burned)} kcal` : ""}</div>
            <div className="log-item-actions">
              <button
                type="button"
                data-action="delete-session"
                aria-label={t("workoutDiary.deleteSessionAriaLabel")}
                onClick={(e) => {
                  e.stopPropagation();
                  deleteSession(s.id);
                }}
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
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WorkoutDiary() {
  const t = useT();
  const { open, cursor } = useSyncExternalStore(subscribeDiary, getDiary);
  useTrainVersion();
  return (
    <div id="workout-diary-view" className="fullscreen-view" hidden={!open}>
      <div className="fullscreen-view-header">
        <button type="button" className="fullscreen-view-close" id="workout-diary-close-btn" aria-label={t("workoutDiary.closeAriaLabel")} onClick={closeDiary}>
          {CLOSE_ICON}
        </button>
        <h2>{t("workoutDiary.title")}</h2>
      </div>
      <div className="fullscreen-view-body" id="workout-diary-body">
        {open ? (
          <>
            <Calendar cursor={cursor} />
            <DayDetail />
          </>
        ) : null}
      </div>
    </div>
  );
}
