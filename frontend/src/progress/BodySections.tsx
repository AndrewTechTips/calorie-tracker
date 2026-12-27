// The Weight detail sheet's two React halves (was
// the body half of js/progress.js): the weight block (current weight, the
// log form, the trend chart, the history) and the body-measurements block
// (the filter, a chart for one name, the history), plus the add/edit
// measurement sheet. The weight forecast between them is AnalyticsBlocks.tsx's;
// all of it sits in DetailSheet.tsx.
//
// The two histories are never trimmed to the retention window, so they grow
// for the life of the account: the row lists are memoised on the data
// itself, and the store keeps the old array when a refetch brings the same
// rows, so opening the sheet re-measures the charts without rebuilding a
// single row.
//
// The "show more" toggles are collapsibleList.ts's: updateCollapsibleList() and its FLIP
// set the list's classes and max-height and the toggle's hidden state and
// label, and React never re-applies those props because they never change.
import { type FormEvent, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/api";
import { computeWeightVerdict } from "../lib/nutritionMath";
import { deleteWithUndo } from "../components/deleteWithUndo";
import { showToast } from "../components/toast";
import { updateCollapsibleList, wireCollapsibleListToggle } from "../components/collapsibleList";
import { drawTrendLine, setSvgHidden } from "../lib/charts";
import { Sheet, SheetClose } from "../components/Sheet";
import { putBack } from "../data/undo";
import { t } from "../i18n";
import {
  dateInputValue,
  distinctMeasurementNames,
  type MeasurementDraft,
  type MeasurementEntry,
  measurementPayload,
  signed,
  timeInputValue,
  trendClass,
  type WeightEntry,
  weightStat,
} from "./bodyMath";
import {
  closeMeasurementSheet,
  getBody,
  openMeasurementSheet,
  refreshBody,
  setMeasurementFilter,
  setMeasurements,
  setWeights,
  useBody,
} from "./bodyStore";
import { type ProgressT, useLocale, usePT } from "./i18n";
import { useRowEntrance } from "./useRowEntrance";
import { drawWeightTrendChart } from "./weightChart";

const NO_WEIGHTS: WeightEntry[] = [];
const NO_MEASUREMENTS: MeasurementEntry[] = [];
/** collapsibleList.ts's collapsed window for these lists: the rows that can be seen
 *  arriving. */
const ENTRANCE_BUDGET = 3;

const errorMessage = (err: unknown) => (err instanceof Error && err.message) || "";

function DeleteIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a1 1 0 001 1h6a1 1 0 001-1V7"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 20l4-1 11-11-3-3L5 16l-1 4z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/** The "show more" button under a list, driven by collapsibleList.ts. */
function CollapseToggle({ id, listId }: { id: string; listId: string }) {
  useEffect(() => wireCollapsibleListToggle(listId, id), [listId, id]);
  return (
    <button type="button" className="list-collapse-toggle" id={id} hidden aria-expanded="false">
      <span className="list-collapse-toggle-label" />
      <svg className="list-collapse-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Weight
// ---------------------------------------------------------------------------

function WeightStat({ entries, pt }: { entries: readonly WeightEntry[]; pt: ProgressT }) {
  const stat = weightStat(entries);
  // computeWeightVerdict reads oldest first.
  const verdict = useMemo(() => computeWeightVerdict([...entries].reverse()) as { kind: string; ratePerWeek: number }, [entries]);
  const delta = stat?.delta ?? null;
  const rate = stat?.rate ?? null;
  return (
    <div className="weight-current-stat" id="weight-current-stat" hidden={!stat}>
      <span className="weight-current-value mono" id="weight-current-value">
        {stat ? `${stat.latest} kg` : ""}
      </span>
      <span className={`weight-current-delta mono${delta === null ? "" : trendClass(delta)}`} id="weight-current-delta">
        {delta === null ? "" : delta === 0 ? pt("progress.noChange") : `${signed(delta)} kg ${pt("progress.vsLast")}`}
      </span>
      <span
        className={`weight-current-delta weight-trend-rate mono${rate === null ? "" : trendClass(rate)}`}
        id="weight-trend-rate"
        hidden={rate === null}
      >
        {rate === null ? "" : pt("progress.weightTrendRate", { rate: signed(rate) })}
      </span>
      <p className="weight-verdict" id="weight-verdict" hidden={verdict.kind === "insufficient"} data-kind={verdict.kind}>
        {verdict.kind === "insufficient"
          ? ""
          : verdict.kind === "steady"
            ? pt("progress.weightVerdictSteady")
            : pt(verdict.kind === "down" ? "progress.weightVerdictDown" : "progress.weightVerdictUp", {
                rate: verdict.ratePerWeek,
              })}
      </p>
    </div>
  );
}

function WeightForm({ pt }: { pt: ProgressT }) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const weightKg = Number(value);
    if (!weightKg || weightKg <= 0 || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await api.addWeight(weightKg);
      setValue("");
      showToast(t("toast.weightLogged"), "success");
      await refreshBody();
    } catch (err) {
      showToast(errorMessage(err) || t("toast.couldNotLogWeight"), "error");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <form id="weight-form" className="weight-form" onSubmit={submit}>
      <input
        type="number"
        id="weight-input"
        step="0.1"
        min="1"
        max="500"
        required
        placeholder={pt("progress.weightInputPlaceholder")}
        inputMode="decimal"
        aria-label={pt("progress.weightSectionTitle")}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button type="submit" className="btn btn-primary" disabled={saving}>
        {pt("progress.logWeightBtn")}
      </button>
    </form>
  );
}

function deleteWeight(id: string) {
  const previous = getBody().weights;
  if (!previous) return;
  deleteWithUndo({
    removeNow: () => setWeights((getBody().weights ?? []).filter((w) => w.id !== id)),
    restore: () => setWeights(putBack(getBody().weights ?? [], previous, id)),
    callDelete: () => api.deleteWeight(id),
    removedToastKey: "toast.removed",
    revertToastKey: "toast.couldNotDeleteEntryRestored",
  });
}

const WeightRows = memo(function WeightRows({ entries, locale }: { entries: readonly WeightEntry[]; locale: string }) {
  const ids = useMemo(() => entries.map((e) => e.id), [entries]);
  const { animating, done } = useRowEntrance(ids, ENTRANCE_BUDGET);
  const deleteLabel = t("common.delete");
  return (
    <>
      {entries.map((entry) => (
        <li
          key={entry.id}
          data-id={entry.id}
          className={animating.has(entry.id) ? "log-item is-inserted" : "log-item"}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) done(entry.id);
          }}
        >
          <div className="log-item-body">
            <div className="log-item-name">{entry.weight_kg} kg</div>
            <div className="log-item-meta">
              {new Date(entry.logged_at).toLocaleDateString(locale, { month: "short", day: "numeric" })}
            </div>
          </div>
          <div className="log-item-actions">
            <button type="button" data-action="delete-weight" aria-label={deleteLabel} onClick={() => deleteWeight(entry.id)}>
              <DeleteIcon />
            </button>
          </div>
        </li>
      ))}
    </>
  );
});

