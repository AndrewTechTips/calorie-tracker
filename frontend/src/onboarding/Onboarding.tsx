// The first-run onboarding (UPGRADE_PLAN.md Phase 2.6a).
//
// One idea carries the whole flow: the calorie ring the user will see every
// day is on screen from the first step, cold, with Ollie perched on top of it.
// Each answer heats one of its six segments, and the payoff turns those
// segments into the day's three macro arcs. Nothing else on these screens
// moves unless the user did something, so that one moment lands.
//
// Phase 2.6b continues past the payoff, once the targets are saved: the
// first real log (through the app's own scan sheet, or a common food when
// offline), the ring answering it, and an optional daily reminder.
//
// Logic lives in model.ts (unit-tested); this file is presentation only.
// Mounted lazily by mount.tsx; src/app/firstRun.ts decides who sees it.
import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "../components/primitives";
import { getLanguage, useChunkT } from "../i18n";
import {
  ACTIVITIES,
  AFTER_SAVE,
  type Activity,
  type Answers,
  answered,
  type Draft,
  type Goal,
  invalid,
  loadDraft,
  macroShares,
  previousStep,
  QUICK_FOODS,
  type QuickFood,
  RANGES,
  type Sex,
  type Step,
  saveDraft,
  type Targets,
  targetsFor,
} from "./model";
import "./onboarding.css";

export type ScanMode = "describe" | "photo";
export type ReminderResult = "on" | "denied" | "failed";

export interface OnboardingProps {
  userId: string;
  /** Saves the targets. Rejecting keeps the payoff open with an error. */
  saveTargets: (targets: Targets, answers: Answers) => Promise<void>;
  /** Opens the app's scan sheet; resolves when it closes, true if a meal
   *  was logged from it. */
  openScan: (mode: ScanMode) => Promise<boolean>;
  /** Logs a common food. True if it was logged. */
  logQuickFood: (food: QuickFood, name: string) => boolean;
  /** Today's eaten calories and the calorie target, as the app has them. */
  today: () => { eaten: number; target: number };
  /** False when this browser cannot take a push subscription. */
  remindersAvailable: boolean;
  turnOnReminder: (time: string) => Promise<ReminderResult>;
  /** Skipped before the targets were saved. */
  onSkip: () => void;
  /** Reached the end, or chose "Later" after the targets were saved. */
  onDone: () => void;
  /** After the exit animation: the host unmounts. */
  onClosed: () => void;
  /** An existing account recalculating its targets: starts at the goal with
   *  its profile filled in, ends on a side-by-side of `current` and the new
   *  numbers, and saves only if the user picks the new ones. No first log,
   *  no reminder, no draft. */
  recalc?: { answers: Answers; current: Targets };
}

const EXIT_MS = 420;
const DEFAULT_REMINDER_TIME = "19:00";
const GOAL_ADVANCE_MS = 460;

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// ------------------------------------------------------------ the ring

const R = 88;
const C = 2 * Math.PI * R;
const SEGMENTS = 6;
const GAP = 7;
const SEGMENT = C / SEGMENTS - GAP;

function arcRotation(start: number) {
  return `rotate(${-90 + (start / C) * 360} 100 100)`;
}

interface RingProps {
  heated: boolean[];
  targets: Targets | null;
  revealed: boolean;
  /** Share of the day's calories eaten (0..1), drawn over the cooled macros. */
  eaten: number | null;
  label: string;
  children: ReactNode;
}

