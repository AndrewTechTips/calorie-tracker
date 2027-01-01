// The mocked world every smoke test runs in.
//
// AUTH: a fake Supabase session is written to localStorage before the page
// loads, under the key the sign-in library reads (sb-<project ref>-auth-token), with
// an expiry far in the future so the client never tries to refresh it. Any
// request to Supabase itself is answered locally; nothing reaches the real
// project.
//
// API: every backend route the app calls is answered from typed fixtures
// (types generated from the backend's OpenAPI schema, so a fixture that no
// longer matches a Pydantic model fails `npm run typecheck`). A request to a
// route with no handler fails the test — an unmocked call is either a new
// feature that needs a fixture or a bug, and both deserve a red build.
import { test as base, expect, type Page, type Route } from "@playwright/test";
import type { components } from "../src/api/schema";
import { API_BASE_URL, SUPABASE_URL } from "../src/config";

type Schemas = components["schemas"];

const TODAY = new Date().toISOString().slice(0, 10);
const NOW = new Date().toISOString();
export const USER_ID = "00000000-0000-4000-8000-000000000001";

export const fixtures = {
  targets: {
    id: USER_ID,
    daily_calories: 2200,
    daily_protein: 150,
    daily_carbs: 240,
    daily_fats: 70,
    daily_fiber: 30,
    daily_water_ml: 2500,
    display_name: "Test User",
    goal_type: "maintain",
    activity_level: "moderate",
    timezone: "Europe/Bucharest",
    // An account that has been through the first-run onboarding, so every
    // test lands on the dashboard. A test of the onboarding itself sets
    // api.targets.onboarding_completed_at = null before opening the app.
    onboarding_completed_at: NOW,
    days_logged: 3,
  } as Schemas["TargetsResponse"],
  water: { total_ml: 0, target_ml: 2500, entries: [] } as Schemas["WaterSummaryResponse"],
  day: { date: TODAY, ended: false } as Schemas["DayStateResponse"],
  // All his clothes already his: none of them is news in a test about something else.
  pet: {
    hearts: 4,
    mood: "happy",
    max_hearts: 4,
    owned: ["flower", "chef", "headphones", "crown", "santa", "beanie", "sunglasses", "glasses", "bowtie", "scarf", "medal", "cape", "belt", "duck", "dumbbell", "carrot", "teddy", "balloon"],
    worn: {},
  } as Schemas["PetStateResponse"],
  trends: { days: [], streak: 0 } as Schemas["TrendsResponse"],
  insights: {
    forecast: { data_sufficient: false, method: "insufficient", anomaly_window_days: 14 },
  } as Schemas["AnalyticsInsightsResponse"],
  activity: { total_recipes: 0, cooked_count: 0, rotation: [] } as Schemas["DiscoverActivityResponse"],
  challenge: {
    iso_week: "2026-W46",
    challenge_key: "test",
    title: "Cook something new",
    description: "Cook one recipe from Discover this week.",
    progress: 0,
    target: 1,
    completed: false,
    heart_awarded: false,
    earned_badge_keys: [],
    earned_badge_count: 0,
  } as Schemas["DiscoverChallengeResponse"],
  notificationPrefs: {} as Schemas["NotificationPreferencesResponse"],
};

type Handler = (route: Route, body: unknown) => unknown;
/** A handler result meaning "204, no body", as the account routes answer. */
const NO_CONTENT = Symbol("no content");
/** Answered as a 404 with a detail message. */
const NOT_FOUND = Symbol("not found");

