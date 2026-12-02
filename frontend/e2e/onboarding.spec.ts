// The first-run onboarding and the First steps card (UPGRADE_PLAN.md 2.6a),
// end to end on the production build against the mocked API.
//
// OB_SHOTS=<dir> also saves a screenshot of every step, for reviewing the
// design by eye in each theme and language.
import type { Page } from "@playwright/test";
import { expect, horizontalOverflow, type MockApi, test } from "./fixtures";

const SHOTS = process.env.OB_SHOTS;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(1300); // let the step's one motion finish
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

function newAccount(api: MockApi) {
  api.targets.onboarding_completed_at = null;
  api.targets.days_logged = 0;
}

const dialog = (page: Page) => page.getByRole("dialog");
const ob = (page: Page) => page.locator(".ob");

async function answerEverything(page: Page) {
  await page.getByRole("button", { name: "Let's set it up" }).click();
  await ob(page).getByRole("radio", { name: /^Lose\ fat/ }).click();
  // A tap on a goal moves on by itself.
  await expect(page.getByRole("heading", { name: "A little about you" })).toBeVisible();
  await ob(page).getByRole("radio", { name: /^Male/ }).click();
  await ob(page).getByLabel("Age").fill("30");
  await ob(page).getByLabel("Height").fill("180");
  await ob(page).getByLabel("Weight").fill("80");
  await page.getByRole("button", { name: "Continue" }).click();
  await ob(page).getByRole("radio", { name: /^Active/ }).click();
  await page.getByRole("button", { name: "See my numbers" }).click();
}

