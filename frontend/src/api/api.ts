// Every request to the backend. Requests and answers are typed from the
// backend's own schema (schema.d.ts, generated), so a field renamed there fails
// the typecheck here rather than on someone's screen.
import { API_BASE_URL } from "../config";
import { getLanguage } from "../i18n/runtime";
import { rememberedSession } from "../auth/remembered";
import { auth } from "../auth/supabaseClient";
import { t } from "../i18n";
import { errorText } from "./errorText";
import type { components } from "./schema";

type S = components["schemas"];

/** What a failed request throws. */
export interface RequestError extends Error {
  /** None: the server never answered, or there is no session to ask with. */
  status?: number;
  /** A 429 for the day's AI allowance, not for going too fast. */
  quotaExceeded?: boolean;
  /** Why an AI route answered 503. Only "capacity" means stop for now. */
  aiError?: string | null;
  /** That failed attempt counted all the same: never say it did not. */
  aiCharged?: boolean;
  /** The server no longer takes this session, and it was signed out here. */
  sessionExpired?: boolean;
}

/** The request never got an answer, as opposed to a refusal. A write that
 *  failed this way is queued and sent again; a refused one is undone. */
export const isConnectivityError = (err: unknown): boolean => (err as RequestError | null | undefined)?.status === undefined;

const DEFAULT_TIMEOUT_MS = 15_000;
// Above the backend's own worst case, or the app gives up on a scan that is
// still being worked on, and paid for. Read by the backend's
// tests/test_pipeline_deadlines.py.
const SCAN_TIMEOUT_MS = 65_000;

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  json?: unknown;
  formData?: FormData;
  timeoutMs?: number;
  /** Cancels a request that is no longer wanted (a newer search). */
  signal?: AbortSignal;
}

async function accessToken(): Promise<string | undefined> {
  const { data } = await auth.getSession();
  return data?.session?.access_token;
}

/** A session that ran out is renewed first. With no connection the library
 *  tries for half a minute: nobody should wait that long to see their day. */
const RENEWAL_WAIT_MS = 8000;
async function tokenToSend(): Promise<string> {
  let timer: number | ReturnType<typeof setTimeout> = 0;
  const waited = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, navigator.onLine ? RENEWAL_WAIT_MS : 0);
  });
  const token = await Promise.race([accessToken(), waited]).finally(() => clearTimeout(timer));
  if (token) return token;
  // Signed in, and not renewed: that is the connection's doing.
  throw new Error(t(rememberedSession() ? "api.unreachable" : "api.notSignedIn"));
}

let underWay = 0;
/** Something is still being sent or read: not the moment to reload the page. */
export const requestsUnderWay = (): boolean => underWay > 0;

async function request<T = null>(path: string, options: RequestOptions = {}): Promise<T> {
  underWay++;
  try {
    return await send<T>(path, options);
  } finally {
    underWay--;
  }
}

async function send<T>(path: string, { method = "GET", json, formData, timeoutMs = DEFAULT_TIMEOUT_MS, signal }: RequestOptions): Promise<T> {
  const token = await tokenToSend();
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  let body: BodyInit | undefined;
  if (formData) {
    body = formData; // the browser sets the boundary
  } else if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  }

  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });

  let res: Response;
  let answer: unknown;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, { method, headers, body, signal: controller.signal });
    // Under the same deadline: the connection can die after the headers.
    const text = res.status === 204 ? "" : await res.text();
    try {
      answer = text ? JSON.parse(text) : null;
    } catch (err) {
      if (res.ok) throw err; // half an answer is no answer
      answer = null; // a proxy's error page
    }
  } catch (err) {
    if (signal?.aborted) throw err; // cancelled by the caller: not a failure
    throw new Error(t(controller.signal.aborted ? "api.timeout" : "api.unreachable"));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
  if (res.ok) return answer as T;
  throw await failure(res, answer, token);
}

async function failure(res: Response, answer: unknown, token: string): Promise<RequestError> {
  const refusal = answer as { code?: string; detail?: unknown } | null;
  if (res.status === 401) {
    // The server decides whether a session is good, not the copy kept here.
    // Unless the answer is to an account that has left since: the one signed
    // in now has done nothing wrong.
    const error: RequestError = new Error(t("api.sessionExpired"));
    if ((await accessToken().catch(() => undefined)) === token) {
      error.sessionExpired = true;
      await auth.signOut({ scope: "local" });
    }
    return error;
  }
  const error: RequestError = new Error();
  error.status = res.status;
  if (res.status === 429) {
    // The AI allowance says so in `detail`; the rate limiter has none.
    error.quotaExceeded = typeof refusal?.detail === "string";
    error.message = error.quotaExceeded ? errorText(429, refusal) : t("api.rateLimited");
    return error;
  }
  error.message = errorText(res.status, refusal);
  error.aiError = res.headers.get("X-AI-Error");
  error.aiCharged = res.headers.get("X-AI-Charged") === "1";
  return error;
}

