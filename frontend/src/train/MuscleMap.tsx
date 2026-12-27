// The muscle map: what this week covered, drawn on a body.
//
// Constraints carried over unchanged (see CLAUDE.md, "Workouts"):
//   - Hand-authored inline SVG: the CSP allows no muscle-map library.
//   - The drawing is decorative (aria-hidden). The legend of real buttons,
//     each carrying its group's name and set count as text, is the control;
//     an untrained group is also drawn dashed and unfilled, so "zero"
//     survives greyscale.
//   - Shapes MEET rather than overlap: a later path wins the hit test for the
//     whole overlap, which once made every Shoulders region untappable.
//     `pointer-events: all` on .muscle-region (style.css) is what makes an
//     unfilled region tappable at all.
import { countedSets } from "../i18n/counted";
import { type CSSProperties, type MouseEvent, type ReactElement, useState } from "react";
import { useLanguage, useT } from "../i18n";
import type { Group } from "./exercises/catalogue";
import { keyOf } from "./exercises/find";
import { shownName, useGT } from "./i18n";
import { chooseExercises } from "./index";
import { computeMuscleStats, daysSince, MUSCLE_HEATMAP_CATEGORIES, type MuscleGroup } from "./muscleStats";
import { useSessions } from "./useSessions";

const VIEWBOX = "0 0 120 232";
// A group is rarely worked with more than three or four movements a week, and
// the panel is a glance surface under a drawing, not an archive.
const DETAIL_EXERCISE_LIMIT = 4;
// Mirroring about x = 60: one side is authored, the renderer draws both, so
// the halves cannot drift apart.
const MIRROR = "translate(120,0) scale(-1,1)";

interface Shape {
  d: string;
  mirror: boolean;
}
interface Region extends Shape {
  group: MuscleGroup;
}

// The body itself, never tinted: what makes the regions read as a person.
const SILHOUETTE: Shape[] = [
  { d: "M54 26h12v11c-4 3-8 3-12 0z", mirror: false }, // neck
  {
    d: "M60 34C50 34 43 37 41 44L38 60C37 71 37 81 39 90L44 106C45 111 45 114 44 118H76C75 114 75 111 76 106L81 90C83 81 83 71 82 60L79 44C77 37 70 34 60 34Z",
    mirror: false,
  },
  { d: "M41 44C34 47 30 53 29 62L26 96C25 107 24 117 24 127C24 134 26 138 29 138C33 138 35 134 35 127L37 105L40 80L43 58Z", mirror: true },
  { d: "M44 118V152C44 166 45 180 46 192L47 210C47 218 48 222 51 222H56C58 222 59 218 59 210V190L60 160V118Z", mirror: true },
];

// The deltoid has a real interior (a crescent left its middle untappable);
// the arms start below the deltoid's lower edge (y 77) so they never cover it.
const SHOULDER: Region = { group: "Shoulders", d: "M46 40C37 42 31 49 30 59C29 66 30 72 33 77L41 74C39 66 39 57 43 50Z", mirror: true };
const BICEPS: Region = { group: "Arms", d: "M39 78C35 80 32 85 31 92L30 104C34 104 36 100 37 94L38 84Z", mirror: true };
const FOREARM: Region = { group: "Arms", d: "M30 106L28 118C27 125 27 130 28 134C32 133 34 129 34 122L35 110Z", mirror: true };
const THIGH: Region = { group: "Legs", d: "M45 122H59V150C59 160 58 166 56 171H48C46 166 45 160 45 150Z", mirror: true };
const CALF: Region = { group: "Legs", d: "M47 178H57V197C57 204 56 209 54 212H50C48 209 47 204 47 197Z", mirror: true };

const FRONT_REGIONS: Region[] = [
  SHOULDER,
  // Stops short of the centre line: two pectorals with a sternum between them.
  { group: "Chest", d: "M58 46L48 49C44 51 43 56 43 63C43 69 46 73 51 73L58 72Z", mirror: true },
  BICEPS,
  FOREARM,
  { group: "Core", d: "M50 76H70L69 93C68 103 65 111 60 117C55 111 52 103 51 93Z", mirror: false },
  THIGH,
  CALF,
];