function NestRing({ heated, targets, revealed, eaten, label, children }: RingProps) {
  const shares = targets ? macroShares(targets) : null;
  const usable = C - 3 * GAP;
  const arcs = shares
    ? (["protein", "carbs", "fats"] as const).reduce<{ key: string; start: number; length: number }[]>((list, key) => {
        const previous = list[list.length - 1];
        const start = previous ? previous.start + previous.length + GAP : GAP / 2;
        list.push({ key, start, length: Math.max(shares[key] * usable, 1) });
        return list;
      }, [])
    : [];
  return (
    <div className="ob-ring" role="img" aria-label={label}>
      <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: the six segments are fixed positions
            key={i}
            className="ob-seg-track"
            cx="100"
            cy="100"
            r={R}
            strokeDasharray={`${SEGMENT} ${C}`}
            transform={arcRotation(i * (C / SEGMENTS) + GAP / 2)}
          />
        ))}
        <g className={revealed ? "ob-heat is-cooling" : "ob-heat"}>
          {heated.map((on, i) => (
            <circle
              // biome-ignore lint/suspicious/noArrayIndexKey: the six segments are fixed positions
              key={i}
              className={on ? "ob-seg is-hot" : "ob-seg"}
              cx="100"
              cy="100"
              r={R}
              strokeDasharray={`${SEGMENT} ${C}`}
              strokeDashoffset={on ? 0 : SEGMENT}
              transform={arcRotation(i * (C / SEGMENTS) + GAP / 2)}
            />
          ))}
        </g>
        {revealed && (
          <g className={eaten === null ? "ob-macros-arcs" : "ob-macros-arcs is-faded"}>
            {arcs.map((arc, i) => (
              <circle
                key={arc.key}
                className={`ob-macro ob-macro-${arc.key}`}
                cx="100"
                cy="100"
                r={R}
                strokeDasharray={`${arc.length} ${C}`}
                transform={arcRotation(arc.start)}
                style={{ "--len": arc.length, "--i": i } as CSSProperties}
              />
            ))}
          </g>
        )}
        {eaten !== null && eaten > 0 && (
          <circle
            className="ob-eaten"
            cx="100"
            cy="100"
            r={R}
            strokeDasharray={`${Math.max(Math.min(eaten, 1) * C, 2)} ${C}`}
            transform={arcRotation(0)}
            style={{ "--len": Math.max(Math.min(eaten, 1) * C, 2) } as CSSProperties}
          />
        )}
      </svg>
      <div className="ob-ring-centre">{children}</div>
    </div>
  );
}

// ------------------------------------------------------------ Ollie

function PerchedOllie({ happy, hops }: { happy: boolean; hops: number }) {
  return (
    <svg className={happy ? "ob-ollie is-happy" : "ob-ollie"} viewBox="0 0 120 152" aria-hidden="true" focusable="false">
      {/* Re-keyed per answer, so the hop replays as a reply to it. */}
      <g key={hops} className={hops > 0 ? "ob-ollie-body is-hopping" : "ob-ollie-body"}>
        <use className="ob-wing ob-wing-l" href="#ollie-2d-wing-l" />
        <use className="ob-wing ob-wing-r" href="#ollie-2d-wing-r" />
        <use href="#ollie-2d" />
        <use className="ob-eyes-open" href="#ollie-2d-eyes-open" />
        <use className="ob-eyes-happy" href="#ollie-2d-eyes-happy" />
      </g>
    </svg>
  );
}

// ------------------------------------------------------------ count-up

