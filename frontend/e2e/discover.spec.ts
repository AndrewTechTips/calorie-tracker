// The Discover tab, ported to React one part at a time,
// end to end on the production build against the mocked API. Each test
// pins a row of that part's parity checklist.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, type MockApi, openApp, test } from "./fixtures";

type Schemas = components["schemas"];

async function openDiscover(page: Page, tab?: "Workouts" | "Products" | "Antrenamente" | "Produse") {
  await openApp(page);
  await page.locator('.nav-btn[data-view="discover"]').click();
  await expect(page.locator("#view-discover")).toBeVisible();
  if (tab) await page.locator("#discover-type-tabs button", { hasText: tab }).click();
}

const requestsTo = (api: MockApi, path: string) => api.requests.filter((r) => r.startsWith(`GET ${path}`));

/** Records every toast shown from now on. "No toast" has to be checked this
 *  way: a retrying not.toHaveClass(/show/) just waits for one to fade out. */
async function recordToasts(page: Page) {
  await page.evaluate(() => {
    const toast = document.getElementById("toast") as HTMLElement;
    const seen: string[] = [];
    (window as unknown as { __toasts: string[] }).__toasts = seen;
    new MutationObserver(() => {
      if (toast.classList.contains("show")) seen.push(toast.textContent?.trim() ?? "");
    }).observe(toast, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
  });
}
const toastsShown = (page: Page) => page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);

// ---------------------------------------------------------------------------
// The Workouts and Products panels and their detail sheets.
// ---------------------------------------------------------------------------
const PUSH_PULL: Schemas["WorkoutPlanResult"] = {
  id: "ppl",
  name: "Push Pull Legs",
  icon: "split",
  level: "intermediate",
  tags: ["gym", "bulk", "strength"],
  image_url: null,
  days: [
    {
      label: "Push",
      exercises: [
        { name: "Bench Press", sets: 4, reps: "8-10", description: "Lower the bar to mid-chest." },
        { name: "Overhead Press", sets: 3, reps: "AMRAP", description: null },
      ],
    },
    { label: "Pull", exercises: [{ name: "Barbell Row", sets: 4, reps: "10", description: null }] },
    { label: "Legs", exercises: [{ name: "Squat", sets: 5, reps: "5", description: null }] },
  ],
};
const HOME_CUT: Schemas["WorkoutPlanResult"] = {
  id: "home",
  name: "Home Cut Circuit",
  icon: "bodyweight",
  level: "beginner",
  tags: ["home", "cut"],
  image_url: null,
  days: [{ label: "Day A", exercises: [{ name: "Push-up", sets: 3, reps: "12", description: null }] }],
};

function exercise(id: number, name: string, category: string, extra: Partial<Schemas["ExerciseResult"]> = {}): Schemas["ExerciseResult"] {
  return { id, name, category, muscles: [], equipment: [], image_url: null, description: null, license_author: null, ...extra };
}

const SQUAT = exercise(1, "Back Squat", "Legs", {
  muscles: ["Quadriceps femoris", "Gluteus maximus"],
  equipment: ["Barbell"],
  description: "Sit back between your heels.",
  license_author: "wger team",
});
const BENCH = exercise(2, "Bench Press", "Chest", { muscles: ["Pectoralis major"] });

function product(food_name: string, brand: string | null, calories: number): Schemas["ScanResult"] {
  return { food_name, brand, calories, protein: 3.5, carbs: 4.7, fats: 3.2, fiber: 0, sugar: 4.7, sodium: 40, weight_g: 100, image_url: null };
}

const planCards = (page: Page) => page.locator("#discover-plans-grid .discover-card");
const exerciseCards = (page: Page) => page.locator("#discover-exercises-grid .discover-card");
const productCards = (page: Page) => page.locator("#discover-products-grid .discover-card");
const planSheet = (page: Page) => page.getByRole("dialog", { name: "Push Pull Legs", exact: true });

test.describe("Discover → Workouts", () => {
  test("nothing loads until the tab is shown, and a second visit does not refetch", async ({ page, api }) => {
    api.plans = [PUSH_PULL];
    api.exercises = [SQUAT];
    await openDiscover(page);
    await page.waitForTimeout(300);
    expect(requestsTo(api, "/discover/workout-plans")).toEqual([]);
    expect(requestsTo(api, "/discover/exercises/search")).toEqual([]);
    await page.locator("#discover-type-tabs button", { hasText: "Workouts" }).click();
    await expect(planCards(page)).toHaveCount(1);
    await expect(exerciseCards(page)).toHaveCount(1);
    expect(requestsTo(api, "/discover/workout-plans")).toEqual(["GET /discover/workout-plans?language=en"]);
    // The empty query is the curated popular list.
    expect(requestsTo(api, "/discover/exercises/search")).toEqual(["GET /discover/exercises/search"]);
    await page.locator("#discover-type-tabs button", { hasText: "Recipes" }).click();
    await expect(page.locator("#discover-panel-workouts")).toBeHidden();
    await page.locator("#discover-type-tabs button", { hasText: "Workouts" }).click();
    await expect(planCards(page)).toHaveCount(1);
    await page.waitForTimeout(300);
    expect(requestsTo(api, "/discover/workout-plans")).toHaveLength(1);
    expect(requestsTo(api, "/discover/exercises/search")).toHaveLength(1);
  });

  test("a plan card shows its split, level and first two tags", async ({ page, api }) => {
    api.plans = [PUSH_PULL, HOME_CUT];
    await openDiscover(page, "Workouts");
    const card = planCards(page).first();
    await expect(card.locator(".discover-card-name")).toHaveText("Push Pull Legs");
    await expect(card.locator(".discover-card-meta")).toHaveText("3-day split · intermediate");
    await expect(card.locator(".discover-card-tag")).toHaveText(["Gym", "Bulk"]);
    // No photo: the plan's own icon, tinted.
    await expect(card.locator(".discover-card-image-placeholder.discover-icon-protein svg")).toBeVisible();
    await expect(planCards(page).nth(1).locator(".discover-card-image-placeholder.discover-icon-fiber")).toBeVisible();
  });

  test("a Commons photo is asked for at card width, and a broken one falls back to the icon", async ({ page, api }) => {
    const photo = "https://commons.wikimedia.org/wiki/Special:FilePath/Bench.jpg";
    api.plans = [{ ...PUSH_PULL, image_url: photo }, { ...HOME_CUT, image_url: "https://commons.wikimedia.org/wiki/Special:FilePath/Gone.jpg" }];
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const asked: string[] = [];
    await page.route("https://commons.wikimedia.org/**", (route) => {
      asked.push(route.request().url());
      return route.request().url().includes("Gone") ? route.fulfill({ status: 404 }) : route.fulfill({ status: 200, contentType: "image/png", body: png });
    });
    await openDiscover(page, "Workouts");
    const loaded = planCards(page).first().locator("img.discover-card-image");
    await expect(loaded).toHaveAttribute("src", `${photo}?width=480`);
    await expect(loaded).not.toHaveClass(/discover-card-image-loading/);
    await expect(planCards(page).nth(1).locator("img")).toHaveCount(0);
    await expect(planCards(page).nth(1).locator(".discover-card-image-placeholder svg")).toBeVisible();
    expect(asked.every((url) => url.endsWith("?width=480"))).toBe(true);
  });

  test("a goal filter narrows the plans, says it is on, and a second tap clears it", async ({ page, api }) => {
    api.plans = [PUSH_PULL, HOME_CUT];
    await openDiscover(page, "Workouts");
    await expect(planCards(page)).toHaveCount(2);
    const cut = page.getByRole("button", { name: "Cut", exact: true });
    await cut.click();
    await expect(planCards(page)).toHaveCount(1);
    await expect(planCards(page).locator(".discover-card-name")).toHaveText("Home Cut Circuit");
    await expect(cut).toHaveAttribute("aria-pressed", "true");
    await expect(cut).toHaveClass(/active/);
    await page.getByRole("button", { name: "Bulk", exact: true }).click();
    await expect(planCards(page).locator(".discover-card-name")).toHaveText("Push Pull Legs");
    await expect(cut).toHaveAttribute("aria-pressed", "false");
    await page.getByRole("button", { name: "Bulk", exact: true }).click();
    await expect(planCards(page)).toHaveCount(2);
    expect(requestsTo(api, "/discover/workout-plans")).toEqual([
      "GET /discover/workout-plans?language=en",
      "GET /discover/workout-plans?tag=cut&language=en",
      "GET /discover/workout-plans?tag=bulk&language=en",
      "GET /discover/workout-plans?language=en",
    ]);
  });

  test("a slower answer to an earlier filter cannot replace a later one", async ({ page, api }) => {
    api.plans = [PUSH_PULL, HOME_CUT];
    await openDiscover(page, "Workouts");
    await expect(planCards(page)).toHaveCount(2);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/discover\/workout-plans\?tag=cut/, async (route) => {
      await held;
      await route.fallback();
    });
    await page.getByRole("button", { name: "Cut", exact: true }).click();
    await page.getByRole("button", { name: "Bulk", exact: true }).click();
    await expect(planCards(page).locator(".discover-card-name")).toHaveText(["Push Pull Legs"]);
    release();
    await expect.poll(() => requestsTo(api, "/discover/workout-plans")).toHaveLength(3);
    await page.waitForTimeout(400);
    await expect(planCards(page).locator(".discover-card-name")).toHaveText(["Push Pull Legs"]);
  });

  test("the catalog paints from the device's copy when the server is down, with no toast", async ({ page, api }) => {
    api.plans = [PUSH_PULL];
    await openDiscover(page, "Workouts");
    await expect(planCards(page)).toHaveCount(1);
    api.failing.add("GET /discover/workout-plans");
    await page.reload();
    await expect(page.locator("#app")).toBeVisible();
    await recordToasts(page);
    await page.locator('.nav-btn[data-view="discover"]').click();
    await page.locator("#discover-type-tabs button", { hasText: "Workouts" }).click();
    await expect(planCards(page).locator(".discover-card-name")).toHaveText("Push Pull Legs");
    await expect.poll(() => requestsTo(api, "/discover/workout-plans")).toHaveLength(2);
    await page.waitForTimeout(400);
    expect(await toastsShown(page)).toEqual([]);
  });

  test("with nothing to show, a failed catalog says so", async ({ page, api }) => {
    api.failing.add("GET /discover/workout-plans");
    await openDiscover(page, "Workouts");
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(planCards(page)).toHaveCount(0);
  });

  test("a plan opens on its days, schemes and how-tos", async ({ page, api }) => {
    api.plans = [PUSH_PULL];
    await openDiscover(page, "Workouts");
    await planCards(page).click();
    const sheet = planSheet(page);
    await expect(sheet).toBeVisible();
    await expect(sheet.locator(".discover-card-tag")).toHaveText(["Gym", "Bulk", "Strength"]);
    await expect(sheet.locator(".discover-plan-day-label")).toHaveText(["Push", "Pull", "Legs"]);
    await expect(sheet.locator(".discover-plan-exercise-scheme")).toHaveText(["4 × 8-10", "3 × as many as you can", "4 × 10", "5 × 5"]);
    await expect(sheet.locator(".discover-plan-exercise-howto")).toHaveText(["Lower the bar to mid-chest."]);
    await expect(sheet.locator(".discover-detail-image-placeholder svg")).toBeVisible();
    // Escape closes it, and focus goes back to the card.
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(planCards(page)).toBeFocused();
  });

  test("a day of the plan is started in one tap, with its sets", async ({ page, api }) => {
    api.plans = [PUSH_PULL];
    await openDiscover(page, "Workouts");
    await planCards(page).click();
    await planSheet(page).getByRole("button", { name: "Start today: Push" }).click();
    await expect(planSheet(page)).toBeHidden();
    await expect(page.locator("#workout-session-view")).toBeVisible();
    await expect(page.locator(".gym-exercise-head h3")).toHaveText("Bench press");
    await expect(page.locator(".gym-set")).toHaveCount(4);
    await expect(page.locator('.gym-set input[data-field="r"]').first()).toHaveValue("8");
    await page.waitForTimeout(400);
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
  });

  test("or kept as a routine, once", async ({ page, api }) => {
    api.plans = [PUSH_PULL];
    await openDiscover(page, "Workouts");
    await planCards(page).click();
    const day = planSheet(page).locator(".discover-plan-day").first();
    await day.getByRole("button", { name: "Keep as a routine: Push" }).click();
    await expect(day.getByRole("button", { name: "Kept in Routines" })).toBeDisabled();
    // A scheme with no number in it keeps its sets and leaves the reps open.
    expect(api.writes.filter((w) => w.key === "POST /routines").map((w) => w.body)).toMatchObject([
      { exercises: [{ exercise_name: "Bench Press", target_sets: 4, target_reps: 8 }, { exercise_name: "Overhead Press", target_sets: 3, target_reps: null }] },
    ]);
  });

  test("the exercise search waits for a pause, says when nothing matched, and goes back to the popular list", async ({ page, api }) => {
    api.exercises = [SQUAT, BENCH];
    await openDiscover(page, "Workouts");
    await expect(exerciseCards(page)).toHaveCount(2);
    await expect(exerciseCards(page).first().locator(".discover-card-meta")).toHaveText("Legs");
    const search = page.getByRole("searchbox", { name: "Search exercises (e.g. squat, bench press)…" });
    await search.pressSequentially("bench", { delay: 40 });
    api.exercises = [];
    await expect(page.locator("#discover-exercises-empty")).toHaveText("No exercises found for that search.");
    await expect(exerciseCards(page)).toHaveCount(0);
    expect(requestsTo(api, "/discover/exercises/search")).toEqual(["GET /discover/exercises/search", "GET /discover/exercises/search?q=bench"]);
    await search.fill("");
    await expect(page.locator("#discover-exercises-empty")).toHaveText("Search for an exercise by name to get started.");
    api.exercises = [SQUAT];
    await search.fill("squat");
    await expect(exerciseCards(page)).toHaveCount(1);
    await expect(page.locator("#discover-exercises-empty")).toBeHidden();
  });

  test("a failed exercise search says so and keeps what was there", async ({ page, api }) => {
    api.exercises = [SQUAT];
    await openDiscover(page, "Workouts");
    await expect(exerciseCards(page)).toHaveCount(1);
    api.failing.add("GET /discover/exercises/search");
    await page.locator("#discover-exercises-search").fill("row");
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(exerciseCards(page)).toHaveCount(1);
  });

  test("an exercise opens on its muscles, equipment, how-to and credit; Add to my log opens the logger", async ({ page, api }) => {
    api.exercises = [SQUAT];
    await openDiscover(page, "Workouts");
    await exerciseCards(page).click();
    const sheet = page.getByRole("dialog", { name: "Back Squat" });
    await expect(sheet.locator("#exercise-detail-category")).toHaveText("Legs");
    await expect(sheet.locator(".discover-card-tag")).toHaveText(["Quadriceps femoris", "Gluteus maximus", "Barbell"]);
    await expect(sheet.locator(".discover-plan-exercise-howto")).toHaveText("Sit back between your heels.");
    await expect(sheet.locator(".discover-detail-attribution")).toHaveText("Exercise data: wger.de, wger team (CC-BY-SA)");
    await sheet.getByRole("button", { name: "Add to my log" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator(".gym-exercise-head h3")).toHaveText("Back squat");
    await page.locator('.gym-set input[data-field="w"]').first().fill("100");
    await page.locator(".gym-check").first().click();
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /workouts/sessions/:id/sets").map((w) => (w.body as { category: string }).category)).toEqual(["Legs"]);
  });

  test("with today's session already open, the page stays held under the logger", async ({ page, api }) => {
    api.exercises = [BENCH];
    api.sessions = [
      {
        id: "today",
        session_date: new Date().toLocaleDateString("en-CA"),
        started_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        ended_at: null,
        name: null,
        calories_burned: null,
        cardio: [],
        sets: [],
      },
    ];
    await openDiscover(page, "Workouts");
    await exerciseCards(page).click();
    await page.getByRole("dialog", { name: "Bench Press" }).getByRole("button", { name: "Add to my log" }).click();
    await expect(page.locator(".gym-exercise-head h3")).toHaveText("Bench press");
    await expect(page.locator("#exercise-detail-sheet")).toBeHidden();
    await page.waitForTimeout(400);
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
    expect(api.writes.filter((w) => w.key === "POST /workouts/sessions")).toEqual([]);
  });

  test("an exercise with no credit or how-to shows neither", async ({ page, api }) => {
    api.exercises = [BENCH];
    await openDiscover(page, "Workouts");
    await exerciseCards(page).click();
    const sheet = page.getByRole("dialog", { name: "Bench Press" });
    await expect(sheet.locator(".discover-plan-exercise-howto")).toHaveCount(0);
    await expect(sheet.locator(".discover-detail-attribution")).toHaveText("");
  });
});