export interface MockApi {
  /** While true, every API request fails at the network level, as if the
   *  server were unreachable (offline, outage). */
  down: boolean;
  /** Today's glasses, newest first (POST and DELETE /water write here). */
  waterEntries: Schemas["WaterLogResponse"][];
  /** GET /water/today answers as if nothing had been drunk yet. */
  staleWater: boolean;
  /** Every API request, as "METHOD /path". */
  calls: string[];
  /** Every API request with its query string, as "METHOD /path?query". */
  requests: string[];
  /** Requests that had no handler. Asserted empty after each test. */
  unhandled: string[];
  logs: Schemas["DailyLogResponse"][];
  /** While true, GET /bootstrap answers 404, as a backend deployed before
   *  that route existed would. */
  bootstrapMissing: boolean;
  /** This test's copy of the profile; PUT /targets writes into it. */
  targets: Schemas["TargetsResponse"];
  /** Bodies of every PUT /targets and POST /weight, in order. */
  writes: { key: string; body: unknown }[];
  /** While true, PUT /targets fails with a 500. */
  targetsWriteFails: boolean;
  /** Routes ("METHOD /path") that answer 500 with a detail message. */
  failing: Set<string>;
  /** Routes that answer a specific error: status, detail, code and headers
   *  (a 503 with X-AI-Error, a quota 429). Checked before `failing`. */
  failWith: Map<string, { status: number; detail?: unknown; code?: string; values?: Record<string, number>; headers?: Record<string, string> }>;
  /** Routes whose answer waits for this (a request still in flight). */
  holding: Map<string, Promise<void>>;
  /** What POST /scan answers (the photo scan). */
  scanResult: Schemas["ScanResult"];
  /** Product per barcode for GET /scan/barcode/:code; an unknown code is a 404. */
  barcodes: Record<string, Schemas["ScanResult"]>;
  /** This test's stored notification preferences (GET answers with them,
   *  PUT writes into them). */
  notificationPrefs: Schemas["NotificationPreferencesResponse"];
  /** What GET /ai-usage answers (Settings → AI Limits). */
  aiUsage: Schemas["AIUsageSummary"];
  /** What GET /workouts/sessions answers (the Train tab). */
  sessions: Schemas["WorkoutSessionResponse"][];
  /** What GET /weight answers, newest first (POST /weight adds to the front,
   *  DELETE /weight/:id removes). */
  weights: Schemas["WeightLogResponse"][];
  /** What GET /water/history answers (the PDF export). */
  waterHistory: Schemas["WaterLogResponse"][];
  /** What GET /measurements answers, newest first; the measurement routes
   *  write into it. */
  measurements: Schemas["MeasurementResponse"][];
  /** What GET /trends answers (the Progress tab's week, oldest day first). */
  trends: Schemas["TrendsResponse"];
  /** The stored routines (GET /routines; the routine routes write into it). */
  routines: Schemas["RoutineResponse"][];
  /** The stored weekly plan (bootstrap and GET /routines/weekly-plan). */
  plan: Schemas["WeeklyPlanDayResponse"][];
  /** What GET /discover/exercises/search answers. */
  exercises: Schemas["ExerciseResult"][];
  /** The workout-plan catalog (GET /discover/workout-plans filters it by
   *  ?tag=, and "localizes" it: in Romanian each name gains " (ro)"). */
  plans: Schemas["WorkoutPlanResult"][];
  /** What GET /discover/products/search answers. */
  products: Schemas["ScanResult"][];
  /** The recipe catalog (GET /discover/recipes filters it by ?search= on the
   *  name, and in Romanian each name gains " (ro)"). */
  recipes: Schemas["RecipeResult"][];
  /** What GET /discover/activity answers. */
  activity: Schemas["DiscoverActivityResponse"];
  /** What GET /discover/challenge answers (title and description get a
   *  " (ro)" suffix when asked in Romanian). */
  challenge: Schemas["DiscoverChallengeResponse"];
  /** What GET /analytics/insights answers (the forecast and adaptive goals). */
  insights: Schemas["AnalyticsInsightsResponse"];
  /** What GET /coach/weekly-recap answers (fail it with `failing`). */
  recap: Schemas["WeeklyRecapResponse"] | null;
  /** What POST /scan/describe answers instead of the default omelette. */
  describeResult: Schemas["ScanResult"] | null;
  /** Whether PATCH /logs/:id says the correction was saved as a custom food. */
  customFoodSaved: boolean;
  /** Today's day state (GET /bootstrap, GET /day): `ended` is End Day's lock. */
  day: Schemas["DayStateResponse"];
  /** Ollie's hearts and mood (GET /bootstrap and GET /pet/state). */
  pet: Schemas["PetStateResponse"];
  /** The saved meals (GET /bootstrap, GET /meals); the meal routes write into it. */
  savedMeals: Schemas["SavedMealResponse"][];
  /** The custom foods (GET /foods/custom); PATCH/DELETE write into it. */
  customFoods: Schemas["CustomFoodResponse"][];
  /** What GET /coach/damage-control answers (fail it with `failing`). */
  damageControl: Schemas["DamageControlResponse"];
  /** What POST /coach/suggest-meals answers. */
  mealSuggestions: Schemas["MealSuggestionsResponse"];
  /** Questions left after each POST /coach/chat; it answers "Reply N". */
  chatRemaining: number;
}

function routeKey(method: string, url: URL) {
  return `${method} ${url.pathname}`;
}

