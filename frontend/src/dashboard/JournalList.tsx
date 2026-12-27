// Today's Journal: a card per entry with its
// swipe tray, the part of the day between them, and the empty state. What it
// shows is journal.ts; the gesture is journalSwipe.ts.
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { getLocale } from "../i18n/runtime";
import { useT } from "../i18n";
import { getScanThumbnailUrl } from "../log/scanThumbs";
import { MacroMark } from "../pantry/MacroMark";
import { useRowEntrance } from "../progress/useRowEntrance";
import { getDay, subscribeDay } from "./day";
import { cardKey, dayPart, getJournal, type JournalLog, journalHost, journalRows, landsQuietly, reveal, subscribeJournal } from "./journal";
import { BADGE_ICONS, CameraIcon, DeleteIcon, FlameIcon, MACRO_ICONS, SaveIcon } from "./journalIcons";
import { place, wireSwipe } from "./journalSwipe";

const MARK_SIZE = 60; // inside the 70px box a photo fills
const EMPTY_MARK_SIZE = 64;
const ENTRANCE_BUDGET = 3; // what fits above the fold
const DIVIDERS = { morning: "dashboard.dayPartMorning", afternoon: "dashboard.dayPartAfternoon", evening: "dashboard.dayPartEvening" } as const;
const EMPTY_LINES = { morning: "dashboard.emptyLineMorning", afternoon: "dashboard.emptyLineDay", evening: "dashboard.emptyLineEvening" } as const;

export function JournalList() {
  const t = useT();
  const list = useRef<HTMLUListElement>(null);
  const before = useRef<Map<string, number> | null>(null);
  const subscribe = useMemo(
    () => (changed: () => void) =>
      subscribeJournal(() => {
        // Where the cards are now, before the change moves them.
        before.current = tops(list.current);
        changed();
      }),
    [],
  );
  const journal = useSyncExternalStore(subscribe, getJournal);
  const rows = useMemo(() => journalRows(journal.logs), [journal.logs]);
  const ids = useMemo(() => rows.map((r) => r.key), [rows]);
  const { animating, done } = useRowEntrance(ids, ENTRANCE_BUDGET);

  useLayoutEffect(() => {
    if (before.current) glide(list.current, before.current);
    before.current = null;
  });
  useScrollFade(list);

  // `paint`, not the id: the same entry edited twice scrolls twice.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (journal.highlight != null && !landsQuietly(journal.highlight)) list.current?.querySelector(".journal-card-new")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [journal.paint]);

  const swipe = useRef<ReturnType<typeof wireSwipe> | null>(null);
  useEffect(() => {
    if (!list.current) return;
    const wired = wireSwipe(list.current, {
      isOpen: (key) => getJournal().revealed === key,
      onDelete: (key) => {
        const log = getJournal().logs.find((l) => cardKey(l) === key);
        if (log) journalHost.remove(log);
      },
    });
    swipe.current = wired;
    return wired.stop;
  }, []);

  return (
    <ul id="log-list" ref={list} className="log-list journal-scroll">
      {rows.length === 0 ? <Empty /> : null}
      {rows.map((row) => {
        const entrance = animating.has(row.key) ? " is-inserted" : "";
        if (row.kind === "divider")
          return (
            <li key={row.key} data-id={row.key} className={`journal-card is-divider${entrance}`}>
              <span className="journal-divider" aria-hidden="true">
                <span className="journal-divider-label">{t(DIVIDERS[row.part])}</span>
                <span className="journal-divider-rule" />
              </span>
            </li>
          );
        return (
          <Card
            key={row.key}
            id={row.key}
            log={row.log}
            isNew={row.log.id === journal.highlight}
            open={row.key === journal.revealed}
            leaving={journal.leaving.has(row.key)}
            inserted={entrance !== ""}
            onEntered={() => done(row.key)}
            wasDragged={() => swipe.current?.dragged() ?? false}
          />
        );
      })}
    </ul>
  );
}