test.describe("first-run onboarding", () => {
  test("an onboarded account never sees it", async ({ page, api }) => {
    await page.goto("/");
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator("#first-steps-root")).toBeEmpty();
    expect(api.calls).not.toContain("POST /targets/onboarding-complete");
  });

  test("a new account answers, sees its numbers and they are saved", async ({ page, api, consoleErrors }) => {
    newAccount(api);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Hi, I'm Ollie." })).toBeVisible();
    await expect(page.locator("#app")).toHaveAttribute("inert", "");
    await shot(page, "1-hello");

    await page.getByRole("button", { name: "Let's set it up" }).click();
    await shot(page, "2-goal");
    await ob(page).getByRole("radio", { name: /^Lose\ fat/ }).click();
    await expect(page.getByRole("heading", { name: "A little about you" })).toBeVisible();
    await expect(page.getByRole("img", { name: "1 of 6 answers" })).toBeVisible();

    // Out of range: told the range once the field is left.
    await ob(page).getByLabel("Age").fill("7");
    await ob(page).getByLabel("Height").focus();
    await expect(ob(page).getByText("Between 13 and 100")).toBeVisible();
    await ob(page).getByLabel("Age").fill("30");
    await expect(ob(page).getByText("Between 13 and 100")).toHaveCount(0);

    await ob(page).getByRole("radio", { name: /^Male/ }).click();
    await ob(page).getByLabel("Height").fill("180");
    await ob(page).getByLabel("Weight").fill("80");
    await expect(page.getByRole("img", { name: "5 of 6 answers" })).toBeVisible();
    await shot(page, "3-about");
    await page.getByRole("button", { name: "Continue" }).click();

    await ob(page).getByRole("radio", { name: /^Active/ }).click();
    // Mifflin-St Jeor 1780 kcal x 1.55, then 20% under: 2207.
    await expect(page.locator(".ob-ring-value")).toHaveText("2,207");
    await shot(page, "4-activity");
    await page.getByRole("button", { name: "See my numbers" }).click();

    await expect(page.getByRole("heading", { name: "Your day, in numbers" })).toBeVisible();
    await expect(page.getByRole("img", { name: "2,207 kcal a day: 176 g protein, 238 g carbs, 61 g fat" })).toBeVisible();
    await shot(page, "5-payoff");
    await page.getByRole("button", { name: "Start my day" }).click();

    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator("#app")).not.toHaveAttribute("inert", "");
    const saved = api.writes.find((w) => w.key === "PUT /targets")?.body as Record<string, unknown>;
    expect(saved).toMatchObject({
      daily_calories: 2207,
      daily_protein: 176,
      daily_carbs: 238,
      daily_fats: 61,
      goal_type: "cut",
      age: 30,
      height_cm: 180,
      biological_sex: "male",
      // "Active" is the moderate level (3-5 days a week).
      activity_level: "moderate",
      daily_water_ml: 2750,
      // Untouched fields ride along: PUT /targets is not a PATCH.
      locked_macro: null,
    });
    expect(api.writes.find((w) => w.key === "POST /weight")?.body).toEqual({ weight_kg: 80 });
    expect(api.calls).toContain("POST /targets/onboarding-complete");
    await expect(page.locator("#ring-wrap")).toContainText("2207");

    // The First steps card takes over on the dashboard.
    await expect(page.getByRole("heading", { name: "First steps" })).toBeVisible();
    await shot(page, "6-first-steps");
    expect(consoleErrors).toEqual([]);
  });

  test("a failed save keeps the numbers on screen with a retry", async ({ page, api }) => {
    newAccount(api);
    api.targetsWriteFails = true;
    await page.goto("/");
    await answerEverything(page);
    await page.getByRole("button", { name: "Start my day" }).click();
    await expect(page.getByRole("alert")).toHaveText("Couldn't save. Check your connection and try again.");
    await expect(dialog(page)).toBeVisible();
    expect(api.calls).not.toContain("POST /targets/onboarding-complete");

    api.targetsWriteFails = false;
    await page.getByRole("button", { name: "Start my day" }).click();
    await expect(dialog(page)).toHaveCount(0);
  });

  test("a reload resumes on the same step with the answers kept", async ({ page, api }) => {
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Let's set it up" }).click();
    await ob(page).getByRole("radio", { name: /^Build\ muscle/ }).click();
    await ob(page).getByLabel("Age").fill("41");
    await page.reload();
    await expect(page.getByRole("heading", { name: "A little about you" })).toBeVisible();
    await expect(ob(page).getByLabel("Age")).toHaveValue("41");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("radio", { name: /Build muscle/ })).toBeChecked();
  });

  test("keyboard: arrows choose a goal without skipping ahead", async ({ page, api }) => {
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Let's set it up" }).click();
    await page.getByRole("radio", { name: /Lose fat/ }).focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(700);
    await expect(page.getByRole("heading", { name: "What are you working toward?" })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Stay where I am/ })).toBeChecked();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "A little about you" })).toBeFocused();
  });

  test("a known calorie target skips the body questions", async ({ page, api }) => {
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Let's set it up" }).click();
    await ob(page).getByRole("radio", { name: /^Stay\ where\ I\ am/ }).click();
    await page.getByRole("button", { name: "I already know my calorie target" }).click();
    await ob(page).getByLabel("Calories a day").fill("2400");
    await page.getByRole("button", { name: "See my numbers" }).click();
    await expect(page.locator(".ob-ring-value")).toHaveText("2,400");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(ob(page).getByLabel("Calories a day")).toHaveValue("2400");
    await page.getByRole("button", { name: "See my numbers" }).click();
    await page.getByRole("button", { name: "Start my day" }).click();
    await expect(dialog(page)).toHaveCount(0);
    const saved = api.writes.find((w) => w.key === "PUT /targets")?.body as Record<string, unknown>;
    expect(saved.daily_calories).toBe(2400);
    // Nothing was asked about the body, so nothing about it is overwritten.
    expect(saved.age).toBeNull();
    expect(api.writes.some((w) => w.key === "POST /weight")).toBe(false);
  });

  test("skip leaves the targets alone and is not offered again", async ({ page, api }) => {
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Skip" }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(api.writes.some((w) => w.key === "PUT /targets")).toBe(false);
    expect(api.calls).toContain("POST /targets/onboarding-complete");
    await expect(page.getByRole("heading", { name: "First steps" })).toBeVisible();
    await page.reload();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(dialog(page)).toHaveCount(0);
  });

  test("an account with logs is never treated as new, even before the migration", async ({ page, api }) => {
    newAccount(api);
    api.targets.days_logged = 4;
    await page.goto("/");
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(dialog(page)).toHaveCount(0);
  });

  test("fits a 320 px phone at every step", async ({ page, api }) => {
    newAccount(api);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    // Measured once each step's slide-in has settled: a transform mid-flight
    // is not a layout that overflows.
    const overflow = () =>
      page.waitForTimeout(600).then(() => page.evaluate(() => {
        const root = document.querySelector(".ob");
        if (!root) return ["no .ob"];
        return [...root.querySelectorAll<HTMLElement>("*")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1);
          })
          .map((el) => el.className.toString());
      }));
    expect(await overflow()).toEqual([]);
    await shot(page, "320-1-hello");
    await page.getByRole("button", { name: "Let's set it up" }).click();
    await ob(page).getByRole("radio", { name: /^Lose\ fat/ }).click();
    await page.waitForTimeout(700);
    expect(await overflow()).toEqual([]);
    await shot(page, "320-3-about");
    await ob(page).getByRole("radio", { name: /^Female/ }).click();
    await ob(page).getByLabel("Age").fill("25");
    await ob(page).getByLabel("Height").fill("165");
    await ob(page).getByLabel("Weight").fill("60");
    await page.getByRole("button", { name: "Continue" }).click();
    await ob(page).getByRole("radio", { name: /^Athlete/ }).click();
    expect(await overflow()).toEqual([]);
    await shot(page, "320-4-activity");
    // The button stays reachable above the fold's end.
    await expect(page.getByRole("button", { name: "See my numbers" })).toBeInViewport();
    await page.getByRole("button", { name: "See my numbers" }).click();
    expect(await overflow()).toEqual([]);
    await shot(page, "320-5-payoff");
    expect(await horizontalOverflow(page)).toEqual([]);
  });
});