async function installMocks(page: Page, lang: "en" | "ro"): Promise<MockApi> {
  const api: MockApi = {
    down: false,
    calls: [],
    requests: [],
    unhandled: [],
    logs: [],
    bootstrapMissing: false,
    targets: { ...fixtures.targets },
    writes: [],
    targetsWriteFails: false,
    failing: new Set(),
    waterEntries: [],
    staleWater: false,
    failWith: new Map(),
    holding: new Map(),
    scanResult: {
      food_name: "Chicken and rice",
      weight_g: 350,
      calories: 520,
      protein: 42,
      carbs: 58,
      fats: 11,
      fiber: 3,
      sugar: 1,
      sodium: 380,
      confidence_note: null,
      ingredients: [
        { food_name: "Chicken breast", weight_g: 150, calories: 248, protein: 38, carbs: 0, fats: 6, fiber: 0, sugar: 0, sodium: 110, macro_source: "usda" },
        { food_name: "White rice", weight_g: 200, calories: 272, protein: 4, carbs: 58, fats: 5, fiber: 3, sugar: 1, sodium: 270, macro_source: "ai_estimate" },
      ],
    } as Schemas["ScanResult"],
    barcodes: {},
    notificationPrefs: { ...fixtures.notificationPrefs },
    aiUsage: { features: [] },
    sessions: [],
    weights: [],
    waterHistory: [],
    measurements: [],
    trends: { ...fixtures.trends, days: [...fixtures.trends.days] },
    routines: [],
    plan: [],
    exercises: [],
    plans: [],
    products: [],
    recipes: [],
    activity: { ...fixtures.activity },
    challenge: { ...fixtures.challenge },
    insights: structuredClone(fixtures.insights),
    recap: null,
    describeResult: null,
    day: { ...fixtures.day },
    customFoodSaved: false,
    pet: { ...fixtures.pet },
    savedMeals: [],
    customFoods: [],
    mealSuggestions: { suggestions: [] },
    chatRemaining: 9,
    damageControl: {
      calories_over: 400,
      target_calories: 2200,
      remaining_protein: 20,
      remaining_carbs: 0,
      remaining_fats: 0,
      trailing_avg: 2257,
      trailing_avg_excl_today: 2200,
      trimmed_tomorrow_target: 2000,
      walk_minutes: 25,
      deflation: { per_day_kcal: 57, spread_days: 7, fat_equiv_g: 6 },
      sparkline: Array.from({ length: 14 }, (_, i) => ({
        date: `2026-11-${String(i + 1).padStart(2, "0")}`,
        calories: i === 13 ? 2600 : i === 5 ? 0 : 2100,
        target: 2200,
        is_today: i === 13,
        logged: i !== 5,
      })),
    },
  };
  let waterId = 0;
  const waterToday = () => ({ ...fixtures.water, total_ml: api.waterEntries.reduce((sum, w) => sum + w.amount_ml, 0), entries: [...api.waterEntries] });

  const handlers: Record<string, Handler> = {
    "GET /": () => ({ status: "ok" }),
    "GET /bootstrap": () =>
      ({
        targets: api.targets,
        logs: api.logs,
        water: waterToday(),
        saved_meals: api.savedMeals,
        day: api.day,
        pet: api.pet,
        weekly_plan: api.plan,
        failed: [],
      }) satisfies Schemas["BootstrapResponse"],
    "GET /targets": () => api.targets,
    "PUT /targets": (_route, body) => {
      api.writes.push({ key: "PUT /targets", body });
      api.targets = { ...api.targets, ...(body as Partial<Schemas["TargetsResponse"]>) };
      return api.targets;
    },
    "POST /account/reset": (_route, body) => {
      api.writes.push({ key: "POST /account/reset", body });
      return NO_CONTENT;
    },
    "POST /feedback": (_route, body) => {
      api.writes.push({ key: "POST /feedback", body });
      return NO_CONTENT;
    },
    "DELETE /account": (_route, body) => {
      api.writes.push({ key: "DELETE /account", body });
      return NO_CONTENT;
    },
    "POST /targets/onboarding-complete": () => {
      api.targets.onboarding_completed_at ??= NOW;
      return { stored: true, onboarding_completed_at: api.targets.onboarding_completed_at } satisfies Schemas["OnboardingCompleteResponse"];
    },
    "POST /weight": (_route, body) => {
      api.writes.push({ key: "POST /weight", body });
      const row = {
        id: `w-new-${api.writes.filter((w) => w.key === "POST /weight").length}`,
        weight_kg: (body as { weight_kg: number }).weight_kg,
        logged_at: NOW,
      } satisfies Schemas["WeightLogResponse"];
      api.weights = [row, ...api.weights];
      return row;
    },
    "POST /measurements": (_route, body) => {
      api.writes.push({ key: "POST /measurements", body });
      const payload = body as { name: string; value: number; unit: string; logged_at: string };
      const row = { id: `m-new-${api.measurements.length + 1}`, ...payload, created_at: NOW } satisfies Schemas["MeasurementResponse"];
      api.measurements = [row, ...api.measurements].sort((a, b) => b.logged_at.localeCompare(a.logged_at));
      return row;
    },
    "GET /logs": () => api.logs,
    "GET /water/today": () => (api.staleWater ? fixtures.water : waterToday()),
    "GET /meals": () => api.savedMeals,
    "GET /day": () => api.day,
    "GET /pet/state": () => api.pet,
    "PUT /pet/wardrobe": (_route, body) => {
      api.writes.push({ key: "PUT /pet/wardrobe", body });
      api.pet = { ...api.pet, ...(body as Schemas["WardrobeUpdate"]) };
      return api.pet;
    },
    "GET /routines/weekly-plan": () => api.plan,
    "GET /notifications/preferences": () => api.notificationPrefs,
    "GET /foods/popular": () => ({ names: [] }),
    "GET /discover/recipes": (route) => {
      const query = new URL(route.request().url()).searchParams;
      const search = query.get("search")?.toLowerCase();
      const ro = query.get("language") === "ro";
      return api.recipes.filter((r) => !search || r.name.toLowerCase().includes(search)).map((r) => (ro ? { ...r, name: `${r.name} (ro)` } : r));
    },
    "GET /discover/activity": () => api.activity,
    "POST /meals": (_route, body) => {
      api.writes.push({ key: "POST /meals", body });
      const meal = {
        id: `meal-${api.writes.filter((w) => w.key === "POST /meals").length}`,
        type: "meal",
        servings: 1,
        created_at: NOW,
        ...(body as object),
      } as Schemas["SavedMealResponse"];
      api.savedMeals = [...api.savedMeals, meal];
      return meal;
    },
    "GET /discover/challenge": (route) => {
      const ro = new URL(route.request().url()).searchParams.get("language") === "ro";
      return ro ? { ...api.challenge, title: `${api.challenge.title} (ro)`, description: `${api.challenge.description} (ro)` } : api.challenge;
    },
    "GET /discover/exercises/search": () => api.exercises,
    "GET /discover/workout-plans": (route) => {
      const query = new URL(route.request().url()).searchParams;
      const tag = query.get("tag");
      const ro = query.get("language") === "ro";
      return api.plans.filter((p) => !tag || p.tags.includes(tag)).map((p) => (ro ? { ...p, name: `${p.name} (ro)` } : p));
    },
    "GET /discover/products/search": () => api.products,
    "GET /trends": () => api.trends,
    "GET /weight": () => api.weights,
    "GET /water/history": () => api.waterHistory,
    "GET /measurements": () => api.measurements,
    "GET /analytics/insights": () => api.insights,
    // Writes the suggestion into the profile, as the backend does.
    "POST /analytics/apply-adaptive-goal": () => {
      api.writes.push({ key: "POST /analytics/apply-adaptive-goal", body: null });
      const goal = api.insights.adaptive_goal;
      if (goal) {
        api.targets = {
          ...api.targets,
          daily_calories: goal.suggested_daily_calories,
          daily_protein: goal.suggested_protein,
          daily_carbs: goal.suggested_carbs,
          daily_fats: goal.suggested_fats,
        };
      }
      return api.targets;
    },
    "GET /coach/weekly-recap": () => api.recap,
    "GET /coach/damage-control": () => api.damageControl,
    "POST /coach/chat": (_route, body) => {
      api.writes.push({ key: "POST /coach/chat", body });
      const n = api.writes.filter((w) => w.key === "POST /coach/chat").length;
      return { reply: `Reply ${n}`, messages_remaining_today: api.chatRemaining } satisfies Schemas["CoachChatResponse"];
    },
    "POST /coach/suggest-meals": (_route, body) => {
      api.writes.push({ key: "POST /coach/suggest-meals", body });
      return api.mealSuggestions;
    },
    "POST /coach/damage-control/trim-tomorrow": () => {
      api.writes.push({ key: "POST /coach/damage-control/trim-tomorrow", body: null });
      return { temp_calorie_override: api.damageControl.trimmed_tomorrow_target, temp_override_date: TODAY };
    },
    "GET /workouts/sessions": () => api.sessions,
    "POST /workouts/sessions": (_route, body) => {
      api.writes.push({ key: "POST /workouts/sessions", body });
      const session = {
        id: `s-new-${api.sessions.length + 1}`,
        session_date: (body as { session_date?: string }).session_date ?? TODAY,
        started_at: NOW,
        created_at: NOW,
        ended_at: null,
        name: (body as { name?: string }).name ?? null,
        calories_burned: null,
        cardio: [],
        sets: [],
      } satisfies Schemas["WorkoutSessionResponse"];
      api.sessions.push(session);
      return session;
    },
    "GET /routines": () => api.routines,
    "POST /routines": (_route, body) => {
      api.writes.push({ key: "POST /routines", body });
      const payload = body as { name: string; exercises?: Schemas["RoutineExercise"][] };
      const routine = {
        id: `r-new-${api.routines.length + 1}`,
        name: payload.name,
        exercises: payload.exercises ?? [],
        created_at: NOW,
        updated_at: NOW,
      } satisfies Schemas["RoutineResponse"];
      api.routines.push(routine);
      return routine;
    },
    "GET /ai-usage": () => api.aiUsage,
    "GET /foods/custom": () => api.customFoods,
    "PUT /day/timezone": () => api.day,
    "POST /day/end": () => {
      api.day = { ...api.day, ended: true };
      return api.day;
    },
    "POST /day/reopen": () => {
      api.day = { ...api.day, ended: false };
      return api.day;
    },
    "POST /logs": (_route, body) => {
      const payload = body as Partial<Schemas["DailyLogResponse"]>;
      const row = {
        id: `log-${api.logs.length + 1}`,
        food_name: payload.food_name ?? "Food",
        weight_g: payload.weight_g ?? 100,
        calories: payload.calories ?? 0,
        protein: payload.protein ?? 0,
        carbs: payload.carbs ?? 0,
        fats: payload.fats ?? 0,
        fiber: payload.fiber ?? 0,
        source: payload.source ?? "manual",
        custom_food_saved: api.customFoodSaved,
        saved_meal_id: payload.saved_meal_id ?? null,
        log_date: payload.log_date ?? TODAY,
        logged_at: NOW,
      } as Schemas["DailyLogResponse"];
      api.logs.push(row);
      return row;
    },
    // Notifications: the onboarding's reminder step and Settings.
    "PUT /notifications/preferences": (_route, body) => {
      api.writes.push({ key: "PUT /notifications/preferences", body });
      api.notificationPrefs = { ...api.notificationPrefs, ...(body as object) };
      return api.notificationPrefs;
    },
    "POST /notifications/subscribe": (_route, body) => {
      api.writes.push({ key: "POST /notifications/subscribe", body });
      return { ok: true };
    },
    "DELETE /notifications/subscribe": (_route, body) => {
      api.writes.push({ key: "DELETE /notifications/subscribe", body });
      return NO_CONTENT;
    },
    "POST /notifications/test": () => {
      api.writes.push({ key: "POST /notifications/test", body: null });
      return { sent: 1 };
    },
    "POST /scan": () => {
      api.writes.push({ key: "POST /scan", body: null });
      return api.scanResult;
    },
    // Describe-a-meal: one fixed answer, whatever was described.
    "POST /scan/describe": () =>
      api.describeResult ?? ({
        food_name: "Omelette with toast",
        weight_g: 180,
        calories: 320,
        protein: 19,
        carbs: 18,
        fats: 19,
        fiber: 2,
        sugar: 3,
        sodium: 400,
        ingredients: [
          { food_name: "Omelette (2 eggs)", weight_g: 120, calories: 200, protein: 14, carbs: 1, fats: 15, fiber: 0, sugar: 1, sodium: 180 },
          { food_name: "Toast", weight_g: 60, calories: 120, protein: 5, carbs: 17, fats: 4, fiber: 2, sugar: 2, sodium: 220 },
        ],
      } satisfies Schemas["ScanResult"]),
    "POST /water": (_route, body) => {
      const amount = (body as { amount_ml: number }).amount_ml;
      const row = { id: `w-${++waterId}`, amount_ml: amount, log_date: TODAY, logged_at: NOW } as Schemas["WaterLogResponse"];
      api.waterEntries = [row, ...api.waterEntries];
      return row;
    },
  };

  // Routes with an id in the path, matched when no exact handler exists.
  // Each answers with the whole recomputed session, as the backend does.
  const sessionOf = (id: string) => api.sessions.find((x) => x.id === id);
  const sessionWithCardio = (cardioId: string) => api.sessions.find((x) => x.cardio.some((c) => c.id === cardioId));
  const resum = (session: Schemas["WorkoutSessionResponse"]) => {
    session.calories_burned = (session.sets.length ? 200 : 0) + session.cardio.reduce((sum, c) => sum + (c.calories_burned ?? 0), 0);
    return session;
  };
  const cardioRow = (sessionId: string, seg: { machine: string; params?: Record<string, unknown>; duration_minutes: number }, id: string) =>
    ({
      id,
      session_id: sessionId,
      machine: seg.machine,
      params: (seg.params ?? {}) as Schemas["CardioResponse"]["params"],
      duration_minutes: seg.duration_minutes,
      // A fixed, recognisable figure: 10 kcal a minute.
      calories_burned: seg.duration_minutes * 10,
      is_estimate: seg.machine === "elliptical",
      basis: "net",
      logged_at: NOW,
      created_at: NOW,
    }) satisfies Schemas["CardioResponse"];
  const planDay = (weekday: number, routine: Schemas["RoutineResponse"]) =>
    ({ weekday, routine_id: routine.id, routine_name: routine.name, exercises: routine.exercises }) satisfies Schemas["WeeklyPlanDayResponse"];
  const patterns: [RegExp, (match: RegExpMatchArray, body: unknown) => unknown][] = [
    [
      /^DELETE \/meals\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /meals/:id", body: { meal: id } });
        api.savedMeals = api.savedMeals.filter((m) => m.id !== id);
        return NO_CONTENT;
      },
    ],
    [
      /^PATCH \/foods\/custom\/([^/]+)$/,
      ([, id], body) => {
        api.writes.push({ key: "PATCH /foods/custom/:id", body });
        api.customFoods = api.customFoods.map((f) => (f.id === id ? { ...f, ...(body as object) } : f));
        return api.customFoods.find((f) => f.id === id) ?? NOT_FOUND;
      },
    ],
    [
      /^DELETE \/foods\/custom\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /foods/custom/:id", body: { food: id } });
        api.customFoods = api.customFoods.filter((f) => f.id !== id);
        return NO_CONTENT;
      },
    ],
    [
      /^GET \/scan\/barcode\/([^/]+)$/,
      ([, code = ""]) => api.barcodes[code] ?? NOT_FOUND,
    ],
    [
      // A correction. A food-name change alone stands for the backend's AI
      // re-estimate: the mock answers it at a fixed 2 kcal per gram.
      /^PATCH \/logs\/([^/]+)$/,
      ([, id], body) => {
        api.writes.push({ key: "PATCH /logs/:id", body: { log: id, ...(body as object) } });
        const patch = body as Partial<Schemas["DailyLogResponse"]>;
        const row = api.logs.find((l) => l.id === id);
        if (!row) return null;
        const renamed = patch.calories === undefined && patch.food_name !== undefined;
        const next = {
          ...row,
          ...patch,
          ...(renamed ? { calories: Math.round((patch.weight_g ?? row.weight_g) * 2) } : {}),
          custom_food_saved: api.customFoodSaved,
        } as Schemas["DailyLogResponse"];
        api.logs = api.logs.map((l) => (l.id === id ? next : l));
        return next;
      },
    ],
    [
      /^PUT \/meals\/([^/]+)$/,
      ([, id], body) => {
        api.writes.push({ key: "PUT /meals/:id", body: { meal: id, ...(body as object) } });
        const meal = { ...(api.savedMeals.find((m) => m.id === id) ?? {}), ...(body as object), id } as Schemas["SavedMealResponse"];
        api.savedMeals = api.savedMeals.map((m) => (m.id === id ? meal : m));
        return meal;
      },
    ],
    [
      /^DELETE \/water\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /water/:id", body: { entry: id } });
        api.waterEntries = api.waterEntries.filter((w) => w.id !== id);
        return NO_CONTENT;
      },
    ],
    [/^GET \/logs\/([^/]+)$/, ([, id]) => ({ ...api.logs.find((l) => l.id === id), ingredients: null })],
    [
      /^DELETE \/logs\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /logs/:id", body: { log: id } });
        api.logs = api.logs.filter((l) => l.id !== id);
        return NO_CONTENT;
      },
    ],
    [
      /^POST \/meals\/([^/]+)\/log$/,
      ([, id = ""], body) => {
        api.writes.push({ key: "POST /meals/:id/log", body: { meal: id, ...((body as object) ?? {}) } });
        const meal = api.savedMeals.find((m) => m.id === id);
        const row = {
          id: `log-${api.logs.length + 1}`,
          food_name: meal?.name ?? "Meal",
          weight_g: meal?.weight_g ?? 0,
          calories: meal?.calories ?? 0,
          protein: meal?.protein ?? 0,
          carbs: meal?.carbs ?? 0,
          fats: meal?.fats ?? 0,
          fiber: meal?.fiber ?? 0,
          source: "saved_meal",
          saved_meal_id: id,
          log_date: TODAY,
          logged_at: NOW,
        } as Schemas["DailyLogResponse"];
        api.logs.push(row);
        return row;
      },
    ],
    [
      /^PUT \/routines\/weekly-plan\/(\d)$/,
      ([, day], body) => {
        api.writes.push({ key: "PUT /routines/weekly-plan/:weekday", body: { weekday: Number(day), ...(body as object) } });
        const routine = api.routines.find((r) => r.id === (body as { routine_id: string }).routine_id);
        if (!routine) return null;
        const row = planDay(Number(day), routine);
        api.plan = [...api.plan.filter((d) => d.weekday !== row.weekday), row];
        return row;
      },
    ],
    [
      /^DELETE \/weight\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /weight/:id", body: { weight: id } });
        api.weights = api.weights.filter((w) => w.id !== id);
        return NO_CONTENT;
      },
    ],
    [
      /^PATCH \/measurements\/([^/]+)$/,
      ([, id], body) => {
        api.writes.push({ key: "PATCH /measurements/:id", body: { measurement: id, ...(body as object) } });
        api.measurements = api.measurements.map((m) => (m.id === id ? { ...m, ...(body as object) } : m));
        return api.measurements.find((m) => m.id === id) ?? null;
      },
    ],
    [
      /^DELETE \/measurements\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /measurements/:id", body: { measurement: id } });
        api.measurements = api.measurements.filter((m) => m.id !== id);
        return NO_CONTENT;
      },
    ],
    [
      /^DELETE \/routines\/weekly-plan\/(\d)$/,
      ([, day]) => {
        api.writes.push({ key: "DELETE /routines/weekly-plan/:weekday", body: { weekday: Number(day) } });
        api.plan = api.plan.filter((d) => d.weekday !== Number(day));
        return NO_CONTENT;
      },
    ],
    [
      /^PATCH \/routines\/([^/]+)$/,
      ([, id], body) => {
        api.writes.push({ key: "PATCH /routines/:id", body: { routine: id, ...(body as object) } });
        const routine = api.routines.find((r) => r.id === id);
        if (!routine) return null;
        Object.assign(routine, body as object, { updated_at: NOW });
        api.plan = api.plan.map((d) => (d.routine_id === id ? planDay(d.weekday, routine) : d));
        return routine;
      },
    ],
    [
      /^DELETE \/routines\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /routines/:id", body: { routine: id } });
        api.routines = api.routines.filter((r) => r.id !== id);
        api.plan = api.plan.filter((d) => d.routine_id !== id);
        return NO_CONTENT;
      },
    ],
    [
      /^POST \/workouts\/sessions\/([^/]+)\/sets$/,
      ([, id], body) => {
        api.writes.push({ key: "POST /workouts/sessions/:id/sets", body: { session: id, ...(body as object) } });
        const session = sessionOf(id as string);
        if (!session) return null;
        const payload = body as Schemas["WorkoutSetCreate"];
        const name = payload.exercise_name.trim().toLowerCase();
        session.sets.push({
          id: `${session.id}-set-${session.sets.length + 1}`,
          session_id: session.id,
          set_number: 1 + session.sets.filter((x) => x.exercise_name.trim().toLowerCase() === name).length,
          exercise_name: payload.exercise_name,
          category: payload.category ?? null,
          reps: payload.reps,
          weight_kg: payload.weight_kg,
          rpe: payload.rpe ?? null,
          logged_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        });
        return resum(session);
      },
    ],
    [
      /^PATCH \/workouts\/sets\/([^/]+)$/,
      ([, id], body) => {
        api.writes.push({ key: "PATCH /workouts/sets/:id", body: { set: id, ...(body as object) } });
        const session = api.sessions.find((x) => x.sets.some((set) => set.id === id));
        if (!session) return null;
        session.sets = session.sets.map((set) => (set.id === id ? { ...set, ...(body as object) } : set));
        return resum(session);
      },
    ],
    [
      /^DELETE \/workouts\/sets\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /workouts/sets/:id", body: { set: id } });
        const session = api.sessions.find((x) => x.sets.some((set) => set.id === id));
        if (!session) return null;
        session.sets = session.sets.filter((set) => set.id !== id);
        return resum(session);
      },
    ],
    [
      /^PATCH \/workouts\/sessions\/([^/]+)$/,
      ([, id], body) => {
        api.writes.push({ key: "PATCH /workouts/sessions/:id", body: { session: id, ...(body as object) } });
        const session = sessionOf(id as string);
        if (!session) return null;
        if ((body as { finish?: boolean }).finish) session.ended_at = new Date().toISOString();
        return resum(session);
      },
    ],
    [
      /^DELETE \/workouts\/sessions\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /workouts/sessions/:id", body: { session: id } });
        api.sessions = api.sessions.filter((x) => x.id !== id);
        return NO_CONTENT;
      },
    ],
    [
      /^POST \/workouts\/sessions\/([^/]+)\/cardio$/,
      ([, id], body) => {
        api.writes.push({ key: "POST /workouts/sessions/:id/cardio", body: { session: id, ...(body as object) } });
        const session = sessionOf(id as string);
        if (!session) return null;
        const segs = (body as { segments: { machine: string; duration_minutes: number }[] }).segments;
        segs.forEach((seg, i) => session.cardio.push(cardioRow(session.id, seg, `c-${session.cardio.length + i + 1}`)));
        return resum(session);
      },
    ],
    [
      /^PATCH \/workouts\/cardio\/([^/]+)$/,
      ([, id], body) => {
        api.writes.push({ key: "PATCH /workouts/cardio/:id", body: { cardio: id, ...(body as object) } });
        const session = sessionWithCardio(id as string);
        if (!session) return null;
        session.cardio = session.cardio.map((c) => (c.id === id ? cardioRow(session.id, body as { machine: string; duration_minutes: number }, c.id) : c));
        return resum(session);
      },
    ],
    [
      /^DELETE \/workouts\/cardio\/([^/]+)$/,
      ([, id]) => {
        api.writes.push({ key: "DELETE /workouts/cardio/:id", body: { cardio: id } });
        const session = sessionWithCardio(id as string);
        if (!session) return null;
        session.cardio = session.cardio.filter((c) => c.id !== id);
        return resum(session);
      },
    ],
  ];

  const apiOrigin = new URL(API_BASE_URL).origin;
  await page.route((url) => url.origin === apiOrigin, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
        },
      });
    }
    const key = routeKey(request.method(), url);
    api.calls.push(key);
    api.requests.push(`${key}${url.search}`);
    await api.holding.get(key);
    if (api.down) return route.abort("connectionrefused");
    if (key === "PUT /targets" && api.targetsWriteFails) {
      return route.fulfill({ status: 500, body: '{"detail":"boom"}', headers: { "Access-Control-Allow-Origin": "*" } });
    }
    const failure = api.failWith.get(key);
    if (failure) {
      return route.fulfill({
        status: failure.status,
        contentType: "application/json",
        body: JSON.stringify({ detail: failure.detail ?? "Failed", code: failure.code, values: failure.values }),
        headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "X-AI-Error, X-AI-Charged", ...failure.headers },
      });
    }
    if (api.failing.has(key)) {
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        body: '{"detail":"Something broke on our side"}',
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    }
    if (key === "GET /bootstrap" && api.bootstrapMissing) {
      return route.fulfill({ status: 404, body: '{"detail":"Not Found"}', headers: { "Access-Control-Allow-Origin": "*" } });
    }
    const pattern = handlers[key] ? undefined : patterns.find(([re]) => re.test(key));
    const handler: Handler | undefined =
      handlers[key] ?? (pattern ? (_route, body) => pattern[1](key.match(pattern[0]) as RegExpMatchArray, body) : undefined);
    if (!handler) {
      api.unhandled.push(key);
      return route.fulfill({ status: 501, body: "{}", headers: { "Access-Control-Allow-Origin": "*" } });
    }
    let body: unknown = null;
    try {
      body = request.postDataJSON();
    } catch {
      body = null;
    }
    const result = handler(route, body);
    if (result === NO_CONTENT) return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*" } });
    if (result === NOT_FOUND) {
      return route.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"Not found"}', headers: { "Access-Control-Allow-Origin": "*" } });
    }
    return route.fulfill({
      status: request.method() === "POST" ? 201 : 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify(result),
    });
  });

  // Supabase itself: answer locally so the fake session is never checked
  // against the real project.
  const fakeUser = {
    id: USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email: "test@example.com",
    app_metadata: { provider: "email" },
    user_metadata: {},
    created_at: NOW,
  };
  await page.route((url) => url.origin === new URL(SUPABASE_URL).origin, (route) => {
    if (api.down) return route.abort("connectionrefused");
    const renewal = new URL(route.request().url()).pathname.endsWith("/token");
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version" },
      body: JSON.stringify(renewal ? { ...session, expires_at: undefined } : fakeUser),
    });
  });

  const projectRef = new URL(SUPABASE_URL).hostname.split(".")[0];
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  // An hour, as the real one: with a day, what happens to an older one went
  // unseen (e2e/auth.spec.ts, "staying logged in").
  const HOUR = 3600;
  const expiresAt = Math.floor(Date.now() / 1000) + HOUR;
  const claims = Buffer.from(
    JSON.stringify({ sub: USER_ID, aud: "authenticated", role: "authenticated", exp: expiresAt }),
  ).toString("base64url");
  const session = {
    access_token: `${header}.${claims}.signature`,
    refresh_token: "fake-refresh-token",
    token_type: "bearer",
    expires_in: HOUR,
    expires_at: expiresAt,
    user: fakeUser,
  };
  await page.addInitScript(
    ({ key, value, lang, userId }) => {
      // A history step back to about:blank runs this too, in a document with
      // no storage at all; there is no app there to sign in.
      try {
        localStorage.setItem(key, value);
        localStorage.setItem("ironlog_lang", lang);
        localStorage.setItem("ironlog_auth_intro_seen", "1");
        localStorage.setItem(`ironlog_synced_timezone:${userId}`, Intl.DateTimeFormat().resolvedOptions().timeZone);
      } catch {
        /* about:blank */
      }
    },
    { key: `sb-${projectRef}-auth-token`, value: JSON.stringify(session), lang, userId: USER_ID },
  );

  return api;
}

