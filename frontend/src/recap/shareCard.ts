// What the picture of the week says (UPGRADE_PLAN.md 6.16). It is made to be
// sent to other people: only what went well, and never the calories, the
// weight or a name. Drawn by shareImage.ts.
import type { Recap } from "./recapStore";

export interface ShareCard {
  /** The ring: `value` of `of`, or a whole one for a streak. */
  value: number;
  of: number | null;
  label: "recap.hero.streakLabel" | "recap.hero.onTargetLabel";
  days: { date: string; state: "hit" | "logged" | "none" }[];
  facts: { label: "recap.metrics.onTarget" | "recap.metrics.protein" | "recap.metrics.water" | "recap.metrics.streak"; value: string }[];
}

/** Null when there is nothing in the week to show to others. */
export function shareCard({ metrics: m }: Recap): ShareCard | null {
  const { kind, value, of } = m.headline;
  if (kind === "quiet" || value < 1) return null;
  const facts: ShareCard["facts"] = [];
  const good = (hit: number, days: number) => hit > 0 && hit * 2 >= days;
  if (kind === "streak" && good(m.days_adherent, m.days_logged)) facts.push({ label: "recap.metrics.onTarget", value: `${m.days_adherent}/${m.days_logged}` });
  if (m.target_protein > 0 && good(m.protein_hit_days, m.days_logged)) facts.push({ label: "recap.metrics.protein", value: `${m.protein_hit_days}/${m.days_logged}` });
  if (m.target_water_ml > 0 && good(m.water_hit_days, m.window_days)) facts.push({ label: "recap.metrics.water", value: `${m.water_hit_days}/${m.window_days}` });
  if (kind !== "streak" && m.streak > 1) facts.push({ label: "recap.metrics.streak", value: String(m.streak) });
  return {
    value,
    of: kind === "onTarget" ? (of ?? null) : null,
    label: kind === "streak" ? "recap.hero.streakLabel" : "recap.hero.onTargetLabel",
    days: m.spark.map((d) => ({ date: d.date, state: d.logged ? (d.adherent ? "hit" : "logged") : "none" })),
    facts: facts.slice(0, 3),
  };
}
