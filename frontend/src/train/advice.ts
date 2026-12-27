// What to try today, from what was done last time. Plain rules a coach would
// use, no AI: first a repetition more, then a little more weight.
//
// Never about what went wrong: after a long time away it only says a lighter
// weight to begin with.
import type { Exercise } from "./exercises/catalogue";
import { daysBetween, isHelp, type Past } from "./history";
import type { Say } from "./i18n";
import type { LoggedSet } from "./sessionModel";

export interface Target {
  /** null: nobody knows yet, the person fills it in. */
  w: number | null;
  r: number;
}
export interface Advice {
  rows: Target[];
  say: Say;
  /** The same, as the end of a workout says it for next time. */
  next: Say | null;
}

const FEW = 3;
/** Enough repetitions to go on to a heavier weight, and how many to do there. */
const READY = 12;
const RESTART = 8;
const HARD = 9;
const EASY = 5.5;
const LONG_AWAY_DAYS = 28;

/** The next weight there is in a gym: dumbbells go by 1 kg while they are
 *  small and by 2 after, plates and stacks by 2.5. */
export function step(exercise: Exercise | null, weight: number): number {
  if (exercise?.equipment === "dumbbell") return weight < 10 ? 1 : weight % 1 ? 2.5 : 2;
  return exercise?.equipment === "kettlebell" ? 4 : 2.5;
}

const feltLike = (sets: readonly LoggedSet[]) => sets.reduce<number | null>((last, s) => s.rpe ?? last, null);
const even = (n: readonly number[]) => n.every((x) => x === n[0]);
const list = (n: readonly number[]) => n.join(", ");

function fill(rows: Target[], count: number | null | undefined): Target[] {
  const last = rows[rows.length - 1] as Target;
  const wanted = count ?? 0;
  return wanted > rows.length ? [...rows, ...Array.from({ length: wanted - rows.length }, () => ({ ...last }))] : rows;
}

export function firstTime(exercise: Exercise | null, sets?: number | null, reps?: number | null): Advice {
  const unit = exercise?.unit ?? "kg";
  const row: Target = { w: null, r: reps || (unit === "time" ? 30 : 10) };
  const say: Say = isHelp(exercise) ? { key: "gym.firstHelp" } : { key: unit === "kg" ? "gym.firstKg" : unit === "time" ? "gym.firstTime" : "gym.firstReps" };
  return { rows: fill([row], sets || FEW), say, next: null };
}

export function advise(exercise: Exercise | null, past: Past | null, today: string, sets?: number | null, reps?: number | null): Advice {
  if (!past?.sets.length) return firstTime(exercise, sets, reps);
  const rows: Target[] = past.sets.map((s) => ({ w: s.weight_kg || null, r: s.reps }));
  const done = (advice: Omit<Advice, "rows"> & { rows?: Target[] }): Advice => ({ say: advice.say, next: advice.next, rows: fill(advice.rows ?? rows, sets) });
  const counts = past.sets.map((s) => s.reps);

  if (exercise?.unit === "time") {
    const best = Math.max(...counts);
    if (best >= 120) return done({ say: { key: "gym.timeLong" }, next: null });
    return done({ say: { key: "gym.timeMore", vars: { secs: best, more: best + 5 } }, next: { key: "gym.nextTime", vars: { secs: best + 5 } } });
  }

  const top = Math.max(...past.sets.map((s) => s.weight_kg || 0));
  // The heaviest sets are the ones that count; the lighter ones led up to them.
  const heavy = past.sets.filter((s) => (s.weight_kg || 0) === top).map((s) => s.reps);
  const least = Math.min(...heavy);
  const most = Math.max(...heavy);
  const felt = feltLike(past.sets);

  if (top === 0) {
    if (least >= 20) return done({ say: { key: "gym.slower", vars: { n: least } }, next: { key: "gym.nextSlower" } });
    if (!even(heavy)) return done({ say: { key: "gym.evenOut", vars: { list: list(heavy), n: most } }, next: { key: "gym.nextEven", vars: { n: most } } });
    return done({ say: { key: "gym.oneMore", vars: { n: most, more: most + 1 } }, next: { key: "gym.nextOneMore", vars: { reps: most + 1 } } });
  }

  if (isHelp(exercise)) {
    const less = Math.max(0, top - 2.5);
    if (least >= READY || (felt !== null && felt <= EASY && least >= RESTART)) {
      const vars = { kg: less };
      const said: Say = less ? { key: "gym.lessHelp", vars } : { key: "gym.noHelp" };
      return done({ rows: rows.map((r) => (r.w === top ? { w: less || null, r: RESTART } : r)), say: said, next: said });
    }
    return done({ say: { key: "gym.sameHelp", vars: { kg: top } }, next: { key: "gym.sameHelp", vars: { kg: top } } });
  }

  if (daysBetween(past.date, today) > LONG_AWAY_DAYS) {
    const by = step(exercise, top);
    const lighter = Math.max(by, Math.floor((top * 0.9) / by) * by);
    return done({ rows: rows.map((r) => ({ w: r.w && Math.min(r.w, lighter), r: r.r })), say: { key: "gym.easyStart", vars: { kg: lighter } }, next: null });
  }

  const up = top + step(exercise, top);
  const raise = (say: Say): Advice => done({ rows: rows.map((r) => (r.w === top ? { w: up, r: RESTART } : r)), say, next: { key: "gym.nextWeight", vars: { kg: up } } });
  if (felt !== null && felt >= HARD) return done({ say: { key: "gym.stay", vars: { kg: top } }, next: { key: "gym.nextStay", vars: { kg: top } } });
  if (least >= READY) return raise({ key: "gym.moreWeight", vars: { n: least, kg: up } });
  if (felt !== null && felt <= EASY && least >= 10) return raise({ key: "gym.feltEasy", vars: { kg: up } });
  const nextRep: Say = { key: "gym.nextRep", vars: { kg: top } };
  if (heavy.length < past.sets.length) return done({ say: { key: "gym.topSet", vars: { kg: top, n: most, more: most + 1 } }, next: nextRep });
  if (!even(heavy)) return done({ say: { key: "gym.evenOut", vars: { list: list(heavy), n: most } }, next: { key: "gym.nextEvenAt", vars: { kg: top, n: most } } });
  return done({ say: { key: "gym.oneMore", vars: { n: most, more: most + 1 } }, next: nextRep });
}
