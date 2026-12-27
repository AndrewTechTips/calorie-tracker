// The most somebody could lift once, estimated from a set (Epley: weight times
// 1 + reps/30). A single rep is a measurement, so it is returned as it is.
// Past this many repetitions the formulas disagree with each other and with
// reality, and no figure is better than a wrong one.
export const ONE_RM_REP_CAP = 12;

export function estimateOneRepMax(weightKg: number | string | null | undefined, reps: number | string | null | undefined): number | null {
  const weight = Number(weightKg);
  const repCount = Math.round(Number(reps));
  if (!Number.isFinite(weight) || !Number.isFinite(repCount)) return null;
  if (weight <= 0 || repCount < 1 || repCount > ONE_RM_REP_CAP) return null;
  const estimate = repCount === 1 ? weight : weight * (1 + repCount / 30);
  return Math.round(estimate * 10) / 10;
}
