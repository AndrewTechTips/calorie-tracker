// Cook mode (UPGRADE_PLAN.md Phase 3.3e; was renderCookPanel and its wiring
// in js/discover.js, and the #cook-mode-sheet markup in index.html): a
// full-screen, one-step-at-a-time cooking guide, opened from the recipe
// sheet's "Start cooking". Same ids and classes, so style.css styles it
// unchanged.
//
//   step 0        get ready: the portion scaler (ingredient amounts and the
//                 macro totals rescale together) and the ingredients
//   steps 1..N    one instruction each; one that names a cook time gets a
//                 countdown (start, pause, resume, and a buzz when it ends)
//   step N+1      done: log the portion cooked
//
// The screen is kept awake while it is open (best-effort, where the browser
// has a wake lock). Every way of closing it — ✕, the backdrop, Escape, the
// system back, sign-out — ends the timer and lets the screen sleep again,
// because both are tied to the sheet being open rather than to one button.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Sheet } from "../components/Sheet";
import { toast } from "../components/toast";
import { useT } from "../i18n";
import { COOK_SERVING_OPTIONS, formatAmount, formatClock, parseStepDuration, scaleIngredientLine } from "./cookMath";
import { closeCook, useDiscover } from "./discoverStore";
import { useDT } from "./i18n";
import { type Portion, persistRecipeLog, type Recipe, scaleServing } from "./recipes";

const SHEET_ID = "cook-mode-sheet";

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M20 6L9 17l-5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TimerIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="13" r="8" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 9v4l2.5 2M9 2h6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

/** Keeps the screen on while `active`. Never fatal: denied, unsupported or
 *  refused on low battery just means the screen may sleep. The browser drops
 *  a screen lock whenever the page is hidden, so it is asked for again when
 *  the page comes back. */
function useScreenWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let pending = false;
    let disposed = false;
    const acquire = async () => {
      if (pending || (lock && !lock.released)) return;
      pending = true;
      try {
        const next = await navigator.wakeLock.request("screen");
        // Closed while the request was out: hand it straight back.
        if (disposed) void next.release().catch(() => {});
        else lock = next;
      } catch {
        lock = null;
      } finally {
        pending = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (lock && !lock.released) void lock.release().catch(() => {});
      lock = null;
    };
  }, [active]);
}

function MacroChips({ portion }: { portion: Portion }) {
  const t = useT();
  const dt = useDT();
  return (
    <div className="cook-macros">
      <span className="cook-macro cook-macro-cal">
        {portion.calories}
        <small>{dt("discover.macroCalories")}</small>
      </span>
      <span className="cook-macro cook-macro-p">
        {formatAmount(portion.protein)}g<small>{dt("discover.macroProtein")}</small>
      </span>
      <span className="cook-macro cook-macro-c">
        {formatAmount(portion.carbs)}g<small>{t("dashboard.macroAbbrCarbs")}</small>
      </span>
      <span className="cook-macro cook-macro-f">
        {formatAmount(portion.fats)}g<small>{t("dashboard.macroAbbrFats")}</small>
      </span>
    </div>
  );
}

interface TimerState {
  remaining: number;
  running: boolean;
  done: boolean;
}

/** One step's countdown. It belongs to its step (remounted per step), and
 *  only ticks while the sheet is open. */
