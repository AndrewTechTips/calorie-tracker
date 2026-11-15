// Typed calls for the dashboard's boot data — the first screen Phase 2 moves
// onto the typed client. Each returns the backend's own response type, so
// what the UI reads is checked against the Pydantic models.
import type { ApiClient } from "./client";
import type { components } from "./schema";

export type Targets = components["schemas"]["TargetsResponse"];
export type DayState = components["schemas"]["DayStateResponse"];
export type PetState = components["schemas"]["PetStateResponse"];
export type SavedMeal = components["schemas"]["SavedMealResponse"];

export function bootEndpoints(api: ApiClient) {
  return {
    getTargets: () => api.unwrap(api.raw.GET("/targets")),
    listLogs: (days?: number) => api.unwrap(api.raw.GET("/logs", { params: { query: days ? { days } : {} } })),
    getTodayWater: () => api.unwrap(api.raw.GET("/water/today")),
    listSavedMeals: () => api.unwrap(api.raw.GET("/meals")),
    getDayState: () => api.unwrap(api.raw.GET("/day")),
    getPetState: () => api.unwrap(api.raw.GET("/pet/state")),
  };
}