test.describe("Discover → Products", () => {
  test("the empty search invites one; typing waits for a pause and searches Romania in the UI language", async ({ page, api }) => {
    api.products = [product("Iaurt grecesc", "Olympus", 96), product("Iaurt simplu", null, 60)];
    await openDiscover(page, "Products");
    await expect(page.locator("#discover-products-empty")).toHaveText("Search for a product by name to get started.");
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/discover\/products\/search/, async (route) => {
      await held;
      await route.fallback();
    });
    await page.locator("#discover-products-search").pressSequentially("iaurt", { delay: 40 });
    await expect(page.locator("#discover-products-loading")).toBeVisible();
    await expect(page.locator("#discover-products-empty")).toBeHidden();
    release();
    await expect(productCards(page)).toHaveCount(2);
    await expect(page.locator("#discover-products-loading")).toBeHidden();
    await expect(productCards(page).locator(".discover-card-meta")).toHaveText(["Olympus · 96 kcal/100g", "60 kcal/100g"]);
    expect(requestsTo(api, "/discover/products/search")).toEqual(["GET /discover/products/search?q=iaurt&language=en&country=romania"]);
  });

  test("Any country searches again at once, without the country", async ({ page, api }) => {
    api.products = [product("Iaurt grecesc", "Olympus", 96)];
    await openDiscover(page, "Products");
    await page.locator("#discover-products-search").fill("iaurt");
    await expect(productCards(page)).toHaveCount(1);
    await page.locator("#discover-products-country").selectOption({ label: "Any country" });
    await expect.poll(() => requestsTo(api, "/discover/products/search")).toEqual([
      "GET /discover/products/search?q=iaurt&language=en&country=romania",
      "GET /discover/products/search?q=iaurt&language=en",
    ]);
  });

  test("no match says so, clearing invites a search again, and a failure says so", async ({ page, api }) => {
    await openDiscover(page, "Products");
    await page.locator("#discover-products-search").fill("zzz");
    await expect(page.locator("#discover-products-empty")).toHaveText("No products found for that search.");
    await page.locator("#discover-products-search").fill("");
    await expect(page.locator("#discover-products-empty")).toHaveText("Search for a product by name to get started.");
    api.failing.add("GET /discover/products/search");
    await page.locator("#discover-products-search").fill("lapte");
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(page.locator("#discover-products-loading")).toBeHidden();
  });

  test("a product opens the scan sheet's review form on its label", async ({ page, api }) => {
    api.products = [product("Iaurt grecesc", "Olympus", 96)];
    await openDiscover(page, "Products");
    await page.locator("#discover-products-search").fill("iaurt");
    await productCards(page).click();
    await expect(page.locator("#scan-sheet")).toBeVisible();
    await expect(page.locator("#scan-result-stage")).toBeVisible();
    await expect(page.locator("#scan-upload-stage")).toBeHidden();
    await expect(page.locator("#scan-confidence-label")).toHaveText("Verified Match");
  });
});