test.describe("first-run onboarding in Romanian", () => {
  test.use({ lang: "ro" });

  test("speaks Romanian throughout", async ({ page, api }) => {
    newAccount(api);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Salut, sunt Ollie." })).toBeVisible();
    await page.getByRole("button", { name: "Hai să începem" }).click();
    await ob(page).getByRole("radio", { name: /^Să\ slăbesc/ }).click();
    await expect(page.getByRole("heading", { name: "Câteva lucruri despre tine" })).toBeVisible();
    await ob(page).getByRole("radio", { name: /^Feminin/ }).click();
    await ob(page).getByLabel("Vârstă").fill("28");
    await ob(page).getByLabel("Înălțime").fill("168");
    await ob(page).getByLabel("Greutate").fill("64,5");
    await shot(page, "ro-3-about");
    await page.getByRole("button", { name: "Continuă" }).click();
    await ob(page).getByRole("radio", { name: /^Puțin\ activ/ }).click();
    await page.getByRole("button", { name: "Vezi cifrele mele" }).click();
    await expect(page.getByRole("heading", { name: "Ziua ta, în cifre" })).toBeVisible();
    await shot(page, "ro-5-payoff");
    await page.getByRole("button", { name: "Încep ziua" }).click();
    await expect(page.getByRole("heading", { name: "Primii pași" })).toBeVisible();
    expect(api.writes.find((w) => w.key === "POST /weight")?.body).toEqual({ weight_kg: 64.5 });
  });
});

test.describe("first steps", () => {
  test("ticks off from the user's own data and goes away when done", async ({ page, api, consoleErrors }) => {
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Skip" }).click();
    const card = page.locator(".fs");
    await expect(card).toContainText("0 of 4");

    await card.getByRole("button", { name: "Add a glass of water" }).click();
    await expect(card.getByRole("button", { name: "Add a glass of water, done" })).toBeVisible();
    await expect(card).toContainText("1 of 4");

    await card.getByRole("button", { name: "Say hi to Ollie" }).click();
    // The coach's module loads on that first tap, so the sheet takes a moment.
    await expect(page.locator("#ai-coach-sheet")).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(card.getByRole("button", { name: "Say hi to Ollie, done" })).toBeVisible();

    // Done stays done after a reload, even for what the data no longer shows.
    await page.reload();
    await expect(page.locator(".fs")).toContainText("2 of 4");

    await page.locator(".fs").getByRole("button", { name: "Hide" }).click();
    await expect(page.locator(".fs")).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.locator(".fs")).toHaveCount(0);
  });
});

for (const theme of ["light", "amoled"] as const) {
  test(`renders in the ${theme} theme`, async ({ page, api }) => {
    await page.addInitScript((value) => localStorage.setItem("ironlog_theme", value), theme);
    newAccount(api);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await shot(page, `${theme}-1-hello`);
    await page.getByRole("button", { name: "Let's set it up" }).click();
    await shot(page, `${theme}-2-goal`);
    await page.getByRole("button", { name: "Back" }).click();
    await answerEverything(page);
    await expect(page.getByRole("heading", { name: "Your day, in numbers" })).toBeVisible();
    await shot(page, `${theme}-5-payoff`);
    await page.getByRole("button", { name: "Start my day" }).click();
    await shot(page, `${theme}-6-first-steps`);
  });
}
