// The row of foods to log again. What is in it, and in
// what order, is logAgain.ts's.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "../i18n";
import { MacroMark } from "../pantry/MacroMark";
import { holdStill } from "./holdStill";
import { type Again, getLogAgain, logAgainHost, subscribeLogAgain } from "./logAgain";
import { getLocale } from "../i18n/runtime";

const MARK_SIZE = 38;
/** How long a card says it was logged. Taps on it meanwhile are the same one. */
const DONE_MS = 1400;

export function LogAgain() {
  const t = useT();
  const items = useSyncExternalStore(subscribeLogAgain, getLogAgain);
  if (!items.length) return null;
  return (
    <section className="log-again" aria-labelledby="log-again-title">
      <div className="section-heading">
        <h2 id="log-again-title">{t("dashboard.logAgain")}</h2>
      </div>
      <ul className="log-again-strip">
        {items.map((item) => (
          <li key={item.key}>
            <Card item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Card({ item }: { item: Again }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const tap = (card: HTMLElement) => {
    if (done || !holdStill(card, () => logAgainHost.log(item))) return;
    setDone(true);
    timer.current = window.setTimeout(() => setDone(false), DONE_MS);
  };
  return (
    <button
      type="button"
      className={`log-again-card${done ? " is-done" : ""}`}
      aria-label={t("dashboard.logAgainItem", { name: item.name, calories: item.calories })}
      onClick={(e) => tap(e.currentTarget)}
    >
      <span className="log-again-media">{item.photo ? <img src={item.photo} alt="" draggable={false} /> : <MacroMark macros={item.macros} size={MARK_SIZE} />}</span>
      <span className="log-again-text">
        <span className="log-again-name">{item.name}</span>
        <span className="log-again-cal">{`${item.calories.toLocaleString(getLocale())} kcal`}</span>
      </span>
      <span className="log-again-add" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path className="log-again-plus" d="M12 6v12M6 12h12" />
          <path className="log-again-check" d="M6 12.5l4 4 8-9" pathLength="1" />
        </svg>
      </span>
    </button>
  );
}
