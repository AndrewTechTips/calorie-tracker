// PUT /targets applies defaults to every field a request leaves out, so a
// partial update (a name, a photo, a cover, the macro lock) has to resend
// everything else as it is saved. One copy, shared by src/main.ts, the onboarding and Settings.
import type { components } from "../api/schema";

type Targets = components["schemas"]["TargetsResponse"];

export function targetsPayload(targets: Targets) {
  return {
    daily_calories: targets.daily_calories,
    daily_protein: targets.daily_protein,
    daily_carbs: targets.daily_carbs,
    daily_fats: targets.daily_fats,
    daily_fiber: targets.daily_fiber,
    daily_water_ml: targets.daily_water_ml,
    goal_type: targets.goal_type,
    // Optional profile columns: null when never set (or not migrated).
    age: targets.age ?? null,
    height_cm: targets.height_cm ?? null,
    biological_sex: targets.biological_sex ?? null,
    activity_level: targets.activity_level || "moderate",
    locked_macro: targets.locked_macro ?? null,
  };
}
