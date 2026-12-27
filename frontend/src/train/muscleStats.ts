// What this week covered, per muscle group.
// Pure counting.
// src/progress/ (the bento's least-trained line) and celebrations.ts (the
// "every group covered" moment) import computeMuscleHeatmap from here, so all
// three agree on what "trained this week" means.
//
// Sets, not tonnage, are the volume proxy: it is the only measure that still
// counts bodyweight work (weight_kg = 0) as real training. Cardio and
// full-body sets are not a muscle-group signal, so they are not counted.
export type MuscleGroup = "Chest" | "Back" | "Legs" | "Shoulders" | "Arms" | "Core";
export const MUSCLE_HEATMAP_CATEGORIES: MuscleGroup[] = ["Chest", "Back", "Legs", "Shoulders", "Arms", "Core"];
export const MUSCLE_WINDOW_DAYS = 7;
const DAY_MS = 86400000;

export interface CountedSet {
  category?: string | null;
  logged_at: string;
  exercise_name?: string | null;
  id?: string;
}

export interface GroupStats {
  count: number;
  /** Newest set in the WHOLE cached history, not just the window: "last
   *  trained 11 days ago" is the useful answer next to a zero. */
  lastTrainedAt: number | null;
  exercises: { name: string; count: number }[];
}

/** The exercise list is finer than the drawing. */
const PART_OF: Record<string, MuscleGroup> = { biceps: "Arms", triceps: "Arms", glutes: "Legs", calves: "Legs", abs: "Core" };

function categoryOf(set: CountedSet): MuscleGroup | null {
  const raw = (set?.category || "").trim().toLowerCase();
  return PART_OF[raw] ?? MUSCLE_HEATMAP_CATEGORIES.find((c) => c.toLowerCase() === raw) ?? null;
}

export function computeMuscleHeatmap(sets: CountedSet[] | null | undefined, now = Date.now()) {
  const cutoff = now - MUSCLE_WINDOW_DAYS * DAY_MS;
  const counts = Object.fromEntries(MUSCLE_HEATMAP_CATEGORIES.map((c) => [c, 0])) as Record<MuscleGroup, number>;
  for (const s of sets || []) {
    if (new Date(s.logged_at).getTime() < cutoff) continue;
    const cat = categoryOf(s);
    if (cat) counts[cat]++;
  }
  const max = Math.max(0, ...Object.values(counts));
  return { counts, max };
}

export function computeMuscleStats(sets: CountedSet[] | null | undefined, now = Date.now()) {
  const cutoff = now - MUSCLE_WINDOW_DAYS * DAY_MS;
  const work = Object.fromEntries(
    MUSCLE_HEATMAP_CATEGORIES.map((c) => [c, { count: 0, lastTrainedAt: null as number | null, exercises: new Map<string, number>() }]),
  ) as Record<MuscleGroup, { count: number; lastTrainedAt: number | null; exercises: Map<string, number> }>;
  for (const s of sets || []) {
    const cat = categoryOf(s);
    if (!cat) continue;
    const at = new Date(s.logged_at).getTime();
    const entry = work[cat];
    if (Number.isFinite(at) && (entry.lastTrainedAt === null || at > entry.lastTrainedAt)) entry.lastTrainedAt = at;
    if (!Number.isFinite(at) || at < cutoff) continue;
    entry.count += 1;
    const name = s.exercise_name || "";
    entry.exercises.set(name, (entry.exercises.get(name) || 0) + 1);
  }
  const stats = {} as Record<MuscleGroup, GroupStats>;
  for (const cat of MUSCLE_HEATMAP_CATEGORIES) {
    const entry = work[cat];
    stats[cat] = {
      count: entry.count,
      lastTrainedAt: entry.lastTrainedAt,
      exercises: [...entry.exercises.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    };
  }
  const max = Math.max(0, ...MUSCLE_HEATMAP_CATEGORIES.map((c) => stats[c].count));
  return { stats, max };
}

/** Whole local calendar days between `at` and now: a set logged four hours ago
 *  is "today", one logged last night is "yesterday". */
export function daysSince(at: number | null, now = Date.now()): number | null {
  if (at === null) return null;
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfThen = new Date(at);
  startOfThen.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((startOfToday.getTime() - startOfThen.getTime()) / DAY_MS));
}