export function WeightSection() {
  const { weights, layout } = useBody();
  const entries = weights ?? NO_WEIGHTS;
  const pt = usePT();
  const locale = useLocale();
  const chartRef = useRef<SVGSVGElement>(null);
  // A dual-line chart needs two points to draw between; the legend goes with it.
  const chartable = entries.length >= 2;

  // After the rows are in: the collapsed height and the toggle's label, then
  // the chart (it measures the width it is laid out at).
  // biome-ignore lint/correctness/useExhaustiveDependencies: layout and locale are why it runs again
  useLayoutEffect(() => {
    updateCollapsibleList("weight-list", "weight-list-toggle");
    const svg = chartRef.current;
    if (!svg) return;
    // React's SVG props have no `hidden`; set before the first paint.
    setSvgHidden(svg, !chartable);
    if (chartable) drawWeightTrendChart(svg, [...entries].reverse());
  }, [entries, chartable, layout, locale]);

  return (
    <>
      <WeightStat entries={entries} pt={pt} />
      <WeightForm pt={pt} />
      <svg ref={chartRef} id="weight-trend-chart" className="trend-chart" viewBox="0 0 320 140" aria-hidden="true" />
      <div className="chart-legend" id="weight-chart-legend" hidden={!chartable}>
        <span className="chart-legend-item">
          <span className="chart-legend-dash chart-legend-dash-raw" aria-hidden="true" />
          <span>{pt("progress.legendRawWeight")}</span>
        </span>
        <span className="chart-legend-item">
          <span className="chart-legend-dash chart-legend-dash-smoothed" aria-hidden="true" />
          <span>{pt("progress.legendSmoothedWeight")}</span>
        </span>
      </div>
      <ul id="weight-list" className="log-list">
        <li className="empty-state" id="weight-empty" hidden={entries.length > 0}>
          <span className="empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" strokeWidth="1.6" />
              <path d="M12 9v3l2 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span>{pt("progress.weightEmpty")}</span>
        </li>
        <WeightRows entries={entries} locale={locale} />
      </ul>
      <CollapseToggle id="weight-list-toggle" listId="weight-list" />
    </>
  );
}