const BACK_REGIONS: Region[] = [
  SHOULDER,
  // Lat and trap as one shape: the six-bucket data cannot tell them apart.
  { group: "Back", d: "M59 42L48 46C43 49 41 55 41 65C41 77 45 87 51 93L59 97Z", mirror: true },
  BICEPS,
  FOREARM,
  { group: "Core", d: "M51 101H69L68 113C67 119 64 124 60 127C56 124 53 119 52 113Z", mirror: false },
  THIGH,
  CALF,
];

type GroupKey = `muscleMap.group${MuscleGroup}`;

function Figure({
  side,
  regions,
  paint,
  caption,
}: {
  side: "front" | "back";
  regions: Region[];
  paint: (group: MuscleGroup) => { style: CSSProperties; empty: string; selected: string };
  caption: string;
}) {
  const shapes = (list: Shape[], render: (shape: Shape, transform: string | undefined, key: string) => ReactElement) =>
    list.flatMap((shape, i) => [render(shape, undefined, `${i}`), ...(shape.mirror ? [render(shape, MIRROR, `${i}m`)] : [])]);
  return (
    <figure className="muscle-figure" data-side={side}>
      <svg className="muscle-figure-svg" viewBox={VIEWBOX} aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet">
        <ellipse className="muscle-figure-base" cx="60" cy="17" rx="11" ry="13" />
        {shapes(SILHOUETTE, (s, transform, key) => (
          <path key={`b${key}`} className="muscle-figure-base" transform={transform} d={s.d} />
        ))}
        {shapes(regions, (s, transform, key) => {
          const group = (s as Region).group;
          const p = paint(group);
          return (
            <path
              key={`r${key}`}
              className="muscle-region"
              data-group={group}
              data-empty={p.empty}
              data-selected={p.selected}
              style={p.style}
              transform={transform}
              d={s.d}
            />
          );
        })}
      </svg>
      <figcaption className="muscle-figure-caption" data-caption={side}>
        {caption}
      </figcaption>
    </figure>
  );
}

export function MuscleMap() {
  const t = useT();
  useLanguage();
  const sessions = useSessions();
  const [picked, setPicked] = useState<MuscleGroup | null>(null);
  const { stats, max } = computeMuscleStats(sessions.flatMap((s) => s.sets || []));
  const label = (group: MuscleGroup) => t(`muscleMap.group${group}` as GroupKey);
  // An emptied week drops the selection, so it does not come back by itself
  // when the week fills again (an undo). Setting state while rendering is
  // React's documented way to adjust state to new data.
  if (max === 0 && picked !== null) setPicked(null);
  const selected = max === 0 ? null : picked;
  // Tapping the current selection clears it, so a mistap is undone by a
  // second tap.
  const select = (group: MuscleGroup) => setPicked((current) => (current === group ? null : group));

  if (max === 0) {
    // The figure is hidden rather than drawn all grey: a blank body reads as
    // "this is broken", not "you have not trained this week".
    return (
      <p className="empty-state" id="muscle-map-empty">
        <span className="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 3.2c1.2 3 4.3 4.8 4.3 8.7a4.3 4.3 0 01-8.6 0c0-1.7.9-2.6 1.7-3.5-.1 1.4.7 2 1.5 1.5-.8-2.1.2-4.7 1.1-6.7z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span>{t("muscleMap.empty")}</span>
      </p>
    );
  }

  // Relative to the week's busiest group: the question is "what did I cover",
  // never "did I train enough".
  const paint = (group: MuscleGroup) => ({
    style: { "--muscle-intensity": String(stats[group].count / max) } as CSSProperties,
    empty: stats[group].count === 0 ? "true" : "false",
    selected: selected === group ? "true" : "false",
  });
  const onDrawingClick = (e: MouseEvent<HTMLDivElement>) => {
    const group = (e.target as Element).closest?.(".muscle-region")?.getAttribute("data-group") as MuscleGroup | null;
    if (group) select(group);
  };
  const neglected = MUSCLE_HEATMAP_CATEGORIES.filter((c) => stats[c].count === 0);

  return (
    <>
      {/* The drawing is the enhancement; the legend below is the control, so
          this needs no keyboard handling of its own. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the legend buttons are the keyboard path */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: decorative, duplicated by the legend */}
      <div className="muscle-map-body" id="muscle-map-body" onClick={onDrawingClick}>
        <Figure side="front" regions={FRONT_REGIONS} paint={paint} caption={t("muscleMap.sideFront")} />
        <Figure side="back" regions={BACK_REGIONS} paint={paint} caption={t("muscleMap.sideBack")} />
      </div>
      <div className="muscle-map-legend" id="muscle-map-legend">
        {MUSCLE_HEATMAP_CATEGORIES.map((group) => (
          <button
            key={group}
            type="button"
            className="muscle-legend-chip"
            data-group={group}
            data-empty={stats[group].count === 0 ? "true" : "false"}
            aria-pressed={selected === group}
            aria-label={`${label(group)}: ${countedSets(stats[group].count)}`}
            onClick={() => select(group)}
          >
            <span className="muscle-legend-name">{label(group)}</span>
            <span className="muscle-legend-count mono">{stats[group].count}</span>
          </button>
        ))}
      </div>
      {selected ? <Detail group={selected} entry={stats[selected]} label={label(selected)} /> : null}
      <p className="muscle-map-hint" id="muscle-map-hint" data-tone={neglected.length ? "warn" : "ok"}>
        {neglected.length ? t("muscleMap.neglected", { names: neglected.map(label).join(", ") }) : t("muscleMap.allCovered")}
      </p>
    </>
  );
}

