// Settings → Daily targets and the "Calculate my targets" sheet
// (UPGRADE_PLAN.md Phase 3.1c-4). Same markup, ids and classes as
// index.html had, so style.css styles it unchanged.
//
// The form is a draft: it is seeded from the saved targets each time
// Settings opens, the calculator only fills it in, and nothing reaches the
// server until "Save targets". The goal (Cut/Maintain/Bulk) is chosen in the
// calculator, next to the inputs it feeds; the form shows it read-only and
// saves it with everything else.
//
// A save writes the server's answer into the shared boot cache, which
// app.js applies to its state and renders, so this never imports app.js.
import { type FormEvent, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../../js/api.js";
import { calculateTargets } from "../../js/nutritionMath.js";
import { closeSheet, setGreeting, showToast, vibrate } from "../../js/ui.js";
import type { components } from "../api/schema";
import { SegmentedToggle } from "../components/SegmentedToggle";
import { Sheet, SheetClose } from "../components/Sheet";
import { bootKeys, queryClient } from "../data/queryClient";
import { type CoreKey, useT } from "../i18n";
import { useBootData } from "../react/island";
import { useSettingsOpens } from "./settingsSession";

type Targets = components["schemas"]["TargetsResponse"];
export type Goal = "cut" | "maintain" | "bulk";
type Sex = "male" | "female";
type Activity = "sedentary" | "light" | "moderate" | "active" | "very_active";

const GOAL_LABEL_KEYS = { cut: "settings.goalCutShort", maintain: "settings.goalMaintainShort", bulk: "settings.goalBulkShort" } as const;
const ACTIVITY_KEYS = {
  sedentary: "calculator.activitySedentary",
  light: "calculator.activityLight",
  moderate: "calculator.activityModerate",
  active: "calculator.activityActive",
  very_active: "calculator.activityVeryActive",
} as const satisfies Record<Activity, CoreKey>;

export const AUTO_BALANCE_KEY = "ironlog_target_auto_balance";

function readAutoBalance(): boolean {
  try {
    return localStorage.getItem(AUTO_BALANCE_KEY) !== "0"; // on by default
  } catch {
    return true;
  }
}

function writeAutoBalance(on: boolean): void {
  try {
    localStorage.setItem(AUTO_BALANCE_KEY, on ? "1" : "0");
  } catch {
    /* private mode: the choice lasts for this visit only */
  }
}

/** Total calories from macros at 4/4/9 kcal per gram. */
export function caloriesFromMacros(protein: string, carbs: string, fats: string): number {
  return Math.round((Number(protein) || 0) * 4 + (Number(carbs) || 0) * 4 + (Number(fats) || 0) * 9);
}

interface Biometrics {
  age: number | null;
  height_cm: number | null;
  biological_sex: Sex | null;
  activity_level: Activity;
}

interface Draft {
  calories: string;
  protein: string;
  carbs: string;
  fats: string;
  fiber: string;
  water: string;
}

const str = (value: number | null | undefined) => (value == null ? "" : String(value));

function draftFrom(targets: Targets | undefined): Draft {
  return {
    calories: str(targets?.daily_calories),
    protein: str(targets?.daily_protein),
    carbs: str(targets?.daily_carbs),
    fats: str(targets?.daily_fats),
    fiber: str(targets?.daily_fiber),
    water: str(targets?.daily_water_ml),
  };
}

function biometricsFrom(targets: Targets | undefined): Biometrics {
  return {
    age: targets?.age ?? null,
    height_cm: targets?.height_cm ?? null,
    biological_sex: (targets?.biological_sex as Sex | null | undefined) ?? null,
    activity_level: (targets?.activity_level as Activity | null | undefined) || "moderate",
  };
}

/** The collapsed header's glance: today's target, "Trim tomorrow" included. */
function HeaderStat({ targets }: { targets: Targets | undefined }) {
  const t = useT();
  const host = document.getElementById("accordion-targets-stat");
  if (!host) return null;
  const calories = targets ? (targets.effective_daily_calories ?? targets.daily_calories) : null;
  return createPortal(calories != null ? t("settings.targetsHeaderStat", { calories: Math.round(calories).toLocaleString() }) : "", host);
}

const GOAL_ICON: Record<Goal, string> = {
  cut: "M3 7l6 6 4-4 8 8M15 17h6v-6",
  maintain: "M3 12h15m0 0l-4-4m4 4l-4 4",
  bulk: "M3 17l6-6 4 4 8-8M15 7h6v6",
};
const GOAL_THUMB: Record<Goal, string> = { cut: "--c-water-rgb", maintain: "--c-protein-rgb", bulk: "--c-carbs-rgb" };
const GOAL_TITLE_KEYS = { cut: "calculator.goalCut", maintain: "calculator.goalMaintain", bulk: "calculator.goalBulk" } as const;

interface CalculatorFields {
  weight: string;
  height: string;
  age: string;
  sex: Sex;
  activity: Activity;
}

function CalculatorSheet({
  open,
  onClose,
  fields,
  setFields,
  goal,
  setGoal,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  fields: CalculatorFields;
  setFields: (patch: Partial<CalculatorFields>) => void;
  goal: Goal;
  setGoal: (goal: Goal) => void;
  onApply: (result: { calories: number; protein: number; carbs: number; fats: number }) => void;
}) {
  const t = useT();
  const weightKg = Number(fields.weight);
  const heightCm = Number(fields.height);
  const age = Number(fields.age);
  const valid = weightKg > 0 && heightCm > 0 && age > 0;
  const preview = valid
    ? calculateTargets({ weightKg, heightCm, age, sex: fields.sex, activityLevel: fields.activity, goal })
    : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (preview) onApply(preview);
  };

  return (
    <Sheet id="calculator-sheet" open={open} onClose={onClose} title={t("calculator.title")}>
      <form id="calculator-form" className="add-form" onSubmit={submit}>
        <div className="field-row two">
          <label className="field">
            <span>{t("calculator.weightLabel")}</span>
            <input
              type="number"
              id="calc-weight"
              min="1"
              max="500"
              step="0.1"
              required
              value={fields.weight}
              onChange={(e) => setFields({ weight: e.target.value })}
            />
          </label>
          <label className="field">
            <span>{t("calculator.heightLabel")}</span>
            <input
              type="number"
              id="calc-height"
              min="1"
              max="300"
              step="1"
              required
              value={fields.height}
              onChange={(e) => setFields({ height: e.target.value })}
            />
          </label>
        </div>
        <div className="field-row two">
          <label className="field">
            <span>{t("calculator.ageLabel")}</span>
            <input
              type="number"
              id="calc-age"
              min="13"
              max="100"
              step="1"
              required
              value={fields.age}
              onChange={(e) => setFields({ age: e.target.value })}
            />
          </label>
          <label className="field">
            <span>{t("calculator.sexLabel")}</span>
            <select id="calc-sex" value={fields.sex} onChange={(e) => setFields({ sex: e.target.value as Sex })}>
              <option value="male">{t("calculator.sexMale")}</option>
              <option value="female">{t("calculator.sexFemale")}</option>
            </select>
          </label>
        </div>
        <label className="field">
          <span>{t("calculator.activityLabel")}</span>
          <select id="calc-activity" value={fields.activity} onChange={(e) => setFields({ activity: e.target.value as Activity })}>
            {(Object.keys(ACTIVITY_KEYS) as Activity[]).map((level) => (
              <option key={level} value={level}>
                {t(ACTIVITY_KEYS[level])}
              </option>
            ))}
          </select>
        </label>
        {/* The one goal selector in the app; Settings only reflects it. */}
        {/* biome-ignore lint/a11y/useSemanticElements: same group markup as index.html, styled by .pref-toggle-card */}
        <div className="pref-toggle-card" role="group" aria-label={t("settings.goalType")}>
          <span className="pref-toggle-label">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 6l5 5 3-3 8 8M15 16h5v-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{t("settings.goalType")}</span>
          </span>
          <SegmentedToggle
            id="goal-type-tabs"
            value={goal}
            onChange={(next) => {
              setGoal(next);
              vibrate(15);
            }}
            options={(["cut", "maintain", "bulk"] as const).map((value) => ({
              value,
              thumbVar: GOAL_THUMB[value],
              title: t(GOAL_TITLE_KEYS[value]),
              data: { type: value },
              label: (
                <>
                  <span className="pref-toggle-btn-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d={GOAL_ICON[value]} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <span>{t(GOAL_LABEL_KEYS[value])}</span>
                </>
              ),
            }))}
          />
        </div>

        <div className="calculator-preview" id="calculator-preview" hidden={!preview}>
          <div className="calculator-preview-row">
            <span>{t("settings.calories")}</span>
            <span className="mono" id="calc-preview-calories">
              {preview ? preview.calories.toLocaleString() : ""}
            </span>
          </div>
          <div className="calculator-preview-row">
            <span>{t("settings.protein")}</span>
            <span className="mono" id="calc-preview-protein">
              {preview ? `${preview.protein} g` : ""}
            </span>
          </div>
          <div className="calculator-preview-row">
            <span>{t("settings.carbs")}</span>
            <span className="mono" id="calc-preview-carbs">
              {preview ? `${preview.carbs} g` : ""}
            </span>
          </div>
          <div className="calculator-preview-row">
            <span>{t("settings.fats")}</span>
            <span className="mono" id="calc-preview-fats">
              {preview ? `${preview.fats} g` : ""}
            </span>
          </div>
        </div>
        <p className="settings-hint">{t("calculator.disclaimer")}</p>

        <button type="submit" className="btn btn-primary btn-block" id="calc-apply-btn" disabled={!valid}>
          {t("calculator.applyBtn")}
        </button>
        <SheetClose className="btn btn-ghost-sm sheet-close">{t("common.cancel")}</SheetClose>
      </form>
    </Sheet>
  );
}