// ---------------------------------------------------------------------------
// Body measurements
// ---------------------------------------------------------------------------

function deleteMeasurement(id: string) {
  const previous = getBody().measurements;
  if (!previous) return;
  deleteWithUndo({
    removeNow: () => setMeasurements((getBody().measurements ?? []).filter((m) => m.id !== id)),
    restore: () => setMeasurements(putBack(getBody().measurements ?? [], previous, id)),
    callDelete: () => api.deleteMeasurement(id),
    removedToastKey: "toast.removed",
    revertToastKey: "toast.couldNotDeleteEntryRestored",
  });
}

const MeasurementRows = memo(function MeasurementRows({
  entries,
  locale,
}: {
  entries: readonly MeasurementEntry[];
  locale: string;
}) {
  const ids = useMemo(() => entries.map((e) => e.id), [entries]);
  const { animating, done } = useRowEntrance(ids, ENTRANCE_BUDGET);
  const editLabel = t("common.edit");
  const deleteLabel = t("common.delete");
  return (
    <>
      {entries.map((entry) => {
        const when = new Date(entry.logged_at);
        const date = when.toLocaleDateString(locale, { month: "short", day: "numeric" });
        const time = when.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
        return (
          <li
            key={entry.id}
            data-id={entry.id}
            className={animating.has(entry.id) ? "log-item is-inserted" : "log-item"}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget) done(entry.id);
            }}
          >
            <div className="log-item-body">
              <div className="log-item-name">{entry.name}</div>
              <div className="log-item-meta">
                {date}, {time}
              </div>
            </div>
            <div className="log-item-cal">
              {entry.value}
              {entry.unit}
            </div>
            <div className="log-item-actions">
              <button
                type="button"
                data-action="edit-measurement"
                aria-label={editLabel}
                onClick={() => openMeasurementSheet(entry)}
              >
                <EditIcon />
              </button>
              <button
                type="button"
                data-action="delete-measurement"
                aria-label={deleteLabel}
                onClick={() => deleteMeasurement(entry.id)}
              >
                <DeleteIcon />
              </button>
            </div>
          </li>
        );
      })}
    </>
  );
});

