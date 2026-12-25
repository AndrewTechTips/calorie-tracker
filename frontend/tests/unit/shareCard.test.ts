// What the picture of the week says to other people.
import { describe, expect, test } from "vitest";
import type { Recap } from "../../src/recap/recapStore";
import { shareCard } from "../../src/recap/shareCard";

const day = (n: number, logged: boolean, adherent: boolean) => ({ date: `2026-11-2${n}`, calories: logged ? 2468 : 0, logged, adherent });
const week = (over: Partial<Recap["metrics"]> = {}) =>
  ({
    week_start: "2026-11-23",
    week_end: "2026-11-29",
    caption: null,
    insights: [],
    metrics: {
      headline: { kind: "onTarget", value: 4, of: 6 },
      spark: [day(3, true, true), day(4, true, false), day(5, false, false)],
      target_calories: 2100,
      target_protein: 150,
      target_water_ml: 2500,
      days_logged: 6,
      days_adherent: 4,
      adherence_pct: 67,
      avg_calories: 2468,
      avg_protein: 132,
      avg_water_ml: 2100,
      protein_hit_days: 3,
      water_hit_days: 5,
      window_days: 7,
      streak: 3,
      weigh_ins: 2,
      weight_change_kg: -1.5,
      baseline_days: 0,
      ...over,
    },
  }) as unknown as Recap;

describe("the picture of the week", () => {
  test("the days on target, day by day, and what else went well", () => {
    expect(shareCard(week())).toEqual({
      value: 4,
      of: 6,
      label: "recap.hero.onTargetLabel",
      days: [
        { date: "2026-11-23", state: "hit" },
        { date: "2026-11-24", state: "logged" },
        { date: "2026-11-25", state: "none" },
      ],
      facts: [
        { label: "recap.metrics.protein", value: "3/6" },
        { label: "recap.metrics.water", value: "5/7" },
        { label: "recap.metrics.streak", value: "3" },
      ],
    });
  });

  test("nothing about what did not go well, nor anything private", () => {
    const said = JSON.stringify(shareCard(week({ protein_hit_days: 2, water_hit_days: 1, streak: 0 })));
    expect(JSON.parse(said).facts).toEqual([]);
    for (const secret of ["2468", "2100", "1.5", "weight", "calories"]) expect(said).not.toContain(secret);
  });

  test("a streak is a whole ring, with the days on target beside it", () => {
    const card = shareCard(week({ headline: { kind: "streak", value: 12, of: null }, streak: 12 } as never));
    expect(card).toMatchObject({ value: 12, of: null, label: "recap.hero.streakLabel" });
    expect(card?.facts.map((f) => f.label)).toEqual(["recap.metrics.onTarget", "recap.metrics.protein", "recap.metrics.water"]);
  });

  test("a week with nothing to show has no picture", () => {
    expect(shareCard(week({ headline: { kind: "quiet", value: 2, of: 7 } } as never))).toBeNull();
    expect(shareCard(week({ headline: { kind: "onTarget", value: 0, of: 6 } } as never))).toBeNull();
  });
});
