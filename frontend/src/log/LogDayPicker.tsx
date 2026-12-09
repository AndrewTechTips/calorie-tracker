// The day pill and its chips (see logDay.ts for what it is for). Same classes
// and ARIA as the legacy js/logDayPicker.js, so style.css needs nothing new.
import { useSyncExternalStore } from "react";
import { getLocale } from "../../js/i18n.js";
import { useLanguage, useT } from "../i18n";
import { capitalised, fromDateStr, LOG_WINDOW_DAYS, type LogDayModel, relativeDay, windowDays } from "./logDay";

export function LogDayPicker({ model, optionsId, onChange }: { model: LogDayModel; optionsId: string; onChange?: (date: string | null) => void }) {
  const t = useT();
  useLanguage();
  const { today, value, lockedDate, open } = useSyncExternalStore(model.subscribe, model.getState, model.getState);
  const locale = getLocale();
  const current = value || today;
  const shortDate = fromDateStr(current).toLocaleDateString(locale, { month: "short", day: "numeric" });
  const relative = relativeDay(current, today);
  const name = relative
    ? t(relative === "today" ? "logDay.today" : "logDay.yesterday")
    : capitalised(fromDateStr(current).toLocaleDateString(locale, { weekday: "long" }), locale);

  return (
    <>
      <button
        type="button"
        className={`log-day-pill${current !== today ? " is-past" : ""}`}
        aria-expanded={open}
        aria-controls={optionsId}
        aria-label={t("logDay.changeAria", { day: name, date: shortDate })}
        onClick={() => model.toggleOpen()}
      >
        <svg className="log-day-pill-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
          <path d="M3.5 9.5h17M8 3v3.5M16 3v3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span className="log-day-pill-text">{t("logDay.pill", { day: name, date: shortDate })}</span>
        <svg className="log-day-pill-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M7 10l5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="log-day-options" id={optionsId} hidden={!open}>
        <div className="log-day-chips" role="radiogroup" aria-label={t("logDay.groupAria")}>
          {windowDays(today).map((date) => {
            const d = fromDateStr(date);
            const selected = date === current;
            const locked = date === lockedDate;
            return (
              // biome-ignore lint/a11y/useSemanticElements: a radio group of buttons keeps the chips' look and the legacy markup
              <button
                key={date}
                type="button"
                className={`log-day-chip${selected ? " active" : ""}${locked ? " locked" : ""}`}
                role="radio"
                data-date={date}
                aria-checked={selected}
                disabled={locked}
                title={locked ? t("day.addBlockedToast") : ""}
                aria-label={d.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" })}
                onClick={() => {
                  const picked = model.pick(date);
                  if (picked !== undefined) onChange?.(picked);
                }}
              >
                {/* Only today gets a word: seven chips share one phone-width
                    row, and "Yesterday" does not fit in a seventh of it. */}
                <span className="log-day-chip-name">{date === today ? t("logDay.today") : d.toLocaleDateString(locale, { weekday: "short" })}</span>
                <span className="log-day-chip-num mono">{String(d.getDate())}</span>
              </button>
            );
          })}
        </div>
        <p className="log-day-hint">{t("logDay.hint", { days: LOG_WINDOW_DAYS })}</p>
      </div>
    </>
  );
}