export function TargetsSettings() {
  const t = useT();
  const opens = useSettingsOpens();
  const targets = useBootData<Targets>("targets");
  const [draft, setDraft] = useState<Draft>(() => draftFrom(targets));
  const [goal, setGoal] = useState<Goal>((targets?.goal_type as Goal | undefined) || "maintain");
  const [biometrics, setBiometrics] = useState<Biometrics>(() => biometricsFrom(targets));
  const [autoBalance, setAutoBalance] = useState(readAutoBalance);
  const [calc, setCalc] = useState<CalculatorFields>({ weight: "", height: "", age: "", sex: "male", activity: "moderate" });
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Every visit starts from what is saved. The calculator keeps a typed
  // weight, and keeps its own height/age/sex where the profile has none.
  // biome-ignore lint/correctness/useExhaustiveDependencies: opens is the trigger
  useEffect(() => {
    if (!targets) return;
    setDraft(draftFrom(targets));
    setGoal((targets.goal_type as Goal | undefined) || "maintain");
    setBiometrics(biometricsFrom(targets));
    setAutoBalance(readAutoBalance());
    setCalc((prev) => ({
      weight: prev.weight,
      height: targets.height_cm ? String(targets.height_cm) : prev.height,
      age: targets.age ? String(targets.age) : prev.age,
      sex: (targets.biological_sex as Sex | null | undefined) || prev.sex,
      activity: (targets.activity_level as Activity | null | undefined) || "moderate",
    }));
  }, [opens]);

  const setField = (key: keyof Draft, value: string) => {
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (autoBalance && (key === "protein" || key === "carbs" || key === "fats")) {
        next.calories = String(caloriesFromMacros(next.protein, next.carbs, next.fats));
      }
      return next;
    });
  };

  const toggleAutoBalance = (on: boolean) => {
    setAutoBalance(on);
    writeAutoBalance(on);
    if (on) setDraft((prev) => ({ ...prev, calories: String(caloriesFromMacros(prev.protein, prev.carbs, prev.fats)) }));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!targets || saving) return;
    setSaving(true);
    try {
      const updated = (await api.updateTargets({
        daily_calories: Number(draft.calories),
        daily_protein: Number(draft.protein),
        daily_carbs: Number(draft.carbs),
        daily_fats: Number(draft.fats),
        daily_fiber: Number(draft.fiber),
        daily_water_ml: Number(draft.water),
        goal_type: goal,
        // This form has no macro-lock control (that is the analytics card's);
        // an omitted field would reset it, so it is sent back as saved.
        locked_macro: targets.locked_macro ?? null,
        ...biometrics,
      })) as Targets;
      queryClient.setQueryData(bootKeys.targets, updated);
      setGreeting(updated.display_name);
      closeSheet("settings-sheet");
      showToast(t("toast.targetsUpdated"), "success");
    } catch (error) {
      showToast(error instanceof Error && error.message ? error.message : t("toast.couldNotUpdateTargets"), "error");
    } finally {
      setSaving(false);
    }
  };

  const numberField = (key: keyof Draft, id: string, labelKey: "settings.calories" | "settings.protein" | "settings.carbs" | "settings.fats" | "settings.fiber" | "settings.water", min: number, max: number) => (
    <label className="field">
      <span>{t(labelKey)}</span>
      <input
        type="number"
        id={id}
        min={min}
        max={max}
        step="1"
        inputMode="numeric"
        required
        value={draft[key]}
        onChange={(e) => setField(key, e.target.value)}
      />
    </label>
  );

  return (
    <>
      <HeaderStat targets={targets} />
      <form id="settings-form" className="add-form" onSubmit={save}>
        <div className="settings-goal-summary" id="settings-goal-summary">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 6l5 5 3-3 8 8M15 16h5v-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{t("settings.goalSummaryLabel")}</span>
          <strong id="settings-goal-summary-value">{t(GOAL_LABEL_KEYS[goal])}</strong>
        </div>
        <button type="button" className="btn btn-feature btn-block" id="open-calculator-btn" onClick={() => setCalculatorOpen(true)}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="5" y="3" width="14" height="18" rx="2" stroke="currentColor" strokeWidth="1.6" />
            <rect x="7.5" y="5.5" width="9" height="3.5" rx="0.6" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="8.4" cy="13" r="1" fill="currentColor" />
            <circle cx="12" cy="13" r="1" fill="currentColor" />
            <circle cx="15.6" cy="13" r="1" fill="currentColor" />
            <circle cx="8.4" cy="16.6" r="1" fill="currentColor" />
            <circle cx="12" cy="16.6" r="1" fill="currentColor" />
            <circle cx="15.6" cy="16.6" r="1" fill="currentColor" />
          </svg>
          <span>{t("calculator.openBtn")}</span>
        </button>
        <label className="checkbox-row">
          <span>{t("settings.autoBalanceLabel")}</span>
          <input
            type="checkbox"
            id="target-auto-balance-toggle"
            checked={autoBalance}
            onChange={(e) => toggleAutoBalance(e.target.checked)}
          />
        </label>
        <p className="settings-hint">{t("settings.autoBalanceHint")}</p>
        {numberField("calories", "target-calories", "settings.calories", 1, 20000)}
        <div className="field-row four">
          {numberField("protein", "target-protein", "settings.protein", 0, 2000)}
          {numberField("carbs", "target-carbs", "settings.carbs", 0, 2000)}
          {numberField("fats", "target-fats", "settings.fats", 0, 2000)}
          {numberField("fiber", "target-fiber", "settings.fiber", 0, 500)}
        </div>
        {numberField("water", "target-water", "settings.water", 1, 20000)}
        <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
          {t(saving ? "settings.saving" : "settings.save")}
        </button>
      </form>
      <CalculatorSheet
        open={calculatorOpen}
        onClose={() => setCalculatorOpen(false)}
        fields={calc}
        setFields={(patch) => setCalc((prev) => ({ ...prev, ...patch }))}
        goal={goal}
        setGoal={setGoal}
        onApply={(result) => {
          setDraft((prev) => ({
            ...prev,
            calories: String(result.calories),
            protein: String(result.protein),
            carbs: String(result.carbs),
            fats: String(result.fats),
          }));
          // The calculator's inputs ride along with the next save: the
          // forecast's BMR wants them, and nothing else collects them.
          setBiometrics({
            age: Number(calc.age),
            height_cm: Number(calc.height),
            biological_sex: calc.sex,
            activity_level: calc.activity,
          });
          setCalculatorOpen(false);
          showToast(t("calculator.appliedToast"), "success");
        }}
      />
    </>
  );
}