// ------------------------------------------------------------------- a card
interface CardProps {
  id: string;
  log: JournalLog;
  isNew: boolean;
  open: boolean;
  leaving: boolean;
  inserted: boolean;
  onEntered(): void;
  wasDragged(): boolean;
}

function Card({ id, log, isNew, open, leaving, inserted, onEntered, wasDragged }: CardProps) {
  const t = useT();
  const content = useRef<HTMLDivElement>(null);
  // Not on mount: a closed card's position is the swipe's to set.
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (open !== wasOpen.current && content.current) place(content.current, open);
    wasOpen.current = open;
  }, [open]);

  const photo = getScanThumbnailUrl(log.id);
  const Badge = photo ? undefined : BADGE_ICONS[log.source as keyof typeof BADGE_ICONS];
  const className = [
    "journal-card",
    isNew && "journal-card-new",
    log._pending && "journal-card-pending",
    open && "journal-card-revealed",
    leaving && "exiting",
    inserted && "is-inserted",
  ]
    .filter(Boolean)
    .join(" ");
  const tap = () => {
    // A tap on a card with its tray open only closes the tray.
    if (open) reveal(null);
    else journalHost.edit(log);
  };
  return (
    <li
      data-id={id}
      className={className}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && e.animationName === "journal-card-in") onEntered();
      }}
    >
      {/* Under the card until it is swiped aside, or a keyboard lands here. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only follows its buttons' focus */}
      <div
        className="journal-card-swipe-actions"
        onFocus={(e) => {
          if (e.target.matches(":focus-visible")) reveal(id);
        }}
        onBlur={(e) => {
          if (open && !e.currentTarget.contains(e.relatedTarget)) reveal(null);
        }}
      >
        <button type="button" className="journal-swipe-btn journal-swipe-save" data-action="save-favorite" aria-label={`${t("saved.saveAction")}: ${log.food_name}`} onClick={() => journalHost.saveAsMeal(log)}>
          <SaveIcon />
          <span>{t("dashboard.swipeSave")}</span>
        </button>
        <button type="button" className="journal-swipe-btn journal-swipe-delete" data-action="swipe-delete" aria-label={`${t("common.delete")}: ${log.food_name}`} onClick={() => journalHost.remove(log)}>
          <DeleteIcon />
          <span>{t("common.delete")}</span>
        </button>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a button cannot hold this layout */}
      <div
        ref={content}
        className="journal-card-content"
        role="button"
        tabIndex={0}
        onClick={(e) => {
          if (wasDragged()) return;
          const img = e.target;
          if (!open && img instanceof HTMLImageElement) journalHost.openPhoto(log, img);
          else tap();
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          tap();
        }}
      >
        <div className="journal-card-media">
          {photo ? (
            <img className="journal-card-photo" src={photo} alt="" loading="lazy" draggable={false} />
          ) : (
            <span className="journal-card-mark">
              <MacroMark macros={log} size={MARK_SIZE} />
            </span>
          )}
          {Badge ? (
            <span className="journal-card-badge" aria-hidden="true">
              <Badge />
            </span>
          ) : null}
        </div>
        <div className="journal-card-body">
          <div className="journal-card-top">
            <span className="journal-card-name">
              {log.food_name}
              {log._pending ? <span className="pending-sync-dot" role="img" aria-label={t("sync.pendingLabel")} title={t("sync.pendingLabel")} /> : null}
            </span>
            <span className="journal-card-time">{new Date(log.logged_at).toLocaleTimeString(getLocale(), { hour: "numeric", minute: "2-digit" })}</span>
          </div>
          <div className="journal-cal-row">
            <span className="journal-cal-flame" aria-hidden="true">
              <FlameIcon />
            </span>
            <span className="journal-cal-value mono">{Math.round(log.calories || 0).toLocaleString(getLocale())}</span>{" "}
            <span className="journal-cal-unit">{t("dashboard.caloriesWord")}</span>
          </div>
          <div className="journal-card-macros">
            <WorkoutTag tag={log.workout_tag} />
            {(["protein", "carbs", "fats"] as const).map((macro) => {
              const Icon = MACRO_ICONS[macro];
              return (
                <span key={macro} className={`journal-macro journal-macro-${macro}`} role="img" aria-label={`${t(`dashboard.${macro}`)} ${Math.round(log[macro] || 0)}g`}>
                  <span className="journal-macro-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="journal-macro-value">{Math.round(log[macro] || 0)}g</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </li>
  );
}

export function WorkoutTag({ tag }: { tag?: string | null }) {
  const t = useT();
  if (tag !== "pre_workout" && tag !== "post_workout") return null;
  return <span className={`workout-tag-badge workout-tag-badge-${tag}`}>{t(tag === "pre_workout" ? "workoutTag.preShort" : "workoutTag.postShort")}</span>;
}

// ------------------------------------------------------------ nothing logged
function Empty() {
  const t = useT();
  const ended = useSyncExternalStore(subscribeDay, () => getDay().ended);
  return (
    <li className="journal-empty" id="log-empty">
      <span className="journal-empty-mark" id="journal-empty-mark" aria-hidden="true">
        <MacroMark macros={{}} size={EMPTY_MARK_SIZE} />
      </span>
      <p className="journal-empty-line" id="journal-empty-line">
        {t(EMPTY_LINES[dayPart(new Date().getHours())])}
      </p>
      <p className="journal-empty-sub" id="journal-empty-sub">
        {t("dashboard.emptySub")}
      </p>
      {/* Nothing can be logged to an ended day. */}
      <div className="journal-empty-actions" id="journal-empty-actions" hidden={ended}>
        <button type="button" className="btn btn-primary journal-empty-cta" data-scan-mode="photo" onClick={() => journalHost.scan("photo")}>
          <CameraIcon />
          <span>{t("dashboard.emptyScanCta")}</span>
        </button>
        <button type="button" className="journal-empty-alt" data-scan-mode="describe" onClick={() => journalHost.scan("describe")}>
          {t("dashboard.emptyDescribeCta")}
        </button>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- movement
const rowsOf = (list: HTMLElement) => [...list.children] as HTMLElement[];

/** Each row's place in the list, moving or not. */
function tops(list: HTMLElement | null): Map<string, number> | null {
  if (!list) return null;
  const origin = list.getBoundingClientRect().top;
  return new Map(rowsOf(list).map((li) => [li.dataset.id ?? "", li.getBoundingClientRect().top - origin]));
}

/** Eases every row that the change moved from where it was. */
function glide(list: HTMLElement | null, from: Map<string, number>): void {
  if (!list || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const rows = rowsOf(list).filter((li) => from.has(li.dataset.id ?? "") && !li.classList.contains("exiting"));
  for (const li of rows) for (const a of li.getAnimations()) if (a.id === "glide") a.cancel();
  const origin = list.getBoundingClientRect().top;
  const moves = rows.map((li) => [li, (from.get(li.dataset.id ?? "") as number) - (li.getBoundingClientRect().top - origin)] as const);
  for (const [li, dy] of moves)
    if (Math.abs(dy) >= 1) li.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { id: "glide", duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
}

/** The list's cut ends fade, each only while there is more that way. Measured
 *  from layout (offsetTop), so a card mid-entrance does not count as more. */
function useScrollFade(ref: RefObject<HTMLUListElement | null>): void {
  useLayoutEffect(() => {
    if (ref.current) updateFade(ref.current);
  });
  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    const update = () => updateFade(list);
    list.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(list);
    return () => {
      list.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [ref]);
}

function updateFade(list: HTMLElement): void {
  const first = list.firstElementChild as HTMLElement | null;
  const last = list.lastElementChild as HTMLElement | null;
  const height = first && last ? last.offsetTop + last.offsetHeight - first.offsetTop : 0;
  const atBottom = list.scrollTop + list.clientHeight >= height - 1;
  list.classList.toggle("has-more-below", !atBottom);
  list.classList.toggle("has-more-above", list.scrollTop > 1);
}