test.describe("Discover → Workouts and Products in Romanian", () => {
  test.use({ lang: "ro" });
  test("labels, the catalog, muscles and the product search follow the language", async ({ page, api }) => {
    api.plans = [PUSH_PULL];
    api.exercises = [BENCH];
    await openDiscover(page, "Antrenamente");
    await expect(page.getByText("Planuri de antrenament")).toBeVisible();
    await expect(page.getByRole("button", { name: "Definire", exact: true })).toBeVisible();
    await expect(planCards(page).locator(".discover-card-name")).toHaveText("Push Pull Legs (ro)");
    await expect(planCards(page).locator(".discover-card-meta")).toHaveText("Split de 3 zile · intermediar");
    await exerciseCards(page).click();
    const sheet = page.getByRole("dialog", { name: "Bench Press" });
    await expect(sheet.locator(".discover-card-tag")).toHaveText(["Piept (pectoral mare)"]);
    await expect(sheet.getByRole("button", { name: "Adaugă în jurnal" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("#discover-type-tabs button", { hasText: "Produse" }).click();
    await expect(page.locator("#discover-products-empty")).toHaveText("Caută un produs după nume pentru a începe.");
  });

  test("switching the language refetches the catalog and re-runs a product search", async ({ page, api }) => {
    api.plans = [PUSH_PULL];
    api.products = [product("Milk", null, 60)];
    await openDiscover(page, "Antrenamente");
    await expect(planCards(page).locator(".discover-card-name")).toHaveText("Push Pull Legs (ro)");
    await page.locator("#discover-type-tabs button", { hasText: "Produse" }).click();
    await page.locator("#discover-products-search").fill("lapte");
    await expect(productCards(page)).toHaveCount(1);
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /English/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#discover-type-tabs button", { hasText: "Products" })).toBeVisible();
    await expect.poll(() => requestsTo(api, "/discover/products/search")).toEqual([
      "GET /discover/products/search?q=lapte&language=ro&country=romania",
      "GET /discover/products/search?q=lapte&language=en&country=romania",
    ]);
    await page.locator("#discover-type-tabs button", { hasText: "Workouts" }).click();
    await expect(planCards(page).locator(".discover-card-name")).toHaveText("Push Pull Legs");
    expect(requestsTo(api, "/discover/workout-plans")).toEqual(["GET /discover/workout-plans?language=ro", "GET /discover/workout-plans?language=en"]);
  });
});

// ---------------------------------------------------------------------------
// The recipe search, shelves and collections, and the recipe
// detail sheet.
// ---------------------------------------------------------------------------
function recipe(id: string, name: string, extra: Partial<Schemas["RecipeResult"]> = {}): Schemas["RecipeResult"] {
  return {
    id,
    name,
    icon: "bowl",
    tags: [],
    calories: 500,
    protein: 20,
    carbs: 50,
    fats: 15,
    fiber: 5,
    prep_minutes: 30,
    weight_g: 350,
    servings: 1,
    image_url: null,
    tagline: null,
    ingredients: [],
    instructions: [],
    ...extra,
  };
}

const SARMALE = recipe("sarmale", "Sarmale", {
  icon: "stew",
  tags: ["romanian", "maintain", "comfort-food"],
  calories: 420,
  protein: 24,
  carbs: 30,
  fats: 22,
  fiber: 4,
  prep_minutes: 90,
  weight_g: 300,
  tagline: "Grandma's Sunday rolls.",
  ingredients: ["500 g minced pork", "1 sour cabbage"],
  instructions: ["Roll the filling in the leaves.", "Simmer for 2 hours."],
});
const CIORBA = recipe("ciorba", "Ciorbă de perișoare", { icon: "soup", tags: ["romanian"], calories: 300, protein: 18, prep_minutes: 60 });
const TOCANA = recipe("tocana", "Tocană", { icon: "stew", tags: ["romanian"], calories: 380, protein: 26, prep_minutes: 50 });
const CHICKEN_SALAD = recipe("chicken-salad", "Chicken salad", { icon: "salad", tags: ["cut"], calories: 280, protein: 35, prep_minutes: 15 });
const TUNA_SALAD = recipe("tuna-salad", "Tuna salad", { icon: "salad", tags: ["cut"], calories: 250, protein: 30, prep_minutes: 10 });
const EGG_WHITES = recipe("egg-whites", "Egg-white omelette", { icon: "omelette", tags: ["cut"], calories: 200, protein: 26, prep_minutes: 10 });
const BURRITO = recipe("burrito", "Big burrito", { tags: ["bulk"], calories: 850, protein: 45 });
const CATALOG = [SARMALE, CIORBA, TOCANA, CHICKEN_SALAD, TUNA_SALAD, EGG_WHITES, BURRITO];

const shelves = (page: Page) => page.locator("#discover-recipes-shelves .discover-shelf:not(.discover-shelf-skeleton)");
const shelf = (page: Page, id: string) => page.locator(`#discover-recipes-shelves .discover-shelf[data-collection="${id}"]`);
const recipeCards = (page: Page) => page.locator("#discover-recipes-grid .discover-card");
const recipeSheet = (page: Page, name = "Sarmale") => page.getByRole("dialog", { name });
const portionField = (page: Page, field: string) => page.locator(`#recipe-detail-portion-list .ingredient-input[data-field="${field}"]`).first();

test.describe("Discover → Recipes", () => {
  test("the boot warm-up asks for the catalog once; skeletons until it answers, and no request after that", async ({ page, api }) => {
    api.recipes = CATALOG;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let asked = 0;
    await page.route(/discover\/recipes/, async (route) => {
      asked++;
      await held;
      await route.fallback();
    });
    // The app warms the tab at boot, so the shelves are ready by the first visit.
    await openApp(page);
    await expect.poll(() => asked).toBe(1);
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect(page.locator("#discover-recipes-shelves .discover-shelf-skeleton")).toHaveCount(2);
    release();
    await expect(shelves(page)).toHaveCount(3);
    await expect(page.locator("#discover-recipes-shelves .discover-shelf-skeleton")).toHaveCount(0);
    // Tonight's pick and the shelves share the one request.
    expect(requestsTo(api, "/discover/recipes")).toEqual(["GET /discover/recipes?language=en"]);
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect(shelves(page)).toHaveCount(3);
    await page.waitForTimeout(300);
    expect(requestsTo(api, "/discover/recipes")).toHaveLength(1);
  });

  test("shelves: the goal's collection leads, a collection with too few recipes is left out, and a shelf shows its cards", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    await expect(shelves(page)).toHaveCount(3);
    // Maintain leads with Bunica's kitchen; Big plates has one recipe, so no shelf.
    await expect(shelves(page).first()).toHaveAttribute("data-collection", "bunicas-kitchen");
    await expect(shelf(page, "big-plates")).toHaveCount(0);
    const bunica = shelf(page, "bunicas-kitchen");
    await expect(bunica.locator(".discover-shelf-title")).toHaveText("Bunica's kitchen, macro'd");
    await expect(bunica.locator(".discover-shelf-blurb")).toHaveText("Real ciorbă, sarmale and tocană — counted honestly.");
    await expect(bunica.locator(".discover-shelf-see")).toHaveText("See all 3");
    await expect(bunica.locator(".discover-card-name")).toHaveText(["Sarmale", "Ciorbă de perișoare", "Tocană"]);
    const card = bunica.locator(".discover-card").first();
    await expect(card.locator(".discover-card-meta")).toHaveText("420 kcal · 90 min");
    await expect(card.locator(".discover-card-badge")).toHaveText("420 kcal");
    // Shelf cards carry no tags (the grid's do).
    await expect(card.locator(".discover-card-tag")).toHaveCount(0);
  });

  test("on a cut, the cutting board leads", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.targets = { ...api.targets, goal_type: "cut" };
    await openDiscover(page);
    await expect(shelves(page).first()).toHaveAttribute("data-collection", "cutting-board");
    await expect(shelf(page, "cutting-board").locator(".discover-card-name")).toHaveText(["Chicken salad", "Tuna salad", "Egg-white omelette"]);
  });

  test("a shelf shows eight; See all opens the whole collection with tags, and its bar goes back", async ({ page, api }) => {
    api.recipes = Array.from({ length: 10 }, (_, i) => recipe(`r${i}`, `Romanian ${i}`, { tags: ["romanian", "comfort-food"] }));
    await openDiscover(page);
    const bunica = shelf(page, "bunicas-kitchen");
    await expect(bunica.locator(".discover-card")).toHaveCount(8);
    await expect(bunica.locator(".discover-shelf-see")).toHaveText("See all 10");
    await bunica.locator(".discover-shelf-head").click();
    await expect(page.locator("#discover-recipes-collection-title")).toHaveText("Bunica's kitchen, macro'd");
    await expect(recipeCards(page)).toHaveCount(10);
    await expect(recipeCards(page).first().locator(".discover-card-tag")).toHaveText(["Romanian", "Comfort food"]);
    await expect(page.locator("#discover-recipes-shelves")).toHaveCount(0);
    await page.locator("#discover-recipes-collection-bar").click();
    await expect(shelves(page)).toHaveCount(1);
    await expect(page.locator("#discover-recipes-collection-bar")).toHaveCount(0);
    expect(requestsTo(api, "/discover/recipes")).toHaveLength(1);
  });

  test("the search waits for a pause, says when nothing matched, and clearing it goes back to the shelves", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    await expect(shelves(page)).toHaveCount(3);
    const search = page.locator("#discover-recipes-search");
    await search.pressSequentially("salad", { delay: 40 });
    await expect(recipeCards(page).locator(".discover-card-name")).toHaveText(["Chicken salad", "Tuna salad"]);
    expect(requestsTo(api, "/discover/recipes?search")).toEqual(["GET /discover/recipes?search=salad&language=en"]);
    await expect(page.locator("#discover-recipes-shelves")).toHaveCount(0);
    await search.fill("pizza");
    await expect(page.locator("#discover-recipes-empty")).toHaveText("No recipes match that search/filter.");
    await expect(page.locator("#discover-recipes-empty")).toBeVisible();
    await search.fill("");
    await expect(shelves(page)).toHaveCount(3);
    await expect(page.locator("#discover-recipes-empty")).toHaveCount(0);
  });

  test("typing inside a collection searches the whole catalog", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    await shelf(page, "cutting-board").locator(".discover-shelf-head").click();
    await expect(recipeCards(page)).toHaveCount(3);
    await page.locator("#discover-recipes-search").fill("sarmale");
    await expect(recipeCards(page).locator(".discover-card-name")).toHaveText(["Sarmale"]);
    await expect(page.locator("#discover-recipes-collection-bar")).toHaveCount(0);
    await page.locator("#discover-recipes-search").fill("");
    await expect(shelves(page)).toHaveCount(3);
  });

  test("a failed search says so over an empty grid, and keeps earlier results", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    await expect(shelves(page)).toHaveCount(3);
    await page.route(/discover\/recipes\?search=pizza/, (route) =>
      route.fulfill({ status: 500, contentType: "application/json", body: '{"detail":"Search is down"}', headers: { "Access-Control-Allow-Origin": "*" } }),
    );
    let tunaSearches = 0;
    await page.route(/discover\/recipes\?search=tuna/, (route) =>
      ++tunaSearches && route.fulfill({ status: 500, contentType: "application/json", body: '{"detail":"Search is down"}', headers: { "Access-Control-Allow-Origin": "*" } }),
    );
    await page.locator("#discover-recipes-search").fill("pizza");
    await expect(page.locator("#toast-message")).toHaveText("Search is down");
    await expect(recipeCards(page)).toHaveCount(0);
    await page.locator("#discover-recipes-search").fill("salad");
    await expect(recipeCards(page)).toHaveCount(2);
    await expect(page.locator("#toast")).not.toHaveClass(/show/, { timeout: 8000 });
    await recordToasts(page);
    await page.locator("#discover-recipes-search").fill("tuna");
    await expect.poll(() => tunaSearches).toBe(1);
    await page.waitForTimeout(400);
    await expect(recipeCards(page)).toHaveCount(2);
    expect(await toastsShown(page)).toEqual([]);
  });

  test("offline, the shelves come from the device's copy; with none, they wait quietly and a later visit tries again", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.failing.add("GET /discover/recipes");
    const warmedUp = page.waitForRequest(/\/assets\/coachSheet/);
    await openApp(page);
    await recordToasts(page);
    await page.locator('.nav-btn[data-view="discover"]').click();
    // A failure is never kept: the warm-up, the visit and Tonight's pick may
    // each try, or share one attempt. Ollie's files come last in the warm-up,
    // so once they are asked for nobody is still to try.
    await warmedUp;
    await expect.poll(() => requestsTo(api, "/discover/recipes").length).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(400);
    await expect(page.locator("#discover-recipes-shelves .discover-shelf-skeleton")).toHaveCount(2);
    expect(await toastsShown(page)).toEqual([]);
    api.failing.delete("GET /discover/recipes");
    const before = requestsTo(api, "/discover/recipes").length;
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect(shelves(page)).toHaveCount(3);
    // Everyone asking on that visit shares the one request.
    expect(requestsTo(api, "/discover/recipes")).toHaveLength(before + 1);
    // Now the device has a copy: a reload with the server down paints it.
    api.failing.add("GET /discover/recipes");
    await page.reload();
    await expect(page.locator("#app")).toBeVisible();
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect(shelves(page)).toHaveCount(3);
    await expect(shelf(page, "bunicas-kitchen").locator(".discover-card-name").first()).toHaveText("Sarmale");
  });

  test("a recipe opens on its photo, tagline, tags, one serving, ingredients and steps; Escape returns to the card", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    const card = shelf(page, "bunicas-kitchen").locator(".discover-card").first();
    await card.click();
    const sheet = recipeSheet(page);
    await expect(sheet).toBeVisible();
    await expect(sheet.locator(".discover-detail-image-placeholder")).toBeVisible();
    await expect(sheet.locator(".discover-detail-tagline")).toHaveText("Grandma's Sunday rolls.");
    await expect(sheet.locator(".discover-detail-tags .discover-card-tag")).toHaveText(["Romanian", "Maintain", "Comfort food"]);
    await expect(portionField(page, "weight_g")).toHaveValue("300");
    await expect(portionField(page, "calories")).toHaveValue("420");
    await expect(sheet.locator("#recipe-detail-ingredients li")).toHaveText(["500 g minced pork", "1 sour cabbage"]);
    await expect(sheet.locator("#recipe-detail-instructions li")).toHaveText(["Roll the filling in the leaves.", "Simmer for 2 hours."]);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(card).toBeFocused();
    // A recipe with no tagline shows none.
    await shelf(page, "bunicas-kitchen").locator(".discover-card").nth(1).click();
    await expect(recipeSheet(page, "Ciorbă de perișoare")).toBeVisible();
    await expect(recipeSheet(page, "Ciorbă de perișoare").locator(".discover-detail-tagline")).toHaveCount(0);
  });

  test("Log this saves the edited portion as a meal and logs it as this recipe's cook", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    await shelf(page, "bunicas-kitchen").locator(".discover-card").first().click();
    // Half again a serving: the weight rescales the rest.
    await portionField(page, "weight_g").fill("450");
    await expect(portionField(page, "calories")).toHaveValue("630");
    const activityBefore = requestsTo(api, "/discover/activity").length;
    await recipeSheet(page).getByRole("button", { name: "Log this" }).click();
    await expect(page.locator("#toast-message")).toHaveText("Logged! Also saved to your favorites.");
    await expect(recipeSheet(page)).toBeHidden();
    expect(api.writes.filter((w) => w.key === "POST /meals").map((w) => w.body)).toEqual([
      { name: "Sarmale", weight_g: 450, calories: 630, protein: 36, carbs: 45, fats: 33, fiber: 6 },
    ]);
    expect(api.writes.filter((w) => w.key === "POST /meals/:id/log").map((w) => w.body)).toEqual([{ meal: "meal-1", discover_recipe_id: "sarmale" }]);
    // The dashboard, the cooked counter and the challenge refresh.
    await expect.poll(() => requestsTo(api, "/discover/activity").length).toBeGreaterThan(activityBefore);
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await expect(page.locator("#log-list")).toContainText("Sarmale");
  });

  test("a failed log says so, keeps the sheet open and the button usable; a reopened recipe starts from one serving", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.failing.add("POST /meals");
    await openDiscover(page);
    await shelf(page, "bunicas-kitchen").locator(".discover-card").first().click();
    await portionField(page, "weight_g").fill("600");
    const log = recipeSheet(page).locator("#recipe-detail-log-btn");
    await log.click();
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(recipeSheet(page)).toBeVisible();
    await expect(log).toBeEnabled();
    await expect(log).toHaveText("Log this");
    expect(api.writes.filter((w) => w.key === "POST /meals/:id/log")).toEqual([]);
    await page.keyboard.press("Escape");
    await shelf(page, "bunicas-kitchen").locator(".discover-card").first().click();
    await expect(portionField(page, "weight_g")).toHaveValue("300");
  });

  test("while logging, the button says so and a second tap logs nothing more", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/meals$/, async (route) => {
      await held;
      await route.fallback();
    });
    await shelf(page, "bunicas-kitchen").locator(".discover-card").first().click();
    const log = recipeSheet(page).locator("#recipe-detail-log-btn");
    await log.click();
    await expect(log).toHaveText("Logging…");
    await expect(log).toBeDisabled();
    await log.click({ force: true });
    release();
    await expect(recipeSheet(page)).toBeHidden();
    await page.waitForTimeout(300);
    expect(api.writes.filter((w) => w.key === "POST /meals")).toHaveLength(1);
  });

  test("Start cooking closes the recipe and opens cook mode on it", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    await shelf(page, "bunicas-kitchen").locator(".discover-card").first().click();
    await recipeSheet(page).getByRole("button", { name: "Start cooking" }).click();
    await expect(page.locator("#cook-mode-sheet")).toBeVisible();
    await expect(page.locator("#cook-mode-name")).toHaveText("Sarmale");
    await expect(page.locator("#recipe-detail-sheet")).toBeHidden();
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
  });

  test("Tonight's pick opens the same recipe sheet", async ({ page, api }) => {
    api.recipes = [SARMALE];
    await openDiscover(page);
    const pick = page.locator("#discover-pick .discover-pick-card");
    await expect(pick).toBeVisible();
    await pick.locator(".discover-pick-cta").click();
    await expect(recipeSheet(page)).toBeVisible();
    await expect(portionField(page, "weight_g")).toHaveValue("300");
  });
});