export function MeasurementsSection() {
  const { measurements, filter, layout } = useBody();
  const all = measurements ?? NO_MEASUREMENTS;
  const pt = usePT();
  const locale = useLocale();
  const chartRef = useRef<SVGSVGElement>(null);
  const names = useMemo(() => distinctMeasurementNames(all), [all]);
  const entries = useMemo(() => (filter ? all.filter((e) => e.name === filter) : all), [all, filter]);
  // A line only means something for one name ("Waist" and "Bicep" on one
  // line would not), with two points to draw it between.
  const chartable = Boolean(filter) && entries.length >= 2;

  // biome-ignore lint/correctness/useExhaustiveDependencies: layout and locale are why it runs again
  useLayoutEffect(() => {
    updateCollapsibleList("measurement-list", "measurement-list-toggle");
    const svg = chartRef.current;
    if (!svg) return;
    setSvgHidden(svg, !chartable);
    if (chartable) drawTrendLine(svg, [...entries].reverse(), "value");
  }, [entries, chartable, layout, locale]);

  return (
    <>
      <div className="pd-block-head">
        <h3 className="pd-block-title">{pt("measurements.sectionTitle")}</h3>
        <button type="button" id="new-measurement-btn" className="section-action-btn" onClick={() => openMeasurementSheet()}>
          {pt("measurements.newBtn")}
        </button>
      </div>
      <label className="field measurement-filter-field">
        <span>{pt("measurements.filterLabel")}</span>
        <select id="measurement-filter" value={filter} onChange={(e) => setMeasurementFilter(e.target.value)}>
          <option value="">{pt("measurements.filterAll")}</option>
          {names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <svg ref={chartRef} id="measurement-trend-chart" className="trend-chart" viewBox="0 0 320 140" aria-hidden="true" />
      <ul id="measurement-list" className="log-list">
        <li className="empty-state" id="measurement-empty" hidden={entries.length > 0}>
          <span className="empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="8" y="3" width="8" height="18" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
              <path d="M8 7.5h3M8 11.5h4M8 15.5h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </span>
          <span>{pt("measurements.empty")}</span>
        </li>
        <MeasurementRows entries={entries} locale={locale} />
      </ul>
      <CollapseToggle id="measurement-list-toggle" listId="measurement-list" />
    </>
  );
}

// ---------------------------------------------------------------------------
// The add/edit measurement sheet
// ---------------------------------------------------------------------------

function draftFor(entry: MeasurementEntry | null): MeasurementDraft {
  const when = entry ? new Date(entry.logged_at) : new Date();
  return {
    name: entry?.name ?? "",
    value: entry ? String(entry.value) : "",
    unit: entry?.unit || "cm",
    date: dateInputValue(when),
    time: timeInputValue(when),
  };
}

function MeasurementForm({ entry, names }: { entry: MeasurementEntry | null; names: readonly string[] }) {
  const pt = usePT();
  const [draft, setDraft] = useState(() => draftFor(entry));
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const field = (key: keyof MeasurementDraft) => ({
    value: draft[key],
    onChange: (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value })),
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const payload = measurementPayload(draft);
    if (!payload || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (entry) {
        await api.updateMeasurement(entry.id, payload);
        showToast(t("toast.updated"), "success");
      } else {
        await api.addMeasurement(payload);
        showToast(t("toast.measurementLogged"), "success");
      }
      closeMeasurementSheet();
      await refreshBody();
    } catch (err) {
      showToast(errorMessage(err) || t("toast.couldNotLogMeasurement"), "error");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <form id="measurement-form" className="add-form" onSubmit={submit}>
      <label className="field">
        <span>{pt("measurements.nameLabel")}</span>
        <input
          type="text"
          id="measurement-name"
          list="measurement-name-options"
          maxLength={60}
          required
          placeholder={pt("measurements.namePlaceholder")}
          {...field("name")}
        />
        <datalist id="measurement-name-options">
          {names.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </label>
      <div className="field-row">
        <label className="field">
          <span>{pt("measurements.valueLabel")}</span>
          <input type="number" id="measurement-value" min="0.1" max="999" step="0.1" required inputMode="decimal" {...field("value")} />
        </label>
        <label className="field measurement-unit-field">
          <span>{pt("measurements.unitLabel")}</span>
          <input type="text" id="measurement-unit" maxLength={10} placeholder="cm" {...field("unit")} />
        </label>
      </div>
      <div className="field-row">
        <label className="field">
          <span>{pt("measurements.dateLabel")}</span>
          <input type="date" id="measurement-date" required {...field("date")} />
        </label>
        <label className="field">
          <span>{pt("measurements.timeLabel")}</span>
          <input type="time" id="measurement-time" required {...field("time")} />
        </label>
      </div>
      <button type="submit" className="btn btn-primary btn-block" id="measurement-submit-btn" disabled={saving}>
        {pt("measurements.saveBtn")}
      </button>
      <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
    </form>
  );
}

export function MeasurementSheet() {
  const { sheetOpen, editing, sheetSession, measurements } = useBody();
  const pt = usePT();
  const names = useMemo(() => distinctMeasurementNames(measurements ?? NO_MEASUREMENTS), [measurements]);
  return (
    <Sheet
      id="measurement-sheet"
      open={sheetOpen}
      onClose={closeMeasurementSheet}
      title={editing ? pt("measurements.editTitle") : pt("measurements.addTitle")}
    >
      <MeasurementForm key={sheetSession} entry={editing} names={names} />
    </Sheet>
  );
}