/** What the exercise list calls the parts of the drawing. */
const GROUPS_IN: Record<MuscleGroup, Group[]> = {
  Chest: ["chest"],
  Back: ["back"],
  Legs: ["legs", "glutes", "calves"],
  Shoulders: ["shoulders"],
  Arms: ["biceps", "triceps"],
  Core: ["abs"],
};

/** One exercise under two old names is one line. */
function merged(exercises: { name: string; count: number }[]) {
  const byKey = new Map<string, { name: string; count: number }>();
  for (const { name, count } of exercises) {
    const known = byKey.get(keyOf(name));
    if (known) known.count += count;
    else byKey.set(keyOf(name), { name, count });
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count);
}

function Detail({ group, entry, label }: { group: MuscleGroup; entry: ReturnType<typeof computeMuscleStats>["stats"][MuscleGroup]; label: string }) {
  const t = useT();
  const gt = useGT();
  const days = daysSince(entry.lastTrainedAt);
  const last =
    days === null
      ? t("muscleMap.lastNever")
      : days === 0
        ? t("muscleMap.lastToday")
        : days === 1
          ? t("muscleMap.lastYesterday")
          : t("muscleMap.lastDaysAgo", { count: days });
  return (
    <div className="muscle-map-detail" id="muscle-map-detail" data-group={group}>
      <p className="muscle-detail-title">{label}</p>
      <p className="muscle-detail-meta">{`${t("muscleMap.setsThisWeek", { count: countedSets(entry.count) })} · ${last}`}</p>
      <ul className="muscle-detail-list">
        {entry.exercises.length ? (
          merged(entry.exercises).slice(0, DETAIL_EXERCISE_LIMIT).map((ex) => (
            <li key={keyOf(ex.name)}>
              <span>{shownName(ex.name)}</span>
              <span className="mono">{ex.count}</span>
            </li>
          ))
        ) : (
          <li className="muscle-detail-none">{t("muscleMap.detailNone")}</li>
        )}
      </ul>
      <button type="button" className="gym-quiet-btn" id="muscle-detail-exercises" onClick={() => chooseExercises(GROUPS_IN[group])}>
        {gt("gym.exercisesFor", { group: label.toLowerCase() })}
      </button>
    </div>
  );
}
