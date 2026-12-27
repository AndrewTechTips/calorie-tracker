// What went better than before, for the end of a workout. Only ever what is
// better or new: a weaker day is not mentioned, and there is no score.
import { exerciseNamed } from "./exercises/find";
import { advise } from "./advice";
import { daysBetween, type Done, exercisesOf, isHelp, pastOf, type Sessions } from "./history";
import type { Say } from "./i18n";
import type { LoggedSet, LoggerSession } from "./sessionModel";

export interface Better {
  name: string;
  say: Say;
}
type Judged = Pick<LoggerSession, "id" | "session_date" | "started_at" | "ended_at" | "sets">;

const top = (sets: readonly LoggedSet[]) => Math.max(0, ...sets.map((s) => s.weight_kg || 0));
const sum = (sets: readonly LoggedSet[]) => sets.reduce((n, s) => n + s.reps, 0);
const longest = (sets: readonly LoggedSet[]) => Math.max(0, ...sets.map((s) => s.reps));
const tidy = (n: number) => Math.round(n * 100) / 100;

/** `day` is the date it is compared with, for "than Thursday"; null when it is
 *  too long ago to go by the name of the day. */
function judge(done: Done, session: Judged, sessions: Sessions): (Better & { rank: number }) | null {
  const exercise = exerciseNamed(done.name);
  const past = pastOf(sessions, done.name, session);
  const last = past[0];
  const said = (rank: number, key: Say["key"], vars: Record<string, number> = {}) => {
    const near = last && daysBetween(last.date, session.session_date) < 7 && last.date !== session.session_date;
    return { name: done.name, rank, say: { key, vars, ...(near ? { day: last.date } : {}) } };
  };
  if (!last) return said(1, "gym.wasFirst");

  if (exercise?.unit === "time") {
    const more = longest(done.sets) - longest(last.sets);
    return more > 0 ? said(3, "gym.wasLonger", { secs: more }) : null;
  }
  const now = top(done.sets);
  const before = top(last.sets);
  if (isHelp(exercise)) return now < before ? said(4, "gym.wasLessHelp", { kg: tidy(before - now) }) : null;

  if (now > Math.max(...past.map((p) => top(p.sets))) && past.some((p) => top(p.sets) > 0)) return said(5, "gym.wasHeaviest", { kg: now });
  if (now > before && before > 0) return said(4, "gym.wasHeavier", { kg: tidy(now - before) });
  // Repetitions compare only at the weight of last time or above.
  const more = sum(done.sets.filter((s) => (s.weight_kg || 0) >= before)) - sum(last.sets.filter((s) => (s.weight_kg || 0) >= before));
  return more > 0 ? said(3, "gym.wasMore", { reps: more }) : null;
}

export const MOST_SHOWN = 3;

export function whatWentBetter(session: Judged, sessions: Sessions): Better[] {
  const all = exercisesOf(session)
    .map((done) => judge(done, session, sessions))
    .filter((b) => b !== null);
  // A first workout is a first at everything; one line says it.
  if (all.length > 1 && all.every((b) => b.say.key === "gym.wasFirst")) return [];
  return all
    .sort((a, b) => b.rank - a.rank)
    .slice(0, MOST_SHOWN)
    .map(({ name, say }) => ({ name, say }));
}

/** Is there anything from before to compare with? */
export const isFirstEver = (session: Judged, sessions: Sessions): boolean => !sessions.some((s) => s.id !== session.id && (s.sets?.length ?? 0) > 0);

/** For next time: the two that are ready for more, then those nearest to it. */
export function forNextTime(session: Judged): Better[] {
  const found = exercisesOf(session).flatMap((done) => {
    const { next } = advise(exerciseNamed(done.name), { sessionId: session.id, date: session.session_date, sets: done.sets }, session.session_date);
    return next ? [{ name: done.name, say: next }] : [];
  });
  const ready = (b: Better) => ["gym.nextWeight", "gym.lessHelp", "gym.noHelp"].includes(b.say.key);
  return [...found.filter(ready), ...found.filter((b) => !ready(b))].slice(0, 2);
}
