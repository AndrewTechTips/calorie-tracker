// A past day's sheet and the "From Saved" list over it. The state is
// dayDetail.ts's.
import { BookmarkIcon, CalendarIcon, EditIcon, TrashIcon } from "../components/icons";
import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { animateNumber } from "../components/motion";
import { computeDailyTotals } from "../lib/nutritionMath";
import { Sheet, SheetClose } from "../components/Sheet";
import { WorkoutTag } from "../dashboard/JournalList";
import { useT } from "../i18n";
import type { SavedMeal } from "../pantry/pantryModel";
import { useRowEntrance } from "../progress/useRowEntrance";
import { addToDay, chooseSaved, closeDay, editRow, getDayDetail, logSaved, removeRow, rowKey, shortDate, stopChoosing, subscribeDayDetail } from "./dayDetail";
import type { FoodLog } from "./foodLogs";
import { servingsIn } from "./servings";

type Macros = { weight_g: number; protein: number; carbs: number; fats: number };

/** How many new rows at once play their entrance. */
const ENTRANCE_BUDGET = 3;

function FoodIcon() {
  return (
    <div className="log-item-icon">
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M3 2v7a2 2 0 002 2h4a2 2 0 002-2V2M7 2v20M21 15V2a5 5 0 00-5 5v6a2 2 0 002 2h3zm0 0v7"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function useMacroLine() {
  const t = useT();
  return (m: Macros) =>
    `${Math.round(m.weight_g)}g · ${t("dashboard.macroAbbrProtein")}${Math.round(m.protein)} ${t("dashboard.macroAbbrCarbs")}${Math.round(m.carbs)} ${t("dashboard.macroAbbrFats")}${Math.round(m.fats)}`;
}

/** A figure that counts to its new value, but opens at what it is. Its text
 *  is animateNumber's. */
function Stat({ id, label, value, unit = "", opening }: { id: string; label: string; value: number; unit?: string; opening: number }) {
  const node = useRef<HTMLSpanElement>(null);
  const opened = useRef(-1);
  useLayoutEffect(() => {
    if (opened.current !== opening && node.current) node.current.dataset.rawValue = String(value);
    opened.current = opening;
    animateNumber(id, value, unit ? (n: number) => `${Math.round(n)}${unit}` : undefined);
  }, [id, value, unit, opening]);
  return (
    <div className="end-day-stat">
      <span className="end-day-stat-label">{label}</span>
      <span className="end-day-stat-value mono" id={id} ref={node} />
    </div>
  );
}

function Row({ log, isNew, entering, onEntered }: { log: FoodLog; isNew: boolean; entering: boolean; onEntered: () => void }) {
  const t = useT();
  const line = useMacroLine();
  return (
    <li
      className={["log-item", isNew && "log-item-new", entering && "is-inserted"].filter(Boolean).join(" ")}
      data-id={rowKey(log)}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onEntered();
      }}
    >
      <FoodIcon />
      <div className="log-item-body">
        <div className="log-item-name">{log.food_name}</div>
        <div className="log-item-meta">
          <WorkoutTag tag={log.workout_tag} />
          {line(log)}
        </div>
      </div>
      <div className="log-item-cal">{Math.round(log.calories)}</div>
      <div className="log-item-actions">
        <button type="button" data-action="edit" aria-label={t("common.edit")} onClick={() => editRow(log)}>
          <EditIcon />
        </button>
        <button type="button" data-action="delete" aria-label={t("common.delete")} onClick={() => removeRow(log)}>
          <TrashIcon />
        </button>
      </div>
    </li>
  );
}

function SavedRow({ meal }: { meal: SavedMeal }) {
  const t = useT();
  const line = useMacroLine();
  const servings = servingsIn(meal);
  return (
    <li className="log-item day-detail-saved-item" data-id={meal.id}>
      <FoodIcon />
      <div className="log-item-body">
        <div className="log-item-name">{meal.name}</div>
        <div className="log-item-meta">{line(meal)}</div>
        {servings > 1 ? (
          <div className="log-item-meta log-item-servings">{t("saved.servingsCaption", { servings, perServing: Math.round(meal.calories / servings) })}</div>
        ) : null}
      </div>
      <div className="log-item-cal">{Math.round(meal.calories)}</div>
      <button type="button" className="log-item-hit" aria-label={meal.name} onClick={() => logSaved(meal)} />
    </li>
  );
}

export function DaySheet() {
  const t = useT();
  const { date, open, opening, logs, highlight } = useSyncExternalStore(subscribeDayDetail, getDayDetail);
  const totals = useMemo(() => computeDailyTotals(logs as FoodLog[]) as { calories: number; protein: number; carbs: number; fats: number }, [logs]);
  const ids = useMemo(() => logs.map(rowKey), [logs]);
  const { animating, done } = useRowEntrance(ids, ENTRANCE_BUDGET);
  const title = date ? shortDate(date) : t("dayDetail.title");
  return (
    <Sheet id="day-detail-sheet" open={open} onClose={closeDay} label={title}>
      <div className="section-heading">
        <h2 id="day-detail-title">{title}</h2>
        <div className="section-heading-actions">
          <button type="button" id="day-detail-saved-btn" className="section-action-btn" onClick={chooseSaved}>
            {t("dayDetail.fromSavedBtn")}
          </button>
          <button type="button" id="day-detail-add-btn" className="section-action-btn" onClick={addToDay}>
            {t("dayDetail.addBtn")}
          </button>
        </div>
      </div>
      <div className="end-day-stat-grid">
        <Stat id="day-detail-cal" label={t("field.calories")} value={totals.calories} opening={opening} />
        <Stat id="day-detail-protein" label={t("dashboard.protein")} value={totals.protein} unit="g" opening={opening} />
        <Stat id="day-detail-carbs" label={t("dashboard.carbs")} value={totals.carbs} unit="g" opening={opening} />
        <Stat id="day-detail-fats" label={t("dashboard.fats")} value={totals.fats} unit="g" opening={opening} />
      </div>
      <ul id="day-detail-list" className="log-list">
        <li className="empty-state" id="day-detail-empty" hidden={logs.length > 0}>
          <span className="empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" />
              <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </span>
          <span>{t("dayDetail.empty")}</span>
        </li>
        {logs.map((log) => (
          <Row key={rowKey(log)} log={log} isNew={log.id === highlight} entering={animating.has(rowKey(log))} onEntered={() => done(rowKey(log))} />
        ))}
      </ul>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("water.close")}</SheetClose>
    </Sheet>
  );
}

export function SavedPicker() {
  const t = useT();
  const { date, choosing } = useSyncExternalStore(subscribeDayDetail, getDayDetail);
  const day = date ? shortDate(date) : "";
  return (
    <Sheet id="day-detail-saved-sheet" open={choosing !== null} onClose={stopChoosing} title={t("dayDetail.savedPickerTitle", { date: day })}>
      <div className="date-context-pill" id="day-detail-saved-date-pill">
        <CalendarIcon />
        <span id="day-detail-saved-date-pill-text">{t("dayDetail.addingToDate", { date: day })}</span>
      </div>
      <ul id="day-detail-saved-list" className="log-list">
        <li className="empty-state" id="day-detail-saved-empty" hidden={!!choosing?.length}>
          <span className="empty-state-icon" aria-hidden="true">
            <BookmarkIcon />
          </span>
          <span>{t("dayDetail.savedPickerEmpty")}</span>
        </li>
        {choosing?.map((meal) => <SavedRow key={meal.id} meal={meal} />)}
      </ul>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
    </Sheet>
  );
}