/**
 * Whether the backend answers, asked once at start: the first requests wait
 * for it. A deploy restarts it in seconds, so this tries for twelve; longer
 * would hold someone on a spinner when it is really down.
 */
export function warmBackend(): Promise<boolean> {
  if (!navigator.onLine) return Promise.resolve(false);
  const deadline = Date.now() + 12_000;
  const attempt = async (): Promise<boolean> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
    try {
      const res = await fetch(`${API_BASE_URL}/`, { signal: controller.signal });
      if (res.ok) return true;
    } catch {
      // restarting, or not there
    } finally {
      clearTimeout(timer);
    }
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return attempt();
  };
  return attempt();
}

type Params = Record<string, string>;
const query = (params: Params): string => `?${new URLSearchParams(params)}`;

export const api = {
  // Targets
  getTargets: () => request<S["TargetsResponse"]>("/targets"),
  /** Everything the first screen needs, in one request. */
  getBootstrap: () => request<S["BootstrapResponse"]>("/bootstrap"),
  /** The whole of them: a partial one is refused (422). */
  updateTargets: (payload: S["TargetsUpdate"]) => request<S["TargetsResponse"]>("/targets", { method: "PUT", json: payload }),
  completeOnboarding: () => request<S["OnboardingCompleteResponse"]>("/targets/onboarding-complete", { method: "POST" }),

  // Account
  resetProgress: () => request("/account/reset", { method: "POST", json: { confirm: true } }),
  deleteAccount: () => request("/account", { method: "DELETE", json: { confirm: true } }),

  // The day
  getDayState: () => request<S["DayStateResponse"]>("/day"),
  endDay: () => request<S["DayStateResponse"]>("/day/end", { method: "POST" }),
  reopenDay: () => request<S["DayStateResponse"]>("/day/reopen", { method: "POST" }),
  updateTimezone: (timezone: string) => request<S["DayStateResponse"]>("/day/timezone", { method: "PUT", json: { timezone } }),

  // Scans. The language is the one the answer comes back in.
  scanFood: (file: Blob, contextText: string | null | undefined, attachedItems: readonly unknown[] | null | undefined) => {
    const form = new FormData();
    form.append("image", file);
    form.append("context_text", contextText || "");
    form.append("attached_items", JSON.stringify(attachedItems || []));
    form.append("language", getLanguage());
    return request<S["ScanResult"]>("/scan", { method: "POST", formData: form, timeoutMs: SCAN_TIMEOUT_MS });
  },
  scanBarcode: (code: string) => request<S["ScanResult"]>(`/scan/barcode/${encodeURIComponent(code)}`),
  scanDescription: (description: string, attachedItems?: readonly unknown[] | null) =>
    request<S["ScanResult"]>("/scan/describe", {
      method: "POST",
      json: { description, attached_items: attachedItems || [], language: getLanguage() },
      timeoutMs: SCAN_TIMEOUT_MS,
    }),

  // The user's own foods
  listCustomFoods: () => request<S["CustomFoodResponse"][]>("/foods/custom"),
  updateCustomFood: (id: string, payload: S["CustomFoodUpdate"]) =>
    request<S["CustomFoodResponse"]>(`/foods/custom/${encodeURIComponent(id)}`, { method: "PATCH", json: payload }),
  deleteCustomFood: (id: string) => request(`/foods/custom/${encodeURIComponent(id)}`, { method: "DELETE" }),
  getPopularFoods: () => request<{ names?: string[] }>("/foods/popular"),

  // Food logs. The list leaves out each one's ingredients; getLog has them.
  listLogs: (days?: number) => request<S["DailyLogListItem"][]>(days ? `/logs?days=${days}` : "/logs"),
  getLog: (id: string) => request<S["DailyLogResponse"]>(`/logs/${id}`),
  createLog: (payload: unknown) => request<S["DailyLogResponse"]>("/logs", { method: "POST", json: payload }),
  /** A new name is priced by the AI, which can take longer. */
  correctLog: (id: string, payload: unknown) => request<S["DailyLogResponse"]>(`/logs/${id}`, { method: "PATCH", json: payload, timeoutMs: 25_000 }),
  deleteLog: (id: string) => request(`/logs/${id}`, { method: "DELETE" }),

  // Saved meals
  listSavedMeals: () => request<S["SavedMealResponse"][]>("/meals"),
  saveMeal: (payload: unknown) => request<S["SavedMealResponse"]>("/meals", { method: "POST", json: payload }),
  updateSavedMeal: (id: string, payload: unknown) => request<S["SavedMealResponse"]>(`/meals/${id}`, { method: "PUT", json: payload }),
  /** `discoverRecipeId` marks it as a Discover recipe cooked. */
  logSavedMeal: (id: string, discoverRecipeId?: string | null) =>
    request<S["DailyLogResponse"]>(`/meals/${id}/log`, { method: "POST", json: discoverRecipeId ? { discover_recipe_id: discoverRecipeId } : undefined }),
  deleteSavedMeal: (id: string) => request(`/meals/${id}`, { method: "DELETE" }),

  // Water
  getTodayWater: () => request<S["WaterSummaryResponse"]>("/water/today"),
  listWaterHistory: (days?: number) => request<S["WaterLogResponse"][]>(days ? `/water/history?days=${days}` : "/water/history"),
  addWater: (amountMl: number) => request<S["WaterLogResponse"]>("/water", { method: "POST", json: { amount_ml: amountMl } }),
  deleteWaterEntry: (id: string) => request(`/water/${id}`, { method: "DELETE" }),

  // Weight and measurements, kept for good
  listWeight: (days?: number) => request<S["WeightLogResponse"][]>(days ? `/weight?days=${days}` : "/weight"),
  addWeight: (weightKg: number) => request<S["WeightLogResponse"]>("/weight", { method: "POST", json: { weight_kg: weightKg } }),
  deleteWeight: (id: string) => request(`/weight/${id}`, { method: "DELETE" }),
  listMeasurements: () => request<S["MeasurementResponse"][]>("/measurements"),
  addMeasurement: (payload: unknown) => request<S["MeasurementResponse"]>("/measurements", { method: "POST", json: payload }),
  updateMeasurement: (id: string, payload: unknown) => request<S["MeasurementResponse"]>(`/measurements/${id}`, { method: "PATCH", json: payload }),
  deleteMeasurement: (id: string) => request(`/measurements/${id}`, { method: "DELETE" }),

  // Workouts. Every change to a set or to cardio answers with the whole
  // session, recomputed.
  listWorkoutSessions: (params: Params = {}) => request<S["WorkoutSessionResponse"][]>(`/workouts/sessions${query(params)}`),
  getWorkoutSession: (id: string) => request<S["WorkoutSessionResponse"]>(`/workouts/sessions/${id}`),
  createWorkoutSession: (payload: unknown = {}) => request<S["WorkoutSessionResponse"]>("/workouts/sessions", { method: "POST", json: payload }),
  updateWorkoutSession: (id: string, payload: unknown) =>
    request<S["WorkoutSessionResponse"]>(`/workouts/sessions/${id}`, { method: "PATCH", json: payload }),
  finishWorkoutSession: (id: string) => request<S["WorkoutSessionResponse"]>(`/workouts/sessions/${id}`, { method: "PATCH", json: { finish: true } }),
  deleteWorkoutSession: (id: string) => request(`/workouts/sessions/${id}`, { method: "DELETE" }),
  addWorkoutSet: (sessionId: string, payload: unknown) =>
    request<S["WorkoutSessionResponse"]>(`/workouts/sessions/${sessionId}/sets`, { method: "POST", json: payload }),
  updateWorkoutSet: (setId: string, payload: unknown) => request<S["WorkoutSessionResponse"]>(`/workouts/sets/${setId}`, { method: "PATCH", json: payload }),
  deleteWorkoutSet: (setId: string) => request<S["WorkoutSessionResponse"]>(`/workouts/sets/${setId}`, { method: "DELETE" }),
  addCardio: (sessionId: string, payload: unknown) =>
    request<S["WorkoutSessionResponse"]>(`/workouts/sessions/${sessionId}/cardio`, { method: "POST", json: payload }),
  updateCardio: (cardioId: string, payload: unknown) => request<S["WorkoutSessionResponse"]>(`/workouts/cardio/${cardioId}`, { method: "PATCH", json: payload }),
  deleteCardio: (cardioId: string) => request<S["WorkoutSessionResponse"]>(`/workouts/cardio/${cardioId}`, { method: "DELETE" }),

  // Routines and the week's plan
  listRoutines: () => request<S["RoutineResponse"][]>("/routines"),
  createRoutine: (payload: unknown) => request<S["RoutineResponse"]>("/routines", { method: "POST", json: payload }),
  updateRoutine: (id: string, payload: unknown) => request<S["RoutineResponse"]>(`/routines/${id}`, { method: "PATCH", json: payload }),
  deleteRoutine: (id: string) => request(`/routines/${id}`, { method: "DELETE" }),
  getWeeklyPlan: () => request<S["WeeklyPlanDayResponse"][]>("/routines/weekly-plan"),
  assignWeeklyPlanDay: (weekday: number, routineId: string) =>
    request<S["WeeklyPlanDayResponse"]>(`/routines/weekly-plan/${weekday}`, { method: "PUT", json: { routine_id: routineId } }),
  clearWeeklyPlanDay: (weekday: number) => request(`/routines/weekly-plan/${weekday}`, { method: "DELETE" }),

  // Progress
  getTrends: () => request<S["TrendsResponse"]>("/trends"),
  getAnalyticsInsights: () => request<S["AnalyticsInsightsResponse"]>("/analytics/insights"),
  applyAdaptiveGoal: () => request<S["TargetsResponse"]>("/analytics/apply-adaptive-goal", { method: "POST" }),

  // The coach. The free AI behind these can be slow.
  getWeeklyRecap: () => request<S["WeeklyRecapResponse"]>(`/coach/weekly-recap?language=${getLanguage()}`, { timeoutMs: 20_000 }),
  sendCoachChat: (message: string, history: readonly unknown[]) =>
    request<S["CoachChatResponse"]>("/coach/chat", { method: "POST", json: { message, history, language: getLanguage() }, timeoutMs: 20_000 }),
  suggestMeals: (filters?: readonly string[]) =>
    request<S["MealSuggestionsResponse"]>("/coach/suggest-meals", { method: "POST", json: { filters: filters || [], language: getLanguage() }, timeoutMs: 30_000 }),
  // These two are plain sums.
  getDamageControlPlan: () => request<S["DamageControlResponse"]>("/coach/damage-control", { timeoutMs: 8000 }),
  trimTomorrow: () => request<S["TrimTomorrowResponse"]>("/coach/damage-control/trim-tomorrow", { method: "POST", timeoutMs: 8000 }),
  getAIUsage: () => request<S["AIUsageSummary"]>("/ai-usage"),

  // Discover. The two searches go on to someone else's server.
  getRecipes: (params: Params = {}, { signal }: { signal?: AbortSignal } = {}) =>
    request<S["RecipeResult"][]>(`/discover/recipes${query(params)}`, { signal }),
  getDiscoverActivity: () => request<S["DiscoverActivityResponse"]>("/discover/activity"),
  getDiscoverChallenge: () => request<S["DiscoverChallengeResponse"]>(`/discover/challenge?language=${getLanguage()}`),
  getWorkoutPlans: (params: Params = {}, { signal }: { signal?: AbortSignal } = {}) =>
    request<S["WorkoutPlanResult"][]>(`/discover/workout-plans${query(params)}`, { signal }),
  searchExercises: (params: Params = {}, { signal }: { signal?: AbortSignal } = {}) =>
    request<S["ExerciseResult"][]>(`/discover/exercises/search${query(params)}`, { timeoutMs: 20_000, signal }),
  searchProducts: (params: Params = {}, { signal }: { signal?: AbortSignal } = {}) =>
    request<S["ScanResult"][]>(`/discover/products/search${query(params)}`, { timeoutMs: 20_000, signal }),

  // Notifications. `deviceId` is this install's own id: the browser changes
  // the endpoint as it likes, and the new one must replace the old.
  subscribePush: (subscription: PushSubscriptionJSON, deviceId: string) =>
    request("/notifications/subscribe", {
      method: "POST",
      json: { endpoint: subscription.endpoint, keys: subscription.keys, user_agent: navigator.userAgent, device_id: deviceId },
    }),
  unsubscribePush: (endpoint: string) => request("/notifications/subscribe", { method: "DELETE", json: { endpoint } }),
  getNotificationPreferences: () => request<S["NotificationPreferencesResponse"]>("/notifications/preferences"),
  updateNotificationPreferences: (payload: S["NotificationPreferences"]) =>
    request<S["NotificationPreferences"]>("/notifications/preferences", { method: "PUT", json: payload }),
  sendTestNotification: () => request(`/notifications/test?language=${getLanguage()}`, { method: "POST" }),

  // Ollie's hearts
  getPetState: () => request<S["PetStateResponse"]>("/pet/state"),
  updateWardrobe: (payload: S["WardrobeUpdate"]) => request<S["PetStateResponse"]>("/pet/wardrobe", { method: "PUT", json: payload }),

  // What broke in the app (src/app/errorReports.ts)
  reportFault: (fault: S["ClientError"]) => request("/client-errors", { method: "POST", json: fault }),
  sendFeedback: (feedback: S["FeedbackCreate"]) => request("/feedback", { method: "POST", json: feedback }),
};