test.describe("Discover → Recipes in Romanian", () => {
  test.use({ lang: "ro" });
  test("shelves, cards and the recipe sheet follow the language, and a switch refetches the catalog and the search", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    const bunica = shelf(page, "bunicas-kitchen");
    await expect(bunica.locator(".discover-shelf-title")).toHaveText("Din bucătăria bunicii, pe macros");
    await expect(bunica.locator(".discover-shelf-see")).toHaveText("Vezi toate (3)");
    await expect(bunica.locator(".discover-card-name").first()).toHaveText("Sarmale (ro)");
    await bunica.locator(".discover-card").first().click();
    const sheet = recipeSheet(page, "Sarmale (ro)");
    await expect(sheet.getByText("Ingrediente", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Înregistrează" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Începe gătitul" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("#discover-recipes-search").fill("salad");
    await expect(recipeCards(page)).toHaveCount(2);
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /English/ }).click();
    await page.keyboard.press("Escape");
    await expect.poll(() => requestsTo(api, "/discover/recipes?search")).toEqual([
      "GET /discover/recipes?search=salad&language=ro",
      "GET /discover/recipes?search=salad&language=en",
    ]);
    await expect(recipeCards(page).locator(".discover-card-name")).toHaveText(["Chicken salad", "Tuna salad"]);
    await page.locator("#discover-recipes-search").fill("");
    await expect(shelf(page, "bunicas-kitchen").locator(".discover-shelf-title")).toHaveText("Bunica's kitchen, macro'd");
    await expect(shelf(page, "bunicas-kitchen").locator(".discover-card-name").first()).toHaveText("Sarmale");
    expect(requestsTo(api, "/discover/recipes?language")).toEqual(["GET /discover/recipes?language=ro", "GET /discover/recipes?language=en"]);
  });
});

// ---------------------------------------------------------------------------
// Tonight's pick and "More that fit right now". The fixtures are
// spaced well beyond the daily jitter (±0.02) and none is a breakfast or a
// long cook, so the ranking holds at any hour the suite runs. Against 1000
// kcal / 60 g protein left: bowl 0.77, salmon 0.68, pasta 0.63, salad 0.52,
// soup 0.36, cake 0.27 (a dessert, never the headline with protein to go),
// and the feast is over the ceiling.
// ---------------------------------------------------------------------------
const BOWL = recipe("bowl", "Balanced bowl", { tags: ["balanced", "maintain"], calories: 650, protein: 40, carbs: 60, prep_minutes: 20 });
const SALMON = recipe("salmon", "Salmon plate", { icon: "salad", tags: ["high-protein"], calories: 550, protein: 45, prep_minutes: 25 });
const PASTA = recipe("pasta", "Pasta", { tags: ["balanced"], calories: 700, protein: 25, prep_minutes: 25 });
const SALAD = recipe("salad", "Green salad", { icon: "salad", calories: 280, protein: 35, prep_minutes: 15 });
const SOUP = recipe("soup", "Light soup", { icon: "soup", calories: 200, protein: 15, prep_minutes: 20 });
const CAKE = recipe("cake", "Chocolate cake", { icon: "parfait", tags: ["dessert"], calories: 400, protein: 5, prep_minutes: 30 });
const FEAST = recipe("feast", "Feast", { calories: 1200, protein: 60, prep_minutes: 30 });
const FIT_CATALOG = [CAKE, SOUP, FEAST, SALAD, PASTA, SALMON, BOWL];

const pickCard = (page: Page) => page.locator("#discover-pick .discover-pick-card");
const railNames = (page: Page) => page.locator("#discover-recommended-strip .discover-card-name");

function todayLog(calories: number, protein: number, extra: Partial<Schemas["DailyLogResponse"]> = {}): Schemas["DailyLogResponse"] {
  return {
    id: `seed-${calories}-${protein}`,
    food_name: "Lunch",
    weight_g: 300,
    calories,
    protein,
    carbs: 0,
    fats: 0,
    fiber: 0,
    source: "manual",
    log_date: new Date().toISOString().slice(0, 10),
    logged_at: new Date().toISOString(),
    ...extra,
  } as Schemas["DailyLogResponse"];
}

function fitDay(api: MockApi, calories = 1000, protein = 60) {
  api.targets = { ...api.targets, daily_calories: calories, daily_protein: protein, goal_type: "maintain" };
}

