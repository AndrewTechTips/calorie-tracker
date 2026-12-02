// The profile card's "Day streak" is the same number the dashboard and the
// AI coach show (app.js's computeSimpleStreak, over app.js's logs). app.js
// registers it here at boot, so Settings' lazy chunk reads it without
// importing app.js (see tipsReset.ts for why that import is off limits).
let source: (() => number) | null = null;

export function registerStreakSource(fn: () => number): void {
  source = fn;
}

export function currentStreak(): number {
  return source?.() ?? 0;
}