function StepTimer({ duration, open }: { duration: number; open: boolean }) {
  const dt = useDT();
  const [timer, setTimer] = useState<TimerState | null>(null);
  const running = Boolean(timer?.running);

  useEffect(() => {
    if (!running || !open) return;
    const id = setInterval(() => {
      setTimer((prev) => {
        if (!prev?.running) return prev;
        const remaining = prev.remaining - 1;
        return remaining <= 0 ? { remaining: 0, running: false, done: true } : { ...prev, remaining };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, open]);

  const done = Boolean(timer?.done);
  useEffect(() => {
    if (!done) return;
    try {
      navigator.vibrate?.([200, 100, 200, 100, 200]);
    } catch {
      // No haptics: the visual state change is enough.
    }
  }, [done]);

  // Running → paused; otherwise start fresh, resume a pause, or restart
  // once it has gone off.
  const toggle = () =>
    setTimer((prev) => {
      if (prev?.running) return { ...prev, running: false };
      const remaining = prev && !prev.done && prev.remaining > 0 ? prev.remaining : duration;
      return { remaining, running: true, done: false };
    });

  const label = !timer
    ? dt("discover.cookStartTimer", { time: formatClock(duration) })
    : timer.done
      ? dt("discover.cookTimerDone")
      : timer.running
        ? formatClock(timer.remaining)
        : dt("discover.cookResumeTimer", { time: formatClock(timer.remaining) });

  return (
    <div className={`cook-timer${running ? " is-running" : ""}${done ? " is-done" : ""}`} id="cook-timer">
      <button type="button" className="cook-timer-btn" id="cook-timer-btn" onClick={toggle}>
        <TimerIcon />
        <span id="cook-timer-label">{label}</span>
      </button>
    </div>
  );
}

/** One opening of cook mode (remounted per opening, so each starts from the
 *  ingredients at one serving). */
function CookGuide({ recipe, open }: { recipe: Recipe; open: boolean }) {
  const t = useT();
  const dt = useDT();
  const [step, setStep] = useState(0);
  const [servings, setServings] = useState(1);
  const [logging, setLogging] = useState(false);
  const loggingRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const total = recipe.instructions.length;
  // The recipe's figures are for one serving; its ingredient list is for
  // the whole batch it makes.
  const portion = scaleServing(recipe, servings);
  const batchMult = recipe.servings ? servings / recipe.servings : servings;

  const goto = (next: number) => setStep(Math.max(0, Math.min(total + 1, next)));
  // A new step starts at its top.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the step is the reason to scroll
  useLayoutEffect(() => {
    if (stageRef.current) stageRef.current.scrollTop = 0;
  }, [step]);

  const log = async () => {
    if (loggingRef.current) return;
    loggingRef.current = true;
    setLogging(true);
    try {
      await persistRecipeLog(recipe, scaleServing(recipe, servings));
      toast(dt("discover.recipeLogged"), { variant: "success" });
      closeCook();
    } catch (err) {
      toast((err instanceof Error && err.message) || dt("discover.recipeLogFailed"), { variant: "error" });
    } finally {
      loggingRef.current = false;
      setLogging(false);
    }
  };

  const progress =
    step === 0 ? dt("discover.cookGetReady") : step > total ? dt("discover.cookFinishLabel") : dt("discover.cookStepCounter", { current: step, total });

  let panel: React.ReactNode;
  if (step === 0) {
    panel = (
      <div className="cook-panel">
        <p className="cook-kicker">{dt("discover.cookGetReady")}</p>
        <div className="cook-portion">
          <span className="cook-portion-label">{dt("discover.cookYourPortion")}</span>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings the UA's border and min-width to a styled chip row */}
          <div className="cook-portion-opts" role="group" aria-label={dt("discover.cookYourPortion")}>
            {COOK_SERVING_OPTIONS.map((value) => (
              <button
                key={value}
                type="button"
                className={value === servings ? "cook-portion-opt is-active" : "cook-portion-opt"}
                data-servings={value}
                aria-pressed={value === servings}
                onClick={() => setServings(value)}
              >
                {value === 0.5 ? "½" : value}
              </button>
            ))}
          </div>
        </div>
        <MacroChips portion={portion} />
        <p className="cook-amounts-note">{dt("discover.cookAmountsFor")}</p>
        <ul className="cook-ingredients">
          {recipe.ingredients.map((line, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a recipe's lines are fixed and may repeat
            <li key={index}>{scaleIngredientLine(line, batchMult)}</li>
          ))}
        </ul>
      </div>
    );
  } else if (step > total) {
    panel = (
      <div className="cook-panel cook-finish">
        <span className="cook-finish-icon">
          <CheckIcon />
        </span>
        <p className="cook-finish-title">{dt("discover.cookDoneTitle")}</p>
        <p className="cook-finish-sub">{dt("discover.cookDoneSub")}</p>
        <MacroChips portion={portion} />
        <button type="button" className="btn btn-primary btn-block cook-log-btn" id="cook-mode-log" disabled={logging} onClick={() => void log()}>
          {logging ? dt("discover.loggingRecipe") : dt("discover.cookLogBtn", { servings: formatAmount(servings) })}
        </button>
        <button type="button" className="btn btn-ghost-sm cook-finish-close" onClick={closeCook}>
          {t("common.close")}
        </button>
      </div>
    );
  } else {
    const text = recipe.instructions[step - 1] ?? "";
    const duration = parseStepDuration(text);
    panel = (
      <div className="cook-panel cook-step">
        <span className="cook-step-num mono">{step}</span>
        <p className="cook-step-text">{text}</p>
        {duration ? <StepTimer key={step} duration={duration} open={open} /> : null}
      </div>
    );
  }

  return (
    <>
      <header className="cook-top">
        <button type="button" className="cook-close" id="cook-mode-close" aria-label={dt("discover.cookCloseAria")} data-close={SHEET_ID} onClick={closeCook}>
          <CloseIcon />
        </button>
        <span className="cook-top-name" id="cook-mode-name">
          {recipe.name}
        </span>
        <span className="cook-top-step mono" id="cook-mode-progress">
          {progress}
        </span>
      </header>
      <div className="cook-progress-track">
        {/* A CSSOM write, not an inline style attribute: CSP-safe. */}
        <div className="cook-progress-fill" id="cook-mode-bar" style={{ transform: `scaleX(${(step / (total + 1)).toFixed(4)})` }} />
      </div>
      <div className="cook-stage" id="cook-mode-stage" ref={stageRef}>
        {panel}
      </div>
      <footer className="cook-nav" id="cook-mode-nav" hidden={step > total}>
        <button type="button" className="btn btn-ghost-sm cook-prev" id="cook-mode-prev" hidden={step === 0} onClick={() => goto(step - 1)}>
          {dt("discover.cookBack")}
        </button>
        <button type="button" className="btn btn-primary cook-next" id="cook-mode-next" onClick={() => goto(step + 1)}>
          {step === 0 ? dt("discover.cookStart") : step === total ? dt("discover.cookFinish") : dt("discover.cookNext")}
        </button>
      </footer>
    </>
  );
}

export function CookModeSheet() {
  const { cook, cookOpen, cookSession } = useDiscover();
  const open = cookOpen && Boolean(cook);
  useScreenWakeLock(open);
  return (
    <Sheet id={SHEET_ID} open={open} onClose={closeCook} label={cook?.name ?? ""} sheetClassName="sheet sheet-cookmode" handle={false}>
      {cook ? <CookGuide key={cookSession} recipe={cook} open={open} /> : null}
    </Sheet>
  );
}