function useCountUp(target: number | null, ms = 760): number | null {
  const [shown, setShown] = useState<number | null>(target);
  const current = useRef<number | null>(target);
  useEffect(() => {
    if (target === null) {
      current.current = null;
      setShown(null);
      return;
    }
    const from = current.current ?? target * 0.82;
    if (prefersReducedMotion() || from === target) {
      current.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min((now - start) / ms, 1);
      const value = from + (target - from) * (1 - (1 - p) ** 3);
      current.current = value;
      setShown(value);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return shown === null ? null : Math.round(shown);
}

// ------------------------------------------------------------ fields

type NumberField = "age" | "height" | "weight" | "manualCalories";

interface FieldProps {
  field: NumberField;
  label: string;
  unit: string;
  range: string;
  answers: Answers;
  touched: boolean;
  onChange: (field: NumberField, value: string) => void;
  onBlur: (field: NumberField) => void;
  large?: boolean;
}

function NumberInput({ field, label, unit, range, answers, touched, onChange, onBlur, large }: FieldProps) {
  const id = useId();
  const bad = touched && invalid(answers, field);
  const [min, max] = RANGES[field];
  return (
    <label className={large ? "ob-field is-large" : "ob-field"} htmlFor={id}>
      <span className="ob-field-label">{label}</span>
      <span className={bad ? "ob-input is-invalid" : "ob-input"}>
        <input
          id={id}
          type="text"
          inputMode={field === "weight" ? "decimal" : "numeric"}
          autoComplete="off"
          enterKeyHint="next"
          maxLength={5}
          value={answers[field] ?? ""}
          aria-invalid={bad || undefined}
          aria-describedby={bad ? `${id}-range` : undefined}
          data-min={min}
          data-max={max}
          onChange={(event) => onChange(field, event.target.value.replace(/[^\d.,]/g, ""))}
          onBlur={() => onBlur(field)}
        />
        <span className="ob-unit">{unit}</span>
      </span>
      {bad && (
        <span className="ob-field-error" id={`${id}-range`}>
          {range}
        </span>
      )}
    </label>
  );
}

interface ChoiceProps<V extends string> {
  name: string;
  legend: string;
  value: V | undefined;
  options: { value: V; label: string; hint?: string }[];
  onChange: (value: V, viaPointer: boolean) => void;
  compact?: boolean;
  legendHidden?: boolean;
}

function Choices<V extends string>({ name, legend, value, options, onChange, compact, legendHidden }: ChoiceProps<V>) {
  // A tap may move on by itself; an arrow key must not, or a keyboard user
  // could never get past the first option. Browsers fire the same change
  // event for both, so remember whether a pointer started it. "Never" is
  // -Infinity, not 0: performance.now() counts from page load, so a 0 made
  // a key pressed in the page's first 800 ms look like a tap.
  const lastPointer = useRef(Number.NEGATIVE_INFINITY);
  return (
    <fieldset className={compact ? "ob-choices is-compact" : "ob-choices"}>
      <legend className={legendHidden ? "ob-visually-hidden" : "ob-legend"}>{legend}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={option.value === value ? "ob-choice is-checked" : "ob-choice"}
          onPointerDown={() => {
            lastPointer.current = performance.now();
          }}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value, performance.now() - lastPointer.current < 800)}
          />
          <span className="ob-choice-text">
            <span className="ob-choice-label">{option.label}</span>
            {option.hint && <span className="ob-choice-hint">{option.hint}</span>}
          </span>
          <span className="ob-choice-mark" aria-hidden="true" />
        </label>
      ))}
    </fieldset>
  );
}

// ------------------------------------------------------------ first log