test.describe("Discover → Tonight's pick and the rail", () => {
  test("the pick is the best fit for what is left, with its reason, facts and budget meters; the rail is the next four", async ({ page, api }) => {
    fitDay(api);
    api.recipes = FIT_CATALOG;
    await openDiscover(page);
    const card = pickCard(page);
    await expect(card).toHaveAttribute("data-recipe-id", "bowl");
    await expect(card.locator(".discover-pick-name")).toHaveText("Balanced bowl");
    await expect(card.locator(".discover-pick-reason")).toHaveText("Balanced — right down the middle");
    await expect(card.locator(".discover-pick-facts")).toHaveText("650 kcal · 20 min");
    const hour = await page.evaluate(() => new Date().getHours());
    await expect(card.locator(".discover-pick-eyebrow > span")).toHaveText(hour < 11 ? "Breakfast pick" : hour < 16 ? "Lunch pick" : "Tonight's pick");
    const meters = card.locator(".discover-pick-meter");
    await expect(meters.nth(0)).toContainText("650 of 1000 kcal left");
    await expect(meters.nth(1)).toContainText("40 of 60g left");
    const fills = await card.locator(".discover-pick-meter-fill").evaluateAll((els) => els.map((el) => (el as HTMLElement).style.transform));
    expect(fills).toEqual(["scaleX(0.65)", "scaleX(0.666667)"]);
    // No photo: the recipe's icon stands in.
    await expect(card.locator(".discover-pick-img.discover-card-image-placeholder")).toHaveCount(1);

    await expect(page.locator("#discover-recommended")).toBeVisible();
    await expect(page.locator("#discover-recommended .progress-group-label")).toHaveText("More that fit right now");
    await expect(railNames(page)).toHaveText(["Salmon plate", "Pasta", "Green salad", "Light soup"]);
    await expect(page.locator("#discover-recommended-strip .discover-card-meta")).toHaveText([
      "Closes 45g of your protein gap",
      "Balanced — right down the middle",
      "Closes 35g of your protein gap",
      "Fits what's left of today",
    ]);
    await expect(page.locator("#discover-recommended-strip .discover-card-badge").first()).toHaveText("550 kcal");
  });

  test("Next walks the top five and wraps; the rail never repeats the pick; Next itself opens nothing", async ({ page, api }) => {
    fitDay(api);
    api.recipes = FIT_CATALOG;
    await openDiscover(page);
    const next = pickCard(page).getByRole("button", { name: "Show the next suggested recipe" });
    await expect(next).toHaveText("Next");
    const order = ["Balanced bowl", "Salmon plate", "Pasta", "Green salad", "Light soup", "Balanced bowl"];
    for (const [i, name] of order.entries()) {
      await expect(pickCard(page).locator(".discover-pick-name")).toHaveText(name);
      // The rail is the best four that are not on the card (the cake is sixth).
      const rest = ["Balanced bowl", "Salmon plate", "Pasta", "Green salad", "Light soup", "Chocolate cake"].filter((n) => n !== name).slice(0, 4);
      await expect(railNames(page)).toHaveText(rest);
      if (i < order.length - 1) await next.click();
    }
    await expect(page.locator("#recipe-detail-sheet")).toBeHidden();
  });

  test("the card, its button and a rail card all open the recipe sheet", async ({ page, api }) => {
    fitDay(api);
    api.recipes = FIT_CATALOG;
    await openDiscover(page);
    await pickCard(page).locator(".discover-pick-name").click();
    await expect(recipeSheet(page, "Balanced bowl")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(recipeSheet(page, "Balanced bowl")).toBeHidden();
    await pickCard(page).getByRole("button", { name: "See recipe" }).press("Enter");
    await expect(recipeSheet(page, "Balanced bowl")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("#discover-recommended-strip .discover-card").nth(1).click();
    await expect(recipeSheet(page, "Pasta")).toBeVisible();
  });

  test("logging the pick re-ranks against what is left, and starts Next over at the new best", async ({ page, api }) => {
    fitDay(api);
    api.recipes = FIT_CATALOG;
    await openDiscover(page);
    await pickCard(page).getByRole("button", { name: "Show the next suggested recipe" }).click();
    await expect(pickCard(page)).toHaveAttribute("data-recipe-id", "salmon");
    await page.locator("#discover-recommended-strip .discover-card", { hasText: "Balanced bowl" }).click();
    await recipeSheet(page, "Balanced bowl").getByRole("button", { name: "Log this" }).click();
    await expect(recipeSheet(page, "Balanced bowl")).toBeHidden();
    // 350 kcal / 20 g left: the salad leads, the soup and (over budget) the cake follow.
    await expect(pickCard(page)).toHaveAttribute("data-recipe-id", "salad");
    await expect(pickCard(page).locator(".discover-pick-meter").nth(0)).toContainText("280 of 350 kcal left");
    await expect(railNames(page)).toHaveText(["Light soup", "Chocolate cake"]);
  });

  test("with today's calories spent, a calm card instead of a pick, and no rail, even with no catalog", async ({ page, api }) => {
    fitDay(api);
    api.recipes = FIT_CATALOG;
    api.logs = [todayLog(1000, 30)];
    api.failing.add("GET /discover/recipes");
    await openDiscover(page);
    const pick = page.locator("#discover-pick");
    await expect(pick.locator(".discover-pick-met-title")).toHaveText("You've hit today's calorie target");
    await expect(pick.locator(".discover-pick-met-body")).toHaveText("Nice work. Browse below for tomorrow.");
    await expect(pickCard(page)).toHaveCount(0);
    await expect(page.locator("#discover-recommended")).toHaveAttribute("hidden", "");
  });

  test("without a catalog there is no pick and no rail, and the next visit fills them in", async ({ page, api }) => {
    fitDay(api);
    api.recipes = FIT_CATALOG;
    api.failing.add("GET /discover/recipes");
    const warmedUp = page.waitForRequest(/\/assets\/coachSheet/); // the last to try
    await openDiscover(page);
    await warmedUp;
    await expect.poll(() => requestsTo(api, "/discover/recipes").length).toBeGreaterThanOrEqual(1);
    await expect(page.locator("#discover-pick")).toHaveAttribute("hidden", "");
    await expect(page.locator("#discover-recommended")).toHaveAttribute("hidden", "");
    api.failing.delete("GET /discover/recipes");
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect(pickCard(page)).toHaveAttribute("data-recipe-id", "bowl");
    await expect(railNames(page)).toHaveCount(4);
  });

  test("a dessert never headlines with protein still to go, but the rail may show it", async ({ page, api }) => {
    fitDay(api);
    api.recipes = [CAKE];
    await openDiscover(page);
    await expect(railNames(page)).toHaveText(["Chocolate cake"]);
    await expect(page.locator("#discover-pick")).toHaveAttribute("hidden", "");
  });

  test("a workout meal today turns a real refuel's reason into a post-workout one", async ({ page, api }) => {
    fitDay(api, 1300, 70);
    api.logs = [todayLog(300, 10, { workout_tag: "post_workout" } as Partial<Schemas["DailyLogResponse"]>)];
    api.recipes = [recipe("refuel", "Rice and chicken", { tags: ["high-protein"], calories: 650, protein: 42, carbs: 70, prep_minutes: 20 })];
    await openDiscover(page);
    await expect(pickCard(page).locator(".discover-pick-reason")).toHaveText("Post-workout: 42g protein, 70g carbs");
    // A single candidate has nothing to cycle to.
    await expect(pickCard(page).locator(".discover-pick-next")).toHaveCount(0);
  });

  test("the eyebrow names the meal the local hour is closest to", async ({ page, api }) => {
    fitDay(api);
    api.recipes = FIT_CATALOG;
    const at = (hour: number) => {
      const d = new Date();
      d.setHours(hour, 30, 0, 0);
      return d;
    };
    await page.clock.setFixedTime(at(9));
    await openDiscover(page);
    const eyebrow = pickCard(page).locator(".discover-pick-eyebrow > span");
    await expect(eyebrow).toHaveText("Breakfast pick");
    const next = pickCard(page).getByRole("button", { name: "Show the next suggested recipe" });
    await page.clock.setFixedTime(at(13));
    await next.click();
    await expect(eyebrow).toHaveText("Lunch pick");
    await page.clock.setFixedTime(at(19));
    await next.click();
    await expect(eyebrow).toHaveText("Tonight's pick");
  });

  test("a cut shifts the pick to the goal's own dishes", async ({ page, api }) => {
    fitDay(api, 1000, 0);
    api.targets.goal_type = "cut";
    api.recipes = [BOWL, recipe("lean", "Lean plate", { tags: ["cut", "low-calorie"], calories: 600, protein: 30, prep_minutes: 20 })];
    await openDiscover(page);
    await expect(pickCard(page)).toHaveAttribute("data-recipe-id", "lean");
    await expect(pickCard(page).locator(".discover-pick-reason")).toHaveText("Lean and filling for your cut");
  });
});

test.describe("Discover → Tonight's pick in Romanian", () => {
  test.use({ lang: "ro" });
  test("the pick and the rail speak Romanian, and follow a switch back to English", async ({ page, api }) => {
    fitDay(api);
    api.recipes = FIT_CATALOG;
    await openDiscover(page);
    const card = pickCard(page);
    await expect(card.locator(".discover-pick-name")).toHaveText("Balanced bowl (ro)");
    await expect(card.locator(".discover-pick-meter").nth(0)).toContainText("650 din 1000 kcal rămase");
    await expect(card.getByRole("button", { name: "Vezi rețeta" })).toBeVisible();
    await expect(page.locator("#discover-recommended .progress-group-label")).toHaveText("Altele care se potrivesc acum");
    await expect(page.locator("#discover-recommended-strip .discover-card-meta").first()).toHaveText("Acoperă 45g din necesarul tău de proteine");
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /English/ }).click();
    await page.keyboard.press("Escape");
    await expect(card.locator(".discover-pick-name")).toHaveText("Balanced bowl");
    await expect(card.locator(".discover-pick-meter").nth(0)).toContainText("650 of 1000 kcal left");
    await expect(railNames(page).first()).toHaveText("Salmon plate");
  });
});

// ---------------------------------------------------------------------------
// The cooked counter, the rotation and the weekly challenge.
// ---------------------------------------------------------------------------
function rotationEntry(recipe_id: string, times_cooked: number): Schemas["DiscoverRotationEntry"] {
  return { recipe_id, times_cooked, last_cooked_at: new Date().toISOString() };
}
const rotationCards = (page: Page) => page.locator("#discover-rotation-strip .discover-card");
const challengeCard = (page: Page) => page.locator("#discover-challenge .discover-challenge-card");

