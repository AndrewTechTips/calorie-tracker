// Choosing exercises: by muscle group first, by name when that is quicker.
//
// It opens over everything, the routine editor's sheet too, so its root goes
// to the end of the page each time (pickerStore.ts holds the rest).
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFullscreenDialog } from "../components/dialogFocus";
import { BackIcon, CheckIcon, CloseIcon, InfoIcon, PlusIcon } from "../components/icons";
import { useLanguage } from "../i18n";
import { countedExercises } from "../i18n/counted";
import { vibrate } from "../lib/haptics";
import { lockAppScroll, unlockAppScroll } from "../shell/scrollLock";
import { selectedDate } from "./diaryStore";
import { GROUPS } from "./exercises/catalogue";
import { exerciseNamed, keyOf } from "./exercises/find";
import { groupOfSet, lastByExercise, type Sessions } from "./history";
import { countedReps, countedSeconds, hintOf, groupName, longDay, number, shownName, useGT } from "./i18n";
import { openInfo } from "./infoStore";
import { startOrOpenSession } from "./logger";
import {
  addOwn,
  asPlan,
  askAboutOwn,
  backToSearch,
  canAddOwn,
  type Choice,
  closePicker,
  type Section,
  sectionsFor,
  setQuery,
  setTab,
  type Tab,
  toggle,
  usePicker,
} from "./pickerStore";
import { type LoggedSet, todayIso } from "./sessionModel";
import { useSessions } from "./useSessions";

const SECTION_NAME = {
  chosen: "gym.secChosen",
  recent: "gym.secRecent",
  own: "gym.secOwn",
  popular: "gym.secPopular",
  others: "gym.secOthers",
  results: "gym.secResults",
} as const satisfies Record<Section["key"], string>;

function Row({ choice, on, last }: { choice: Choice; on: boolean; last: LoggedSet[] | undefined }) {
  const t = useGT();
  const exercise = exerciseNamed(choice.name);
  const name = shownName(choice.name);
  const best = last?.reduce((a, b) => (b.weight_kg > a.weight_kg ? b : a));
  const group = groupOfSet({ exercise_name: choice.name, category: choice.category });
  const about = best
    ? best.weight_kg > 0
      ? t("gym.lastKg", { kg: number(best.weight_kg), n: best.reps })
      : t("gym.last", { amount: exercise?.unit === "time" ? countedSeconds(best.reps) : countedReps(best.reps) })
    : exercise
      ? hintOf(exercise)
      : [t("gym.yourOwn"), group ? groupName(group).toLowerCase() : null].filter(Boolean).join(", ");
  return (
    <li className={on ? "gym-row gym-row-on" : "gym-row"}>
      <button
        type="button"
        className="gym-row-main"
        aria-pressed={on}
        onClick={() => {
          vibrate(8);
          toggle(choice);
        }}
      >
        <span className="gym-tick" aria-hidden="true">
          <CheckIcon />
        </span>
        <span className="gym-row-text">
          <span className="gym-row-name">{name}</span>
          <span className="gym-row-about">{about}</span>
        </span>
      </button>
      <button type="button" className="gym-info-btn" aria-label={t("gym.howAria", { name })} onClick={() => openInfo(choice.name)}>
        <InfoIcon />
      </button>
    </li>
  );
}

function Tabs({ tab, searching, today, adding }: { tab: Tab; searching: boolean; today: boolean; adding: boolean }) {
  const t = useGT();
  const row = useRef<HTMLDivElement>(null);
  const tabs: [Tab, string][] = [["today", t(today && !adding ? "gym.forToday" : "gym.suggested")], ...GROUPS.map((g): [Tab, string] => [g, groupName(g)]), ["gear", t("gym.noGear")]];
  // biome-ignore lint/correctness/useExhaustiveDependencies: the one chosen comes into view
  useEffect(() => {
    row.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }, [tab]);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a scrolling row everywhere
    <div className="gym-tabs" ref={row} role="group" aria-label={t("gym.tabsAria")}>
      {tabs.map(([id, name]) => (
        <button key={id} type="button" className="gym-chip" aria-pressed={!searching && tab === id} onClick={() => setTab(id)}>
          {name}
        </button>
      ))}
    </div>
  );
}

/** Somebody's own exercise: which group it counts for. */
function OwnGroup({ name }: { name: string }) {
  const t = useGT();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return (
    <section className="gym-own">
      <h3 className="gym-own-title" ref={title} tabIndex={-1}>
        {t("gym.ownAsk", { name })}
      </h3>
      <div className="gym-chips">
        {GROUPS.map((g) => (
          <button key={g} type="button" className="gym-chip" onClick={() => addOwn(g)}>
            {groupName(g)}
          </button>
        ))}
      </div>
      <div className="gym-own-more">
        <button type="button" className="gym-quiet-btn" onClick={backToSearch}>
          {t("gym.back")}
        </button>
        <button type="button" className="gym-quiet-btn" onClick={() => addOwn(null)}>
          {t("gym.ownSkip")}
        </button>
      </div>
    </section>
  );
}