/** A stored routine of `exercises`, each [name, category, sets, reps]. */
export function routine(id: string, name: string, exercises: [string, string, number | null, number | null][]): Schemas["RoutineResponse"] {
  return {
    id,
    name,
    exercises: exercises.map(([exercise_name, category, target_sets, target_reps]) => ({ exercise_name, category, target_sets, target_reps })),
    created_at: NOW,
    updated_at: NOW,
  };
}

/** `routine` scheduled on `weekday` (0 = Monday), as the plan stores it. */
export function planned(weekday: number, r: Schemas["RoutineResponse"]): Schemas["WeeklyPlanDayResponse"] {
  return { weekday, routine_id: r.id, routine_name: r.name, exercises: r.exercises };
}

export const test = base.extend<{ api: MockApi; consoleErrors: string[]; lang: "en" | "ro" }>({
  // The app's UI language for the test (test.use({ lang: "ro" })).
  lang: ["en", { option: true }],
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    await use(errors);
  },
  api: async ({ page, lang }, use) => {
    // An uncaught exception fails every test, not only the ones that ask for
    // consoleErrors: a ReferenceError at the end of a render (3.4b's bento)
    // leaves everything a test looks at correct and only breaks what came
    // after it.
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.stack || err.message));
    const api = await installMocks(page, lang);
    await use(api);
    expect(api.unhandled, "API calls with no mock (add a fixture, or this is a bug)").toEqual([]);
    expect(pageErrors, "uncaught exceptions on the page").toEqual([]);
  },
});