function ScanIcon({ mode }: { mode: ScanMode }) {
  return mode === "photo" ? (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-2h5.2l1.3 2h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="12" cy="12.5" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5 6.5h14M5 11.5h14M5 16.5h8.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

// ------------------------------------------------------------ the flow

export function Onboarding({
  userId,
  saveTargets,
  openScan,
  logQuickFood,
  today,
  remindersAvailable,
  turnOnReminder,
  onSkip,
  onDone,
  onClosed,
  recalc,
}: OnboardingProps) {
  const t = useChunkT("onboarding");
  const [draft, setDraft] = useState<Draft>(() => (recalc ? { step: "goal", answers: recalc.answers } : loadDraft(userId)));
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [touched, setTouched] = useState<Set<NumberField>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [hops, setHops] = useState(0);
  const [away, setAway] = useState(false);
  const [reminderTime, setReminderTime] = useState(DEFAULT_REMINDER_TIME);
  const [reminder, setReminder] = useState<"idle" | "busy" | "on" | "denied" | "failed">("idle");
  const online = useOnline();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const advanceTimer = useRef(0);
  const headingId = useId();
  const timeId = useId();

  const { step, answers } = draft;
  const saved = AFTER_SAVE.includes(step);
  const heated = saved ? [true, true, true, true, true, true] : answered(answers);
  const targets = targetsFor(answers);
  const manual = answers.manualCalories !== undefined;
  const day = saved ? today() : { eaten: 0, target: 0 };
  const dayTarget = day.target > 0 ? day.target : (targets?.calories ?? 0);
  const showsEaten = (step === "logged" || step === "reminder") && day.eaten > 0 && dayTarget > 0;
  const centreValue = showsEaten ? Math.max(Math.round(dayTarget - day.eaten), 0) : saved ? dayTarget || null : (targets?.calories ?? null);
  const shownCalories = useCountUp(centreValue);

  useEffect(() => {
    if (!recalc) saveDraft(userId, draft);
  }, [userId, draft, recalc]);
  useEffect(() => () => window.clearTimeout(advanceTimer.current), []);

  // Move focus to each step's heading, so a screen reader announces it and
  // Tab starts from the top of the new content. Also on coming back from
  // the scan sheet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs per step on purpose
  useEffect(() => {
    if (!away) headingRef.current?.focus({ preventScroll: true });
  }, [step, t, away]);

  // A reload can resume on the payoff with nothing to show (a draft edited
  // by hand, or answers from an older version); send it back to the form.
  // Likewise "logged" with nothing logged today (resumed the next day, or
  // the log was rolled back): back to the log step.
  const stranded = step === "payoff" && !targets;
  const strandedLog = step === "logged" && day.eaten <= 0;
  useEffect(() => {
    if (stranded) setDraft((d) => ({ ...d, step: "about" }));
  }, [stranded]);
  useEffect(() => {
    if (strandedLog) setDraft((d) => ({ ...d, step: "log" }));
  }, [strandedLog]);

  // The app underneath is not reachable while this is up. While the scan
  // sheet is open on the user's behalf, this steps aside entirely.
  useEffect(() => {
    if (away) return;
    const app = document.getElementById("app");
    app?.setAttribute("inert", "");
    document.documentElement.classList.add("ob-open");
    return () => {
      app?.removeAttribute("inert");
      document.documentElement.classList.remove("ob-open");
    };
  }, [away]);

  if (!t) return <div className="ob" aria-busy="true" />;

  const go = (next: Step, dir: "forward" | "back" = "forward") => {
    window.clearTimeout(advanceTimer.current);
    setDirection(dir);
    setFailed(false);
    setDraft((d) => ({ ...d, step: next }));
  };
  const answer = (patch: Partial<Answers>) => {
    const before = answered(answers).filter(Boolean).length;
    if (answered({ ...answers, ...patch }).filter(Boolean).length > before) setHops((h) => h + 1);
    setDraft((d) => ({ ...d, answers: { ...d.answers, ...patch } }));
  };
  const back = recalc && step === "goal" ? null : previousStep(step, answers);

  const leave = (then: () => void) => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(
      () => {
        then();
        onClosed();
      },
      prefersReducedMotion() ? 0 : EXIT_MS,
    );
  };
  const end = () => leave(onDone);
  const afterLog = () => (remindersAvailable ? go("reminder") : end());

  const save = async () => {
    if (!targets || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await saveTargets(targets, answers);
      setSaving(false);
      go("log");
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };

  const saveRecalc = async () => {
    if (!targets || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await saveTargets(targets, answers);
      leave(onDone);
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };

  const logged = () => {
    setHops((h) => h + 1);
    go("logged");
  };
  const scan = async (mode: ScanMode) => {
    setAway(true);
    let didLog = false;
    try {
      didLog = await openScan(mode);
    } finally {
      setAway(false);
    }
    if (didLog) logged();
  };
  const quick = (food: QuickFood) => {
    if (logQuickFood(food, t(`onboarding.quick${food.key[0]?.toUpperCase()}${food.key.slice(1)}` as "onboarding.quickBanana"))) {
      logged();
    }
  };
  const remind = async () => {
    if (reminder === "busy") return;
    setReminder("busy");
    const result = await turnOnReminder(reminderTime);
    setReminder(result);
    if (result === "on") {
      setHops((h) => h + 1);
      window.setTimeout(end, prefersReducedMotion() ? 0 : 900);
    }
  };

  const fieldProps = {
    answers,
    onChange: (field: NumberField, value: string) => answer({ [field]: value }),
    onBlur: (field: NumberField) => setTouched((s) => new Set(s).add(field)),
  };
  const touchAll = () => setTouched(new Set<NumberField>(["age", "height", "weight", "manualCalories"]));

  const aboutReady = manual
    ? targets !== null
    : answers.sex !== undefined && heated[2] && heated[3] && heated[4];

  const number = new Intl.NumberFormat(getLanguage() === "ro" ? "ro-RO" : "en-GB");

  let title = "";
  let body = "";
  let content: ReactNode = null;
  let cta: ReactNode = null;

  switch (step) {
    case "hello":
      title = t("onboarding.helloTitle");
      body = t("onboarding.helloBody");
      cta = (
        <Button block onClick={() => go("goal")}>
          {t("onboarding.helloCta")}
        </Button>
      );
      break;
    case "goal":
      title = t("onboarding.goalTitle");
      body = t("onboarding.goalBody");
      content = (
        <Choices<Goal>
          name="ob-goal"
          legend={t("onboarding.goalTitle")}
          legendHidden
          value={answers.goal}
          options={[
            { value: "cut", label: t("onboarding.goalCut"), hint: t("onboarding.goalCutHint") },
            { value: "maintain", label: t("onboarding.goalMaintain"), hint: t("onboarding.goalMaintainHint") },
            { value: "bulk", label: t("onboarding.goalBulk"), hint: t("onboarding.goalBulkHint") },
          ]}
          onChange={(goal, viaPointer) => {
            answer({ goal });
            window.clearTimeout(advanceTimer.current);
            if (viaPointer) advanceTimer.current = window.setTimeout(() => go("about"), GOAL_ADVANCE_MS);
          }}
        />
      );
      cta = (
        <Button block disabled={!answers.goal} onClick={() => go("about")}>
          {t("onboarding.next")}
        </Button>
      );
      break;
    case "about":
      title = t("onboarding.aboutTitle");
      body = t("onboarding.aboutBody");
      content = manual ? (
        <div className="ob-form">
          <NumberInput
            {...fieldProps}
            large
            field="manualCalories"
            label={t("onboarding.manualLabel")}
            unit="kcal"
            range={t("onboarding.manualRange")}
            touched={touched.has("manualCalories")}
          />
          <button
            type="button"
            className="ob-link"
            onClick={() => {
              setDraft((d) => {
                const { manualCalories: _dropped, ...rest } = d.answers;
                return { ...d, answers: rest };
              });
            }}
          >
            {t("onboarding.manualBack")}
          </button>
        </div>
      ) : (
        <div className="ob-form">
          <Choices<Sex>
            name="ob-sex"
            legend={t("onboarding.sex")}
            value={answers.sex}
            compact
            options={[
              { value: "female", label: t("onboarding.female") },
              { value: "male", label: t("onboarding.male") },
            ]}
            onChange={(sex) => answer({ sex })}
          />
          <div className="ob-fields">
            <NumberInput {...fieldProps} field="age" label={t("onboarding.age")} unit={t("onboarding.years")} range={t("onboarding.ageRange")} touched={touched.has("age")} />
            <NumberInput {...fieldProps} field="height" label={t("onboarding.height")} unit="cm" range={t("onboarding.heightRange")} touched={touched.has("height")} />
            <NumberInput {...fieldProps} field="weight" label={t("onboarding.weight")} unit="kg" range={t("onboarding.weightRange")} touched={touched.has("weight")} />
          </div>
          <button type="button" className="ob-link" onClick={() => answer({ manualCalories: "" })}>
            {t("onboarding.manualToggle")}
          </button>
        </div>
      );
      cta = (
        <Button
          block
          aria-disabled={!aboutReady || undefined}
          className={aboutReady ? undefined : "is-unready"}
          onClick={() => {
            if (!aboutReady) return touchAll();
            go(manual ? "payoff" : "activity");
          }}
        >
          {manual ? t("onboarding.aboutCta") : t("onboarding.next")}
        </Button>
      );
      break;
    case "activity":
      title = t("onboarding.activity");
      body = t("onboarding.activityBody");
      content = (
        <Choices<Activity>
          name="ob-activity"
          legend={t("onboarding.activity")}
          legendHidden
          value={answers.activity}
          compact
          options={ACTIVITIES.map((value) => {
            const key = value === "very_active" ? "VeryActive" : `${value[0]?.toUpperCase()}${value.slice(1)}`;
            return {
              value,
              label: t(`onboarding.activity${key}` as "onboarding.activityLight"),
              hint: t(`onboarding.activity${key}Hint` as "onboarding.activityLightHint"),
            };
          })}
          onChange={(activity) => answer({ activity })}
        />
      );
      cta = (
        <Button block disabled={!targets} onClick={() => go("payoff")}>
          {t("onboarding.aboutCta")}
        </Button>
      );
      break;
    case "payoff":
      if (recalc) {
        title = t("onboarding.recalcTitle");
        body = t("onboarding.recalcBody");
        content = targets && (
          <table className="ob-compare">
            <thead>
              <tr>
                <td />
                <th scope="col">{t("onboarding.recalcNow")}</th>
                <th scope="col">{t("onboarding.recalcNew")}</th>
              </tr>
            </thead>
            <tbody>
              {(["calories", "protein", "carbs", "fats"] as const).map((key, i) => {
                const now = Math.round(recalc.current[key]);
                const next = targets[key];
                const unit = key === "calories" ? " kcal" : " g";
                return (
                  <tr key={key} className={`is-${key}`} style={{ "--i": i } as CSSProperties}>
                    <th scope="row">{key === "calories" ? t("onboarding.recalcCalories") : t(`onboarding.${key}`)}</th>
                    <td>
                      {number.format(now)}
                      {unit}
                    </td>
                    <td className={next === now ? "is-same" : next > now ? "is-up" : "is-down"}>
                      {number.format(next)}
                      {unit}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
        cta = (
          <>
            {failed && (
              <p className="ob-error" role="alert">
                {t("onboarding.saveFailed")}
              </p>
            )}
            <Button block disabled={saving || !targets} aria-busy={saving || undefined} onClick={saveRecalc}>
              {saving ? t("onboarding.saving") : t("onboarding.recalcUse")}
            </Button>
            <Button block variant="ghost" className="ob-secondary" disabled={saving} onClick={() => leave(onSkip)}>
              {t("onboarding.recalcKeep")}
            </Button>
          </>
        );
        break;
      }
      title = t("onboarding.payoffTitle");
      body = t("onboarding.payoffBody");
      content = targets && (
        <ul className="ob-macros">
          {(["protein", "carbs", "fats"] as const).map((macro, i) => (
            <li key={macro} className={`ob-macro-row is-${macro}`} style={{ "--i": i } as CSSProperties}>
              <span className="ob-macro-value">
                {targets[macro]}
                <span className="ob-macro-unit">g</span>
              </span>
              <span className="ob-macro-name">{t(`onboarding.${macro}`)}</span>
            </li>
          ))}
        </ul>
      );
      cta = (
        <>
          {failed && (
            <p className="ob-error" role="alert">
              {t("onboarding.saveFailed")}
            </p>
          )}
          <Button block disabled={saving || !targets} aria-busy={saving || undefined} onClick={save}>
            {saving ? t("onboarding.saving") : t("onboarding.payoffCta")}
          </Button>
        </>
      );
      break;
    case "log":
      title = t("onboarding.logTitle");
      body = online ? t("onboarding.logBody") : t("onboarding.logOffline");
      content = (
        <div className="ob-log">
          {online && (
            <div className="ob-log-ways">
              {(["describe", "photo"] as const).map((mode) => (
                <button key={mode} type="button" className="ob-way" onClick={() => scan(mode)}>
                  <span className="ob-way-icon">
                    <ScanIcon mode={mode} />
                  </span>
                  <span className="ob-way-text">
                    <span className="ob-way-label">{mode === "photo" ? t("onboarding.logPhoto") : t("onboarding.logDescribe")}</span>
                    <span className="ob-way-hint">{mode === "photo" ? t("onboarding.logPhotoHint") : t("onboarding.logDescribeHint")}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          <fieldset className="ob-quick">
            <legend className="ob-legend">{t("onboarding.logQuick")}</legend>
            <div className="ob-quick-list">
              {QUICK_FOODS.map((food) => (
                <button key={food.key} type="button" className="ob-quick-chip" onClick={() => quick(food)}>
                  <span className="ob-quick-name">
                    {t(`onboarding.quick${food.key[0]?.toUpperCase()}${food.key.slice(1)}` as "onboarding.quickBanana")}
                  </span>
                  <span className="ob-quick-kcal">{food.calories} kcal</span>
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      );
      break;
    case "logged":
      title = t("onboarding.loggedTitle");
      body = t("onboarding.loggedBody", {
        eaten: number.format(Math.round(day.eaten)),
        left: number.format(Math.max(Math.round(dayTarget - day.eaten), 0)),
      });
      cta = (
        <Button block onClick={afterLog}>
          {remindersAvailable ? t("onboarding.next") : t("onboarding.done")}
        </Button>
      );
      break;
    case "reminder":
      title = t("onboarding.reminderTitle");
      body = t("onboarding.reminderBody");
      content = (
        <div className="ob-reminder">
          <div className="ob-notif" aria-hidden="true">
            <svg className="ob-notif-icon" viewBox="0 0 120 152" aria-hidden="true" focusable="false">
              <use href="#ollie-2d" />
              <use href="#ollie-2d-eyes-happy" />
            </svg>
            <span className="ob-notif-text">
              <span className="ob-notif-head">
                <span className="ob-notif-app">{t("onboarding.reminderPreviewApp")}</span>
                <span className="ob-notif-time">{reminderTime}</span>
              </span>
              <span className="ob-notif-body">{t("onboarding.reminderPreviewText")}</span>
            </span>
          </div>
          <label className="ob-field ob-time" htmlFor={timeId}>
            <span className="ob-field-label">{t("onboarding.reminderTime")}</span>
            <span className="ob-input">
              <input
                id={timeId}
                type="time"
                value={reminderTime}
                step={300}
                disabled={reminder === "busy" || reminder === "on"}
                onChange={(event) => {
                  if (/^\d{2}:\d{2}$/.test(event.target.value)) setReminderTime(event.target.value);
                }}
              />
            </span>
          </label>
        </div>
      );
      cta = (
        <>
          {(reminder === "denied" || reminder === "failed") && (
            <p className="ob-error" role="alert">
              {reminder === "denied" ? t("onboarding.reminderDenied") : t("onboarding.reminderFailed")}
            </p>
          )}
          {reminder === "denied" || reminder === "failed" ? (
            <Button block onClick={end}>
              {t("onboarding.done")}
            </Button>
          ) : (
            <Button block disabled={reminder === "on"} aria-busy={reminder === "busy" || undefined} onClick={remind}>
              {reminder === "busy" ? t("onboarding.reminderTurningOn") : t("onboarding.reminderOn")}
            </Button>
          )}
        </>
      );
      break;
  }

  const done = heated.filter(Boolean).length;
  const revealed = step === "payoff" || saved;
  const ringLabel = showsEaten
    ? t("onboarding.loggedRingAria", {
        eaten: number.format(Math.round(day.eaten)),
        left: number.format(Math.max(Math.round(dayTarget - day.eaten), 0)),
      })
    : revealed && targets
      ? t("onboarding.payoffRingAria", {
          calories: number.format(targets.calories),
          protein: targets.protein,
          carbs: targets.carbs,
          fats: targets.fats,
        })
      : t("onboarding.ringProgressAria", { done, total: SEGMENTS });
  const happy = step === "payoff" || step === "logged" || reminder === "on";
  const laterStep = step === "log" || step === "reminder";

  return (
    <div
      className={leaving ? "ob is-leaving" : "ob"}
      data-step={step}
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      hidden={away}
    >
      <div className="ob-top">
        {back && step !== "hello" ? (
          <button type="button" className="ob-top-btn" onClick={() => go(back, "back")} disabled={saving}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M14.5 6l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t("onboarding.back")}
          </button>
        ) : (
          <span />
        )}
        {laterStep ? (
          <button
            type="button"
            className="ob-top-btn is-quiet"
            disabled={reminder === "busy" || reminder === "on"}
            onClick={step === "log" ? afterLog : end}
          >
            {t("onboarding.later")}
          </button>
        ) : (
          step !== "payoff" &&
          step !== "logged" && (
            <button type="button" className="ob-top-btn is-quiet" onClick={() => leave(onSkip)}>
              {recalc ? t("onboarding.cancel") : t("onboarding.skip")}
            </button>
          )
        )}
      </div>

      <div className="ob-stage">
        <div className="ob-nest">
          <PerchedOllie happy={happy} hops={hops} />
          <NestRing
            heated={heated}
            targets={targets}
            revealed={revealed}
            eaten={showsEaten ? day.eaten / dayTarget : null}
            label={ringLabel}
          >
            {shownCalories === null ? (
              <>
                <span className="ob-ring-ghost" aria-hidden="true" />
                <span className="ob-ring-unit">{t("onboarding.ringWaiting")}</span>
              </>
            ) : (
              <>
                <span className="ob-ring-value">{number.format(shownCalories)}</span>
                <span className="ob-ring-unit">{showsEaten ? t("onboarding.loggedLeft") : t("onboarding.ringUnit")}</span>
              </>
            )}
          </NestRing>
        </div>
      </div>

      <div className="ob-panel" key={step} data-direction={direction}>
        <h1 className="ob-title" id={headingId} ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        <p className="ob-body">{body}</p>
        {content}
      </div>

      {cta && <div className="ob-footer">{cta}</div>}
    </div>
  );
}
