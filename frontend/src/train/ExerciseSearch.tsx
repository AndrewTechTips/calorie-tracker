// The exercise search (UPGRADE_PLAN.md Phase 3.2e; was
// js/workouts/exerciseSearch.js), shared by the session logger's picker and
// the routine editor. Same markup and classes as the legacy controller built.
//
// What it keeps:
//   - 400 ms of quiet before a request: the endpoint is rate limited
//     (20/minute; 6/10 seconds) and there is no submit button, so every
//     keystroke is a candidate. A newer request aborts the one in flight.
//   - One character is never a query. An empty one is the curated popular list.
//   - Romanian words are translated before the query leaves, because the
//     catalog is English.
//   - At most six results; more says so, since narrowing the query (not
//     scrolling) is the way to the rest.
//   - Whatever was typed, unless it is already an exact match, is offered as
//     a custom exercise, FIRST, and Enter goes straight there. A custom
//     exercise always passes through the muscle-group step (or Skip), which
//     is what puts it on the muscle map.
//   - Back from that step restores the last results from memory when the
//     input has not changed, instead of spending a request on them.
// A parent that wants a fresh search remounts it with a new `key`.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "../../js/api.js";
import { MUSCLE_GROUPS, translateCategory, translateExerciseName, translateQueryToEnglish } from "../../js/exerciseI18n.js";
import type { components } from "../api/schema";
import { useLanguage, useT } from "../i18n";

type ExerciseResult = Pick<components["schemas"]["ExerciseResult"], "name" | "category">;

export const SEARCH_DEBOUNCE_MS = 400;
export const MAX_VISIBLE_RESULTS = 6;

type View = { kind: "none" } | { kind: "results"; query: string; exercises: ExerciseResult[] } | { kind: "custom"; name: string };

interface Props {
  inputId: string;
  resultsId: string;
  label: string;
  onSelect: (name: string, category: string | null) => void;
  autoFocus?: boolean;
}

const PLUS = (
  <svg className="wd-exercise-result-custom-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export function ExerciseSearch({ inputId, resultsId, label, onSelect, autoFocus = false }: Props) {
  const t = useT();
  const lang = useLanguage();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>({ kind: "none" });
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inflight = useRef<AbortController | null>(null);
  const lastResults = useRef<{ query: string; exercises: ExerciseResult[] }>({ query: "", exercises: [] });

  const cancel = () => {
    clearTimeout(timer.current);
    inflight.current?.abort();
  };

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus({ preventScroll: true });
    return () => {
      clearTimeout(timer.current);
      inflight.current?.abort();
    };
  }, [autoFocus]);

  const showResults = (raw: string, exercises: ExerciseResult[]) => {
    lastResults.current = { query: raw, exercises };
    setView({ kind: "results", query: raw, exercises });
  };

  const run = async () => {
    const raw = (inputRef.current?.value ?? "").trim();
    inflight.current?.abort();
    if (raw.length === 1) {
      setView({ kind: "none" });
      return;
    }
    const controller = new AbortController();
    inflight.current = controller;
    const backendQuery = raw ? translateQueryToEnglish(raw, lang) : raw;
    try {
      const exercises = (await api.searchExercises(backendQuery ? { q: backendQuery } : {}, { signal: controller.signal })) as ExerciseResult[];
      if (controller.signal.aborted) return;
      showResults(raw, exercises || []);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      if (controller.signal.aborted) return;
      showResults(raw, []);
    }
  };

  const schedule = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(run, SEARCH_DEBOUNCE_MS);
  };

  const pick = (name: string, category: string | null) => {
    cancel();
    onSelect(name, category);
  };

  const back = () => {
    inputRef.current?.focus();
    if (query.trim() === lastResults.current.query) {
      setView({ kind: "results", ...lastResults.current });
    } else {
      setView({ kind: "none" });
      schedule();
    }
  };

  let content: ReactNode = null;
  if (view.kind === "custom") {
    content = (
      <div className="wd-custom-exercise-confirm">
        <div className="wd-custom-exercise-confirm-header">
          <button type="button" className="wd-custom-exercise-back" aria-label={t("workoutDiary.customExerciseBackAriaLabel")} onClick={back}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <span className="wd-custom-exercise-eyebrow">{t("workoutDiary.customExerciseEyebrow")}</span>
        </div>
        <p className="wd-custom-exercise-name">{view.name}</p>
        <p className="wd-custom-exercise-confirm-label">{t("workoutDiary.customExerciseMuscleLabel")}</p>
        <div className="wd-muscle-chip-row">
          {(MUSCLE_GROUPS as string[]).map((group) => (
            <button key={group} type="button" className="wd-muscle-chip" onClick={() => pick(view.name, group)}>
              {translateCategory(group, lang)}
            </button>
          ))}
        </div>
        <button type="button" className="wd-custom-exercise-skip" onClick={() => pick(view.name, null)}>
          {t("workoutDiary.customExerciseSkip")}
        </button>
      </div>
    );
  } else if (view.kind === "results") {
    const trimmed = view.query.trim();
    const exact = view.exercises.some((ex) => ex.name.toLowerCase() === trimmed.toLowerCase());
    const custom = trimmed && !exact;
    const visible = view.exercises.slice(0, MAX_VISIBLE_RESULTS);
    const more = view.exercises.length - MAX_VISIBLE_RESULTS;
    content =
      custom || visible.length ? (
        <>
          {custom ? (
            <button type="button" className="wd-exercise-result wd-exercise-result-custom" onClick={() => setView({ kind: "custom", name: trimmed })}>
              {PLUS}
              <span className="wd-exercise-result-name">{t("workoutDiary.createCustomExercise", { name: trimmed })}</span>
            </button>
          ) : null}
          {visible.map((ex) => (
            <button key={ex.name} type="button" className="wd-exercise-result" onClick={() => pick(ex.name, ex.category || null)}>
              <span className="wd-exercise-result-name">{translateExerciseName(ex.name, lang)}</span>
              <span className="wd-exercise-result-meta">{translateCategory(ex.category, lang) || ""}</span>
            </button>
          ))}
          {more > 0 ? <p className="wd-exercise-search-hint">{t("workoutDiary.exerciseSearchMoreHint", { count: more })}</p> : null}
        </>
      ) : (
        <p className="empty-state">{t("workoutDiary.exerciseSearchEmpty")}</p>
      );
  }

  return (
    <>
      <label className="field">
        <span>{label}</span>
        <input
          ref={inputRef}
          type="text"
          id={inputId}
          placeholder={t("workoutDiary.exerciseSearchPlaceholder")}
          maxLength={100}
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            schedule();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // Enter is the fast path for someone who knows what they want: the
            // muscle-group step at once, with the typing's pending search
            // cancelled so it cannot land on top of it.
            e.preventDefault();
            const name = query.trim();
            if (!name) return;
            cancel();
            setView({ kind: "custom", name });
          }}
        />
      </label>
      <div className="wd-exercise-search-results" id={resultsId}>
        {content}
      </div>
    </>
  );
}