export { expect };

/** A finished workout session for the Train tab, `daysAgo` days before now.
 *  Each set is [exercise, muscle group]. */
export function workoutSession(id: string, daysAgo: number, sets: [string, string | null][]): Schemas["WorkoutSessionResponse"] {
  const at = new Date(Date.now() - daysAgo * 86400000);
  const iso = at.toISOString();
  const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  return {
    id,
    session_date: date,
    started_at: iso,
    ended_at: iso,
    created_at: iso,
    calories_burned: 200,
    cardio: [],
    sets: sets.map(([exercise_name, category], i) => ({
      id: `${id}-set-${i + 1}`,
      session_id: id,
      set_number: i + 1,
      exercise_name,
      category,
      reps: 8,
      weight_kg: 60,
      logged_at: iso,
      created_at: iso,
    })),
  };
}

/** Opens the app and waits until the signed-in dashboard is on screen. */
export async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#view-dashboard")).toBeVisible();
}

/** Every visible element that pokes out of the viewport with no clipping
 *  ancestor — the overflow check used during the 2026-11-15 audit. */
export function horizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const iw = window.innerWidth;
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("#app *")) {
      if (!el.getClientRects().length) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || (r.right <= iw + 1 && r.left >= -1)) continue;
      let clipped = false;
      for (let p = el.parentElement; p && p.id !== "app"; p = p.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) {
          clipped = true;
          break;
        }
      }
      if (!clipped) out.push(`${el.tagName.toLowerCase()}#${el.id}.${String(el.className).slice(0, 40)}`);
    }
    return out;
  });
}

