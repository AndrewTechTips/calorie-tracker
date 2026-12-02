// The first-run onboarding (UPGRADE_PLAN.md Phase 2.6a).
//
// One idea carries the whole flow: the calorie ring the user will see every
// day is on screen from the first step, cold, with Ollie perched on top of it.
// Each answer heats one of its six segments, and the payoff turns those
// segments into the day's three macro arcs. Nothing else on these screens
// moves unless the user did something, so that one moment lands.
//
// Logic lives in model.ts (unit-tested); this file is presentation only.
// Mounted lazily by mount.tsx; js/app.js decides who sees it.
import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "../components/primitives";
import { getLanguage, useChunkT } from "../i18n";
import {
  ACTIVITIES,
  type Activity,
  type Answers,
  answered,
  type Draft,
  type Goal,
  invalid,
  loadDraft,
  macroShares,
  previousStep,
  RANGES,
  type Sex,
  type Step,
  saveDraft,
  type Targets,
  targetsFor,
} from "./model";
import "./onboarding.css";

export interface OnboardingProps {
  userId: string;
  /** Saves everything. Rejecting keeps the flow open with an error. */
  onFinish: (targets: Targets, answers: Answers) => Promise<void>;
  onSkip: () => void;
  /** After the exit animation: the host unmounts. */
  onClosed: () => void;
}

const EXIT_MS = 420;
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
  label: string;
  children: ReactNode;
}

function NestRing({ heated, targets, revealed, label, children }: RingProps) {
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
        {revealed &&
          arcs.map((arc, i) => (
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
  // event for both, so remember whether a pointer started it.
  const lastPointer = useRef(0);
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

// ------------------------------------------------------------ the flow

export function Onboarding({ userId, onFinish, onSkip, onClosed }: OnboardingProps) {
  const t = useChunkT("onboarding");
  const [draft, setDraft] = useState<Draft>(() => loadDraft(userId));
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [touched, setTouched] = useState<Set<NumberField>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [hops, setHops] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const advanceTimer = useRef(0);
  const headingId = useId();

  const { step, answers } = draft;
  const heated = answered(answers);
  const targets = targetsFor(answers);
  const manual = answers.manualCalories !== undefined;
  const shownCalories = useCountUp(targets?.calories ?? null);

  useEffect(() => saveDraft(userId, draft), [userId, draft]);
  useEffect(() => () => window.clearTimeout(advanceTimer.current), []);

  // Move focus to each step's heading, so a screen reader announces it and
  // Tab starts from the top of the new content.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs per step on purpose
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [step, t]);

  // A reload can resume on the payoff with nothing to show (a draft edited
  // by hand, or answers from an older version); send it back to the form.
  const stranded = step === "payoff" && !targets;
  useEffect(() => {
    if (stranded) setDraft((d) => ({ ...d, step: "about" }));
  }, [stranded]);

  // The app underneath is not reachable while this is up.
  useEffect(() => {
    const app = document.getElementById("app");
    app?.setAttribute("inert", "");
    document.documentElement.classList.add("ob-open");
    return () => {
      app?.removeAttribute("inert");
      document.documentElement.classList.remove("ob-open");
    };
  }, []);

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
  const back = previousStep(step, answers);

  const leave = (then: () => void) => {
    setLeaving(true);
    window.setTimeout(
      () => {
        then();
        onClosed();
      },
      prefersReducedMotion() ? 0 : EXIT_MS,
    );
  };

  const finish = async () => {
    if (!targets || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onFinish(targets, answers);
      leave(() => {});
    } catch {
      setFailed(true);
      setSaving(false);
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
          <Button block disabled={saving || !targets} aria-busy={saving || undefined} onClick={finish}>
            {saving ? t("onboarding.saving") : t("onboarding.payoffCta")}
          </Button>
        </>
      );
      break;
  }

  const done = heated.filter(Boolean).length;
  const number = new Intl.NumberFormat(getLanguage() === "ro" ? "ro-RO" : "en-GB");
  const ringLabel =
    step === "payoff" && targets
      ? t("onboarding.payoffRingAria", {
          calories: number.format(targets.calories),
          protein: targets.protein,
          carbs: targets.carbs,
          fats: targets.fats,
        })
      : t("onboarding.ringProgressAria", { done, total: SEGMENTS });

  return (
    <div
      className={leaving ? "ob is-leaving" : "ob"}
      data-step={step}
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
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
        {step !== "payoff" && (
          <button type="button" className="ob-top-btn is-quiet" onClick={() => leave(onSkip)}>
            {t("onboarding.skip")}
          </button>
        )}
      </div>

      <div className="ob-stage">
        <div className="ob-nest">
          <PerchedOllie happy={step === "payoff"} hops={hops} />
          <NestRing heated={heated} targets={targets} revealed={step === "payoff"} label={ringLabel}>
            {shownCalories === null ? (
              <>
                <span className="ob-ring-ghost" aria-hidden="true" />
                <span className="ob-ring-unit">{t("onboarding.ringWaiting")}</span>
              </>
            ) : (
              <>
                <span className="ob-ring-value">{number.format(shownCalories)}</span>
                <span className="ob-ring-unit">{t("onboarding.ringUnit")}</span>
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

      <div className="ob-footer">{cta}</div>
    </div>
  );
}