test.describe("Discover → cooked counter, rotation and weekly challenge", () => {
  test("asked for at the boot warm-up; nothing cooked yet: no counter and no rotation", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.activity = { total_recipes: 50, cooked_count: 0, rotation: [] };
    await openApp(page);
    // The tab is warmed at boot, so it opens with them already there.
    await expect.poll(() => [requestsTo(api, "/discover/activity").length, requestsTo(api, "/discover/challenge").length]).toEqual([1, 1]);
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect(challengeCard(page)).toBeVisible();
    await expect(shelves(page)).toHaveCount(3);
    await expect(page.locator("#discover-cooked")).toHaveAttribute("hidden", "");
    await expect(page.locator("#discover-rotation")).toHaveAttribute("hidden", "");
    expect(requestsTo(api, "/discover/activity")).toHaveLength(1);
  });

  test("the counter and the rotation: cooked recipes in the server's order, unknown ones skipped", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.activity = { total_recipes: 50, cooked_count: 3, rotation: [rotationEntry("tocana", 4), rotationEntry("gone", 9), rotationEntry("sarmale", 2)] };
    await openDiscover(page);
    await expect(page.locator("#discover-cooked")).toBeVisible();
    await expect(page.locator("#discover-cooked .discover-cooked-label")).toHaveText("Recipes cooked");
    await expect(page.locator("#discover-cooked-count")).toHaveText("3 of 50");
    expect(await page.locator("#discover-cooked-fill").evaluate((el) => (el as HTMLElement).style.transform)).toBe("scaleX(0.06)");
    await expect(page.locator("#discover-rotation .progress-group-label")).toHaveText("Your rotation");
    await expect(rotationCards(page).locator(".discover-card-name")).toHaveText(["Tocană", "Sarmale"]);
    await expect(rotationCards(page).locator(".discover-card-meta")).toHaveText(["Cooked 4×", "Cooked 2×"]);
    await expect(rotationCards(page).locator(".discover-card-badge")).toHaveText(["380 kcal", "420 kcal"]);
    await expect(rotationCards(page).first()).toHaveAttribute("aria-label", "Log Tocană again");
  });

  test("a rotation tap logs one serving again, with no sheet, and the counter and challenge refresh", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.activity = { total_recipes: 50, cooked_count: 1, rotation: [rotationEntry("sarmale", 2)] };
    await openDiscover(page);
    await expect(challengeCard(page).locator(".discover-challenge-progress")).toHaveText("0 / 1");
    await recordToasts(page);
    api.activity = { total_recipes: 50, cooked_count: 1, rotation: [rotationEntry("sarmale", 3)] };
    api.challenge = { ...api.challenge, progress: 1, completed: true };
    await page.getByRole("button", { name: "Log Sarmale again" }).click();
    await expect.poll(() => toastsShown(page)).toContain("Logged again — nice rotation.");
    await expect(page.locator("#recipe-detail-sheet")).toBeHidden();
    expect(api.writes.filter((w) => w.key === "POST /meals").map((w) => w.body)).toEqual([
      { name: "Sarmale", weight_g: 300, calories: 420, protein: 24, carbs: 30, fats: 22, fiber: 4 },
    ]);
    expect(api.writes.filter((w) => w.key === "POST /meals/:id/log").map((w) => w.body)).toEqual([{ meal: "meal-1", discover_recipe_id: "sarmale" }]);
    await expect(rotationCards(page).locator(".discover-card-meta")).toHaveText(["Cooked 3×"]);
    await expect(challengeCard(page).locator(".discover-challenge-progress")).toHaveText("1 / 1");
    await expect(challengeCard(page)).toHaveClass(/is-complete/);
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await expect(page.locator("#log-list")).toContainText("Sarmale");
  });

  test("while a re-log is on its way the card says so, and a second tap logs nothing", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.activity = { total_recipes: 50, cooked_count: 1, rotation: [rotationEntry("sarmale", 2)] };
    await openDiscover(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let saves = 0;
    await page.route("**/meals", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      saves++;
      await held;
      await route.fallback();
    });
    const card = page.getByRole("button", { name: "Log Sarmale again" });
    await card.evaluate((el) => {
      (el as HTMLElement).click();
      (el as HTMLElement).click();
    });
    await expect(card).toHaveClass(/is-logging/);
    await card.click({ force: true });
    release();
    await expect(card).not.toHaveClass(/is-logging/);
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /meals/:id/log").length).toBe(1);
    await page.waitForTimeout(300);
    expect(saves).toBe(1);
    expect(api.writes.filter((w) => w.key === "POST /meals/:id/log")).toHaveLength(1);
  });

  test("a failed re-log says so and leaves the card usable", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.activity = { total_recipes: 50, cooked_count: 1, rotation: [rotationEntry("sarmale", 2)] };
    api.failing.add("POST /meals");
    await openDiscover(page);
    await recordToasts(page);
    const card = page.getByRole("button", { name: "Log Sarmale again" });
    await card.click();
    await expect.poll(() => toastsShown(page)).toHaveLength(1);
    await expect(card).not.toHaveClass(/is-logging/);
    api.failing.delete("POST /meals");
    await card.click();
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /meals/:id/log").length).toBe(1);
  });

  test("the activity and the challenge are asked for once a session; a failure stays quiet and the next visit retries", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.failing.add("GET /discover/activity");
    api.failing.add("GET /discover/challenge");
    api.activity = { total_recipes: 50, cooked_count: 2, rotation: [] };
    await openApp(page);
    await recordToasts(page);
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect.poll(() => requestsTo(api, "/discover/challenge").length).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(400);
    await expect(page.locator("#discover-cooked")).toHaveAttribute("hidden", "");
    await expect(page.locator("#discover-challenge")).toHaveAttribute("hidden", "");
    expect(await toastsShown(page)).toEqual([]);
    api.failing.delete("GET /discover/activity");
    api.failing.delete("GET /discover/challenge");
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect(page.locator("#discover-cooked-count")).toHaveText("2 of 50");
    await expect(challengeCard(page)).toBeVisible();
    const asked = [requestsTo(api, "/discover/activity").length, requestsTo(api, "/discover/challenge").length];
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator('.nav-btn[data-view="discover"]').click();
    await page.waitForTimeout(300);
    expect([requestsTo(api, "/discover/activity").length, requestsTo(api, "/discover/challenge").length]).toEqual(asked);
  });

  test("the challenge card: its copy, its bar, and no badge count before the first", async ({ page, api }) => {
    api.challenge = { ...api.challenge, title: "Three cooks", description: "Cook three Discover recipes.", progress: 2, target: 3 };
    await openDiscover(page);
    const card = challengeCard(page);
    await expect(card.locator(".discover-challenge-eyebrow")).toHaveText("This week's challenge");
    await expect(card.locator(".discover-challenge-title")).toHaveText("Three cooks");
    await expect(card.locator(".discover-challenge-desc")).toHaveText("Cook three Discover recipes.");
    await expect(card.locator(".discover-challenge-progress")).toHaveText("2 / 3");
    await expect(card.locator(".discover-challenge-status")).toHaveText("");
    await expect(card).not.toHaveClass(/is-complete/);
    await expect(card.locator(".discover-challenge-badges")).toHaveCount(0);
    expect(await card.locator(".discover-challenge-fill").evaluate((el) => (el as HTMLElement).style.transform)).toBe("scaleX(0.666667)");
  });

  test("past the target the count stops at it; complete says whether Ollie's heart has arrived, and stays full", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.challenge = { ...api.challenge, progress: 5, target: 3, earned_badge_count: 2 };
    await openDiscover(page);
    const card = challengeCard(page);
    await expect(card.locator(".discover-challenge-progress")).toHaveText("3 / 3");
    expect(await card.locator(".discover-challenge-fill").evaluate((el) => (el as HTMLElement).style.transform)).toBe("scaleX(1)");
    await expect(card.locator(".discover-challenge-badges")).toHaveText("🏅 2");
    await expect(card.locator(".discover-challenge-badges")).toHaveAttribute("title", "2 challenge badges earned");

    // Completed, then a cook deleted: the bar does not half-empty.
    api.challenge = { ...api.challenge, progress: 1, target: 3, completed: true, heart_awarded: false };
    await shelf(page, "bunicas-kitchen").locator(".discover-card").first().click();
    await recipeSheet(page).getByRole("button", { name: "Log this" }).click();
    await expect(card).toHaveClass(/is-complete/);
    await expect(card.locator(".discover-challenge-progress")).toHaveText("3 / 3");
    await expect(card.locator(".discover-challenge-status")).toHaveText("Complete! Ollie's heart is on the way 💛");
    expect(await card.locator(".discover-challenge-fill").evaluate((el) => (el as HTMLElement).style.transform)).toBe("scaleX(1)");

    api.challenge = { ...api.challenge, heart_awarded: true };
    await shelf(page, "bunicas-kitchen").locator(".discover-card").first().click();
    await recipeSheet(page).getByRole("button", { name: "Log this" }).click();
    await expect(card.locator(".discover-challenge-status")).toHaveText("Done — Ollie got a heart back 💛");
  });

  test("signing out takes the counter, the rotation, the challenge and the pick with it", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.activity = { total_recipes: 50, cooked_count: 1, rotation: [rotationEntry("sarmale", 2)] };
    await openDiscover(page);
    await expect(page.locator("#discover-cooked")).toBeVisible();
    await expect(rotationCards(page)).toHaveCount(1);
    await expect(challengeCard(page)).toBeVisible();
    await expect(pickCard(page)).toBeVisible();
    await page.locator("#settings-btn").click();
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    // The view is still mounted behind the login screen: each part must be
    // emptied itself, not merely covered.
    await expect(page.locator("#discover-cooked")).toHaveAttribute("hidden", "");
    await expect(page.locator("#discover-rotation")).toHaveAttribute("hidden", "");
    await expect(rotationCards(page)).toHaveCount(0);
    await expect(page.locator("#discover-challenge")).toHaveAttribute("hidden", "");
    await expect(page.locator("#discover-pick")).toHaveAttribute("hidden", "");
    await expect(pickCard(page)).toHaveCount(0);
  });
});

test.describe("Discover → activity and challenge in Romanian", () => {
  test.use({ lang: "ro" });
  test("the counter, the rotation and the challenge speak Romanian; a switch asks for the challenge again", async ({ page, api }) => {
    api.recipes = CATALOG;
    api.activity = { total_recipes: 50, cooked_count: 3, rotation: [rotationEntry("sarmale", 2)] };
    await openDiscover(page);
    await expect(page.locator("#discover-cooked .discover-cooked-label")).toHaveText("Rețete gătite");
    await expect(page.locator("#discover-cooked-count")).toHaveText("3 din 50");
    await expect(page.locator("#discover-rotation .progress-group-label")).toHaveText("Rotația ta");
    await expect(rotationCards(page).locator(".discover-card-meta")).toHaveText(["Gătită de 2×"]);
    await expect(rotationCards(page).first()).toHaveAttribute("aria-label", "Înregistrează din nou Sarmale (ro)");
    await expect(challengeCard(page).locator(".discover-challenge-eyebrow")).toHaveText("Provocarea săptămânii");
    await expect(challengeCard(page).locator(".discover-challenge-title")).toHaveText("Cook something new (ro)");
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /English/ }).click();
    await page.keyboard.press("Escape");
    await expect(challengeCard(page).locator(".discover-challenge-title")).toHaveText("Cook something new");
    await expect(page.locator("#discover-cooked-count")).toHaveText("3 of 50");
    expect(requestsTo(api, "/discover/challenge")).toEqual(["GET /discover/challenge?language=ro", "GET /discover/challenge?language=en"]);
  });
});

// ---------------------------------------------------------------------------
// Cook mode, the type tabs and the media warm-up.
// ---------------------------------------------------------------------------
const PASTA_BAKE = recipe("pasta-bake", "Pasta bake", {
  tags: ["romanian"],
  calories: 600,
  protein: 30,
  carbs: 70,
  fats: 20,
  servings: 2,
  weight_g: 400,
  ingredients: ["400 g pasta", "2-3 cloves garlic", "1/2 cup cream", "salt to taste"],
  instructions: ["Boil the pasta.", "Simmer the sauce for 2 minutes.", "Bake 1.5 hours until golden."],
});

const cookSheet = (page: Page) => page.locator("#cook-mode-sheet");
const cookNext = (page: Page) => page.locator("#cook-mode-next");
const cookPrev = (page: Page) => page.locator("#cook-mode-prev");
const cookChips = (page: Page) => page.locator("#cook-mode-stage .cook-macro");

/** Records screen wake lock requests and releases. `delay` holds each
 *  request's answer that long. */