/** Stands in for the browser's push stack: playwright.config.ts blocks
 *  service workers, and a headless browser has no push service. `answer` is
 *  what the permission prompt says; "default" leaves it unasked. With
 *  `subscribed`, the browser already holds a subscription. */
export async function fakePush(page: Page, answer: "granted" | "denied" = "granted", options: { initial?: NotificationPermission; subscribed?: boolean } = {}) {
  await page.addInitScript(
    ({ permission, initial, subscribed }) => {
      const w = window as unknown as { __pushPermission?: string };
      if (initial) w.__pushPermission = initial;
      const subscription = {
        endpoint: "https://push.example.test/sub-1",
        options: {},
        toJSON: () => ({ endpoint: "https://push.example.test/sub-1", keys: { p256dh: "p", auth: "a" } }),
        unsubscribe: async () => {
          current = null;
          return true;
        },
      };
      let current: unknown = subscribed ? subscription : null;
      const registration = {
        pushManager: {
          getSubscription: async () => current,
          subscribe: async () => {
            current = subscription;
            return subscription;
          },
        },
      };
      Object.defineProperty(Notification, "permission", { configurable: true, get: () => w.__pushPermission ?? "default" });
      Notification.requestPermission = async () => {
        w.__pushPermission = permission;
        return permission as NotificationPermission;
      };
      Object.defineProperty(navigator.serviceWorker, "ready", { configurable: true, get: () => Promise.resolve(registration) });
      navigator.serviceWorker.getRegistration = async () => registration as unknown as ServiceWorkerRegistration;
    },
    { permission: answer, initial: options.initial, subscribed: options.subscribed ?? false },
  );
}

/** What he may open with when nothing is logged, by the hour. */
export const OPENINGS = /Still up|quiet at this hour|Morning!|Good morning|any food today|What did you eat|How was today|Good evening/;
