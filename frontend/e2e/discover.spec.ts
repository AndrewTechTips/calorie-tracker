// The Discover tab, ported to React one part at a time (UPGRADE_PLAN.md Phase
// 3.3), end to end on the production build against the mocked API. Each test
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

// ---------------------------------------------------------------------------
// Phase 3.3a: the Workouts and Products panels and their detail sheets.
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
const planSheet = (page: Page) => page.getByRole("dialog", { name: "Push Pull Legs" });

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
    // Every toast shown is recorded: a retrying not.toHaveClass would only
    // wait for one to fade out and then pass.
    await page.evaluate(() => {
      const toast = document.getElementById("toast") as HTMLElement;
      const seen: string[] = [];
      (window as unknown as { __toasts: string[] }).__toasts = seen;
      new MutationObserver(() => {
        if (toast.classList.contains("show")) seen.push(toast.textContent?.trim() ?? "");
      }).observe(toast, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
    });
    await page.locator('.nav-btn[data-view="discover"]').click();
    await page.locator("#discover-type-tabs button", { hasText: "Workouts" }).click();
    await expect(planCards(page).locator(".discover-card-name")).toHaveText("Push Pull Legs");
    await expect.poll(() => requestsTo(api, "/discover/workout-plans")).toHaveLength(2);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts)).toEqual([]);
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
    await expect(sheet.locator(".discover-plan-exercise-scheme")).toHaveText(["4 × 8-10", "3 × AMRAP", "4 × 10", "5 × 5"]);
    await expect(sheet.locator(".discover-plan-exercise-howto")).toHaveText(["Lower the bar to mid-chest."]);
    await expect(sheet.locator(".discover-detail-image-placeholder svg")).toBeVisible();
    // Escape closes it, and focus goes back to the card.
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(planCards(page)).toBeFocused();
  });

  test("+ on a plan exercise opens today's logger on it with the scheme's reps", async ({ page, api }) => {
    api.plans = [PUSH_PULL];
    await openDiscover(page, "Workouts");
    await planCards(page).click();
    await planSheet(page).getByRole("button", { name: "Log Bench Press" }).click();
    await expect(planSheet(page)).toBeHidden();
    await expect(page.locator("#workout-session-view")).toBeVisible();
    await expect(page.locator("#wd-current-exercise-name")).toHaveText("Bench Press");
    await expect(page.locator("#wd-set-reps")).toHaveValue("8");
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
  });

  test("a scheme with no number leaves the reps blank", async ({ page, api }) => {
    api.plans = [PUSH_PULL];
    await openDiscover(page, "Workouts");
    await planCards(page).click();
    await planSheet(page).getByRole("button", { name: "Log Overhead Press" }).click();
    await expect(page.locator("#wd-current-exercise-name")).toHaveText("Overhead Press");
    await expect(page.locator("#wd-set-reps")).toHaveValue("");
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
    await expect(page.locator("#wd-current-exercise-name")).toHaveText("Back Squat");
    await page.locator("#wd-set-weight").fill("100");
    await page.locator("#wd-set-reps").fill("5");
    await page.getByRole("button", { name: "+ Add set" }).click();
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
    await expect(page.locator("#wd-current-exercise-name")).toHaveText("Bench Press");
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