async function stubWakeLock(page: Page, delay = 0) {
  await page.addInitScript((ms) => {
    const w = window as unknown as { __wake: { requests: number; releases: number; sentinels: { released: boolean }[] } };
    w.__wake = { requests: 0, releases: 0, sentinels: [] };
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          w.__wake.requests++;
          if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
          const sentinel = {
            released: false,
            release: async () => {
              sentinel.released = true;
              w.__wake.releases++;
            },
          };
          w.__wake.sentinels.push(sentinel);
          return sentinel;
        },
      },
    });
  }, delay);
}
const wake = (page: Page) =>
  page.evaluate(() => {
    const w = (window as unknown as { __wake: { requests: number; releases: number; sentinels: { released: boolean }[] } }).__wake;
    return { requests: w.requests, releases: w.releases, held: w.sentinels.filter((s) => !s.released).length };
  });

async function openCook(page: Page, api: MockApi, recipes = [SARMALE, PASTA_BAKE], name = "Pasta bake") {
  api.recipes = recipes;
  await openDiscover(page);
  await page.locator("#discover-recipes-search").fill(name.split(" ")[0] as string);
  await recipeCards(page).filter({ hasText: name }).click();
  await page.getByRole("dialog", { name }).getByRole("button", { name: "Start cooking" }).click();
  await expect(cookSheet(page)).toBeVisible();
}

test.describe("Discover → cook mode", () => {
  test("on a computer it comes in a window", async ({ page, api }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openCook(page, api);
    expect(await cookSheet(page).locator("> .sheet").evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight])).toEqual([480, 752]);
  });

  test("get ready: the portion scales the macros per serving and the ingredients per batch", async ({ page, api }) => {
    await openCook(page, api);
    await expect(page.getByRole("dialog", { name: "Pasta bake" })).toBeVisible();
    await expect(page.locator("#cook-mode-name")).toHaveText("Pasta bake");
    await expect(page.locator("#cook-mode-progress")).toHaveText("Get everything ready");
    await expect(page.locator("#cook-mode-bar")).toHaveAttribute("style", "transform: scaleX(0);");
    await expect(page.locator("#cook-mode-stage .cook-kicker")).toHaveText("Get everything ready");
    await expect(cookPrev(page)).toHaveAttribute("hidden", "");
    await expect(cookNext(page)).toHaveText("Start cooking");
    await expect(page.locator(".cook-portion-opt")).toHaveText(["½", "1", "2", "3", "4"]);
    await expect(page.locator(".cook-portion-opt.is-active")).toHaveText("1");
    await expect(page.locator(".cook-portion-opt", { hasText: "1" })).toHaveAttribute("aria-pressed", "true");
    await expect(cookChips(page)).toHaveText(["600Calories", "30gProtein", "70gC", "20gF"]);
    // The recipe makes two servings: one is half the batch.
    await expect(page.locator(".cook-ingredients li")).toHaveText(["200 g pasta", "1-1½ cloves garlic", "¼ cup cream", "salt to taste"]);

    await page.locator(".cook-portion-opt", { hasText: "3" }).click();
    await expect(page.locator(".cook-portion-opt.is-active")).toHaveText("3");
    await expect(page.locator(".cook-portion-opt", { hasText: "1" })).toHaveAttribute("aria-pressed", "false");
    await expect(cookChips(page)).toHaveText(["1800Calories", "90gProtein", "210gC", "60gF"]);
    await expect(page.locator(".cook-ingredients li")).toHaveText(["600 g pasta", "3-4½ cloves garlic", "¾ cup cream", "salt to taste"]);

    await page.locator(".cook-portion-opt", { hasText: "½" }).click();
    await expect(cookChips(page)).toHaveText(["300Calories", "15gProtein", "35gC", "10gF"]);
    await expect(page.locator(".cook-ingredients li").first()).toHaveText("100 g pasta");
  });

  test("a one-serving recipe's ingredients are shown exactly as written", async ({ page, api }) => {
    await openCook(page, api, [SARMALE, PASTA_BAKE], "Sarmale");
    await expect(page.locator(".cook-ingredients li")).toHaveText(["500 g minced pork", "1 sour cabbage"]);
    await page.locator(".cook-portion-opt", { hasText: "2" }).click();
    await expect(page.locator(".cook-ingredients li")).toHaveText(["1000 g minced pork", "2 sour cabbage"]);
    await expect(cookChips(page)).toHaveText(["840Calories", "48gProtein", "60gC", "44gF"]);
  });

  test("steps one at a time: counter, bar, Back and Next, then Finish and the done panel", async ({ page, api }) => {
    await openCook(page, api);
    await cookNext(page).click();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Step 1 of 3");
    await expect(page.locator("#cook-mode-bar")).toHaveAttribute("style", "transform: scaleX(0.25);");
    await expect(page.locator(".cook-step-num")).toHaveText("1");
    await expect(page.locator(".cook-step-text")).toHaveText("Boil the pasta.");
    await expect(page.locator("#cook-timer")).toHaveCount(0);
    await expect(cookPrev(page)).not.toHaveAttribute("hidden", "");
    await expect(cookPrev(page)).toHaveText("Back");
    await expect(cookNext(page)).toHaveText("Next");

    await cookPrev(page).click();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Get everything ready");
    await expect(cookPrev(page)).toHaveAttribute("hidden", "");

    await cookNext(page).click();
    await cookNext(page).click();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Step 2 of 3");
    await expect(page.locator("#cook-timer-label")).toHaveText("Start 2:00 timer");
    await cookNext(page).click();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Step 3 of 3");
    await expect(page.locator("#cook-mode-bar")).toHaveAttribute("style", "transform: scaleX(0.75);");
    await expect(page.locator("#cook-timer-label")).toHaveText("Start 1:30:00 timer");
    await expect(cookNext(page)).toHaveText("Finish");

    await cookNext(page).click();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Done");
    await expect(page.locator("#cook-mode-bar")).toHaveAttribute("style", "transform: scaleX(1);");
    await expect(page.locator("#cook-mode-nav")).toHaveAttribute("hidden", "");
    await expect(page.locator(".cook-finish-title")).toHaveText("Nicely done");
    await expect(page.locator(".cook-finish-sub")).toHaveText("Log it and it's counted for today.");
    await expect(cookChips(page)).toHaveText(["600Calories", "30gProtein", "70gC", "20gF"]);
    await expect(page.locator("#cook-mode-log")).toHaveText("Log 1 serving");
  });

  test("a new step starts scrolled to its top", async ({ page, api }) => {
    const essay = "Stir slowly and keep tasting as it thickens. ".repeat(80);
    const long = recipe("long", "Long stew", { ingredients: ["1 pot"], instructions: [`One. ${essay}`, `Two. ${essay}`] });
    await openCook(page, api, [long, PASTA_BAKE], "Long stew");
    const stage = page.locator("#cook-mode-stage");
    await cookNext(page).click();
    await expect(page.locator(".cook-step-text")).toContainText("One.");
    // Two long steps: the second could keep the first's scroll, so starting
    // at its top is the code's doing, not the page getting shorter.
    await stage.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    expect(await stage.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await cookNext(page).click();
    await expect(page.locator(".cook-step-text")).toContainText("Two.");
    expect(await stage.evaluate((el) => el.scrollTop)).toBe(0);
  });

  test("the timer counts down, pauses, resumes, goes off with a buzz, restarts, and belongs to its step", async ({ page, api }) => {
    await page.clock.install();
    await page.addInitScript(() => {
      const w = window as unknown as { __buzz: unknown[] };
      w.__buzz = [];
      Object.defineProperty(navigator, "vibrate", {
        configurable: true,
        value: (pattern: unknown) => {
          w.__buzz.push(pattern);
          return true;
        },
      });
    });
    await openCook(page, api);
    await cookNext(page).click();
    await cookNext(page).click();
    const timer = page.locator("#cook-timer");
    const label = page.locator("#cook-timer-label");
    await expect(label).toHaveText("Start 2:00 timer");
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);

    await page.locator("#cook-timer-btn").click();
    await expect(label).toHaveText("2:00");
    await expect(timer).toHaveClass("cook-timer is-running");
    await page.clock.runFor(1000);
    await expect(label).toHaveText("1:59");
    await page.clock.runFor(9000);
    await expect(label).toHaveText("1:50");

    await page.locator("#cook-timer-btn").click();
    await expect(label).toHaveText("Resume (1:50 left)");
    await expect(timer).toHaveClass("cook-timer");
    await page.clock.runFor(5000);
    await expect(label).toHaveText("Resume (1:50 left)");

    await page.locator("#cook-timer-btn").click();
    await expect(label).toHaveText("1:50");
    await page.clock.runFor(110_000);
    await expect(label).toHaveText("Time's up");
    await expect(timer).toHaveClass("cook-timer is-done");
    expect(await page.evaluate(() => (window as unknown as { __buzz: unknown[] }).__buzz)).toEqual([[200, 100, 200, 100, 200]]);
    await page.clock.runFor(5000);
    await expect(label).toHaveText("Time's up");

    // Again from the full time.
    await page.locator("#cook-timer-btn").click();
    await expect(label).toHaveText("2:00");
    await expect(timer).toHaveClass("cook-timer is-running");
    await page.clock.runFor(3000);
    await expect(label).toHaveText("1:57");

    // A step change ends it; back on the step, it starts over.
    await cookNext(page).click();
    await expect(label).toHaveText("Start 1:30:00 timer");
    await cookPrev(page).click();
    await expect(label).toHaveText("Start 2:00 timer");
    await page.clock.runFor(5000);
    await expect(label).toHaveText("Start 2:00 timer");
    expect(await page.evaluate(() => (window as unknown as { __buzz: unknown[] }).__buzz)).toHaveLength(1);
  });

  test("closing stops the timer; reopening starts over from the ingredients at one serving", async ({ page, api }) => {
    await page.clock.install();
    await openCook(page, api);
    await page.locator(".cook-portion-opt", { hasText: "2" }).click();
    await cookNext(page).click();
    await cookNext(page).click();
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    await page.locator("#cook-timer-btn").click();
    await page.clock.runFor(2000);
    await expect(page.locator("#cook-timer-label")).toHaveText("1:58");
    await page.getByRole("button", { name: "Close cook mode" }).click();
    await expect(cookSheet(page)).toBeHidden();
    await expect(page.locator("#cook-timer-label")).toHaveText("1:58");
    await page.clock.runFor(10_000);
    await expect(page.locator("#cook-timer-label")).toHaveText("1:58");
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);

    await recipeCards(page).filter({ hasText: "Pasta bake" }).click();
    await page.getByRole("dialog", { name: "Pasta bake" }).getByRole("button", { name: "Start cooking" }).click();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Get everything ready");
    await expect(page.locator(".cook-portion-opt.is-active")).toHaveText("1");
    await cookNext(page).click();
    await cookNext(page).click();
    await expect(page.locator("#cook-timer-label")).toHaveText("Start 2:00 timer");
  });

  test("the screen stays awake while it is open, whichever way it closes, and again after the page comes back", async ({ page, api }) => {
    await stubWakeLock(page);
    await openCook(page, api);
    await expect.poll(() => wake(page)).toEqual({ requests: 1, releases: 0, held: 1 });

    // The browser drops the lock when the page is hidden; it is asked for
    // again when the page is visible.
    await page.evaluate(() => {
      const w = window as unknown as { __wake: { sentinels: { released: boolean }[] } };
      for (const s of w.__wake.sentinels) s.released = true;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => wake(page)).toEqual({ requests: 2, releases: 0, held: 1 });
    // Still held: a visibility change asks for nothing more.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(100);
    expect((await wake(page)).requests).toBe(2);

    await page.getByRole("button", { name: "Close cook mode" }).click();
    await expect.poll(() => wake(page)).toEqual({ requests: 2, releases: 1, held: 0 });
    // Closed: the page coming back asks for nothing.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(100);
    expect((await wake(page)).requests).toBe(2);

    // Escape.
    await recipeCards(page).filter({ hasText: "Pasta bake" }).click();
    await page.getByRole("dialog", { name: "Pasta bake" }).getByRole("button", { name: "Start cooking" }).click();
    await expect.poll(() => wake(page)).toEqual({ requests: 3, releases: 1, held: 1 });
    await page.keyboard.press("Escape");
    await expect(cookSheet(page)).toBeHidden();
    await expect.poll(() => wake(page)).toEqual({ requests: 3, releases: 2, held: 0 });

    // The done panel's Close.
    await recipeCards(page).filter({ hasText: "Pasta bake" }).click();
    await page.getByRole("dialog", { name: "Pasta bake" }).getByRole("button", { name: "Start cooking" }).click();
    for (let i = 0; i < 4; i++) await cookNext(page).click();
    await page.locator(".cook-finish-close").click();
    await expect(cookSheet(page)).toBeHidden();
    await expect.poll(() => wake(page)).toEqual({ requests: 4, releases: 3, held: 0 });
  });

  test("the system Back closes cook mode, not the recipe underneath it", async ({ page, api }) => {
    await stubWakeLock(page);
    await openCook(page, api);
    await page.goBack();
    await expect(cookSheet(page)).toBeHidden();
    await expect(page.getByRole("dialog", { name: "Pasta bake" })).toBeHidden();
    await expect(page.locator("#view-discover")).toBeVisible();
    await expect.poll(() => wake(page)).toEqual({ requests: 1, releases: 1, held: 0 });
  });

  test("a lock granted after cook mode closed is handed straight back", async ({ page, api }) => {
    await stubWakeLock(page, 400);
    await openCook(page, api);
    await page.getByRole("button", { name: "Close cook mode" }).click();
    await expect(cookSheet(page)).toBeHidden();
    await expect.poll(() => wake(page)).toEqual({ requests: 1, releases: 1, held: 0 });
  });

  test("without a wake lock it still works", async ({ page, api }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "wakeLock", { configurable: true, value: undefined }));
    await openCook(page, api);
    await cookNext(page).click();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Step 1 of 3");
  });

  test("the done panel logs the portion cooked as this recipe's cook, then closes", async ({ page, api }) => {
    await openCook(page, api);
    await page.locator(".cook-portion-opt", { hasText: "2" }).click();
    for (let i = 0; i < 4; i++) await cookNext(page).click();
    const log = page.locator("#cook-mode-log");
    await expect(log).toHaveText("Log 2 serving");
    const activityBefore = requestsTo(api, "/discover/activity").length;
    await log.click();
    await expect(page.locator("#toast-message")).toHaveText("Logged! Also saved to your favorites.");
    await expect(cookSheet(page)).toBeHidden();
    expect(api.writes.filter((w) => w.key === "POST /meals").map((w) => w.body)).toEqual([
      { name: "Pasta bake", weight_g: 800, calories: 1200, protein: 60, carbs: 140, fats: 40, fiber: 10 },
    ]);
    expect(api.writes.filter((w) => w.key === "POST /meals/:id/log").map((w) => w.body)).toEqual([{ meal: "meal-1", discover_recipe_id: "pasta-bake" }]);
    await expect.poll(() => requestsTo(api, "/discover/activity").length).toBeGreaterThan(activityBefore);
  });

  test("half a serving logs as ½", async ({ page, api }) => {
    await openCook(page, api);
    await page.locator(".cook-portion-opt", { hasText: "½" }).click();
    for (let i = 0; i < 4; i++) await cookNext(page).click();
    await expect(page.locator("#cook-mode-log")).toHaveText("Log ½ serving");
  });

  test("while logging the button says so and a second tap logs nothing more; a failure keeps cook mode open", async ({ page, api }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/meals$/, async (route) => {
      await held;
      await route.fallback();
    });
    api.failing.add("POST /meals");
    await openCook(page, api);
    for (let i = 0; i < 4; i++) await cookNext(page).click();
    const log = page.locator("#cook-mode-log");
    // Two taps in one frame, before React has re-rendered the button.
    await log.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(log).toHaveText("Logging…");
    await expect(log).toBeDisabled();
    await log.click({ force: true });
    release();
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(cookSheet(page)).toBeVisible();
    await expect(log).toBeEnabled();
    await expect(log).toHaveText("Log 1 serving");
    expect(api.writes.filter((w) => w.key === "POST /meals")).toHaveLength(0);
    expect(api.calls.filter((c) => c === "POST /meals")).toHaveLength(1);

    api.failing.delete("POST /meals");
    await log.click();
    await expect(cookSheet(page)).toBeHidden();
    expect(api.writes.filter((w) => w.key === "POST /meals")).toHaveLength(1);
  });

  test("sign-out closes it and lets the screen sleep", async ({ page, api }) => {
    await stubWakeLock(page);
    await openCook(page, api);
    await expect.poll(() => wake(page)).toEqual({ requests: 1, releases: 0, held: 1 });
    // Sign-out from elsewhere (another tab, an expired session) while it is
    // open: reached here through the Settings sheet underneath.
    await page.evaluate(() => (document.getElementById("settings-btn") as HTMLButtonElement).click());
    await page.locator("#logout-btn").evaluate((button: HTMLButtonElement) => button.click());
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(cookSheet(page)).toBeHidden();
    await expect.poll(() => wake(page)).toEqual({ requests: 1, releases: 1, held: 0 });
  });
});