function List() {
  const t = useGT();
  useLanguage();
  const { tab, query, groups, pinned, there, chosen } = usePicker();
  const sessions = useSessions() as Sessions;
  // Typing stays quick; the list follows.
  const asked = useDeferredValue(query);
  const last = useMemo(() => lastByExercise(sessions), [sessions]);
  const sections = useMemo(() => sectionsFor({ tab, query: asked, groups, pinned, there }, sessions), [tab, asked, groups, pinned, there, sessions]);
  const on = new Set(chosen.map((c) => keyOf(c.name)));
  const wanted = asked.trim();
  return (
    <>
      {sections.map((section) => (
        <section key={section.key} className="gym-section">
          <h3 className="gym-label">{t(SECTION_NAME[section.key])}</h3>
          <ul className="gym-list">
            {section.choices.map((choice) => (
              <Row key={keyOf(choice.name)} choice={choice} on={on.has(keyOf(choice.name))} last={last.get(keyOf(choice.name))} />
            ))}
          </ul>
        </section>
      ))}
      {wanted && !sections.length ? (
        <p className="gym-none" role="status">
          {t("gym.notInList")}
        </p>
      ) : null}
      {canAddOwn(wanted) ? (
        <button type="button" className="gym-card gym-add-own" onClick={askAboutOwn}>
          <PlusIcon />
          <span className="gym-row-text">
            <span className="gym-row-name">{t("gym.addOwn", { name: wanted })}</span>
            <span className="gym-row-about">{t("gym.addOwnSub")}</span>
          </span>
        </button>
      ) : null}
    </>
  );
}

export function ExercisePicker() {
  const t = useGT();
  useLanguage();
  const picker = usePicker();
  const { open, opens, onDone, tab, query, chosen, naming } = picker;
  const view = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  // Before the focus goes in: moving it later would drop the focus.
  useLayoutEffect(() => {
    if (!open) return;
    const root = view.current?.parentElement;
    if (root) document.body.append(root);
    lockAppScroll("picker");
    return () => unlockAppScroll("picker");
  }, [open]);
  useFullscreenDialog(view, open, closePicker);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another list starts at its top
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [opens, tab, query, naming]);

  const day = selectedDate();
  const today = day === todayIso();
  const done = async () => {
    if (!chosen.length || busy) return;
    const plan = asPlan(chosen);
    if (onDone) {
      closePicker();
      onDone(plan);
      return;
    }
    setBusy(true);
    const started = await startOrOpenSession({ plan });
    setBusy(false);
    if (started) closePicker();
  };

  return (
    <div id="exercise-picker-view" className="fullscreen-view gym-view over-sheets" ref={view} role="dialog" aria-modal="true" aria-labelledby="exercise-picker-title" tabIndex={-1} hidden={!open}>
      {open ? (
        <>
          <header className="gym-head">
            <button type="button" className="fullscreen-view-close" aria-label={t("gym.back")} onClick={closePicker}>
              <BackIcon />
            </button>
            <div className="gym-head-text">
              <h2 id="exercise-picker-title">{t("gym.pickTitle")}</h2>
              {!onDone && !today ? <p className="gym-quiet">{t("gym.pickFor", { day: longDay(day) })}</p> : null}
            </div>
          </header>
          <div className="gym-tools">
            <div className="gym-search">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
                <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <input
                ref={search}
                id="exercise-search"
                type="text"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={100}
                placeholder={t("gym.searchPlaceholder")}
                aria-label={t("gym.searchLabel")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur(); // the keyboard makes room for the results
                }}
              />
              {query ? (
                <button
                  type="button"
                  className="gym-search-clear"
                  aria-label={t("gym.clearSearch")}
                  onClick={() => {
                    setQuery("");
                    search.current?.focus();
                  }}
                >
                  <CloseIcon />
                </button>
              ) : null}
            </div>
            <Tabs tab={tab} searching={query.trim() !== ""} today={today} adding={onDone !== null} />
          </div>
          <div className="fullscreen-view-body gym-body" ref={body}>
            {naming ? <OwnGroup name={naming} /> : <List />}
          </div>
          <footer className="gym-foot">
            <button type="button" className="btn btn-primary btn-block" id="exercise-picker-done" disabled={!chosen.length || busy} onClick={() => void done()}>
              {chosen.length ? t(onDone ? "gym.addThese" : "gym.startWith", { exercises: countedExercises(chosen.length) }) : t("gym.pickOne")}
            </button>
          </footer>
        </>
      ) : null}
    </div>
  );
}