test.describe("Discover → cook mode in Romanian", () => {
  test.use({ lang: "ro" });
  test("every panel speaks Romanian", async ({ page, api }) => {
    api.recipes = [PASTA_BAKE];
    await openDiscover(page);
    await page.locator("#discover-pick .discover-pick-card").click();
    await page.getByRole("dialog", { name: "Pasta bake" }).getByRole("button", { name: "Începe gătitul" }).click();
    await expect(page.getByRole("button", { name: "Închide modul de gătit" })).toBeVisible();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Pregătește tot");
    await expect(page.locator(".cook-portion-label")).toHaveText("Porția ta");
    await expect(page.locator(".cook-amounts-note")).toHaveText("Cantitățile sunt ajustate la porția de mai sus.");
    await expect(cookChips(page)).toHaveText(["600Calorii", "30gProteine", "70gC", "20gG"]);
    await expect(cookNext(page)).toHaveText("Începe");
    await cookNext(page).click();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Pasul 1 din 3");
    await expect(cookPrev(page)).toHaveText("Înapoi");
    await expect(cookNext(page)).toHaveText("Următorul");
    await cookNext(page).click();
    await expect(page.locator("#cook-timer-label")).toHaveText("Pornește cronometrul de 2:00");
    await cookNext(page).click();
    await expect(cookNext(page)).toHaveText("Finalizează");
    await cookNext(page).click();
    await expect(page.locator("#cook-mode-progress")).toHaveText("Gata");
    await expect(page.locator(".cook-finish-title")).toHaveText("Bravo");
    await expect(page.locator("#cook-mode-log")).toHaveText("Înregistrează 1 porție");
    await expect(page.locator(".cook-finish-close")).toHaveText("Închide");
  });
});

test.describe("Discover → the type tabs", () => {
  test("one panel at a time, as a tab list: selection, panels labelled by their tab, arrow keys", async ({ page, api }) => {
    api.recipes = CATALOG;
    await openDiscover(page);
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveText(["Recipes", "Workouts", "Products"]);
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Recipes");
    await expect(page.locator("#discover-type-tabs .pill-tab.active")).toHaveText("Recipes");
    await expect(page.getByRole("tabpanel", { name: "Recipes" })).toBeVisible();
    await expect(page.locator("#discover-panel-workouts")).toHaveAttribute("hidden", "");
    await expect(page.locator("#discover-panel-products")).toHaveAttribute("hidden", "");

    await page.getByRole("tab", { name: "Products" }).click();
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Products");
    await expect(page.locator("#discover-type-tabs .pill-tab.active")).toHaveText("Products");
    await expect(page.getByRole("tabpanel", { name: "Products" })).toBeVisible();
    await expect(page.locator("#discover-panel-recipes")).toHaveAttribute("hidden", "");

    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Recipes");
    await expect(page.getByRole("tab", { name: "Recipes" })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Products");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Workouts");
    await expect(page.locator("#discover-panel-workouts")).not.toHaveAttribute("hidden", "");
    await page.keyboard.press("Home");
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Recipes");
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Products");
    await expect(page.getByRole("tab", { name: "Products" })).toBeFocused();
    // Only the selected tab is in the Tab order.
    await expect(page.getByRole("tab", { name: "Products" })).toHaveAttribute("tabindex", "0");
    await expect(page.getByRole("tab", { name: "Recipes" })).toHaveAttribute("tabindex", "-1");
    // Other keys do nothing.
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Products");
  });
});

test.describe("Discover → media warm-up", () => {
  test("once a service worker controls the page, the popular exercises' card thumbnails are handed to it", async ({ page, api }) => {
    api.exercises = [
      { ...BENCH, image_url: "https://commons.wikimedia.org/wiki/Special:FilePath/Bench.jpg" },
      { ...BENCH, id: 2, name: "Plank", image_url: null },
      { ...BENCH, id: 3, name: "Row", image_url: "https://example.test/row.png" },
    ];
    await page.addInitScript(() => {
      const w = window as unknown as { __warm: unknown[] };
      w.__warm = [];
      const controller = { postMessage: (message: unknown) => w.__warm.push(message) };
      Object.defineProperty(navigator.serviceWorker, "controller", { configurable: true, get: () => controller });
      Object.defineProperty(navigator.serviceWorker, "ready", { configurable: true, get: () => Promise.resolve({}) });
    });
    await openApp(page);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __warm: unknown[] }).__warm)).toEqual([
      {
        type: "ironlog:warm-media-cache",
        urls: ["https://commons.wikimedia.org/wiki/Special:FilePath/Bench.jpg?width=480", "https://example.test/row.png"],
      },
    ]);
    expect(requestsTo(api, "/discover/exercises/search")).toEqual(["GET /discover/exercises/search"]);
  });

  test("with no controlling worker it asks for nothing", async ({ page, api }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator.serviceWorker, "controller", { configurable: true, get: () => null });
      Object.defineProperty(navigator.serviceWorker, "ready", { configurable: true, get: () => Promise.resolve({}) });
    });
    api.recipes = CATALOG;
    await openDiscover(page);
    await expect(shelves(page).first()).toBeVisible();
    expect(requestsTo(api, "/discover/exercises/search")).toEqual([]);
  });
});
