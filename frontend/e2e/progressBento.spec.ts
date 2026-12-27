// The Progress bento and the target-review banner.
// The week: ./progressWeek.ts.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test, workoutSession } from "./fixtures";
import { dateAgo, food, seed, TODAY } from "./progressWeek";

type Schemas = components["schemas"];

const banner = (page: Page) => page.locator("#target-review-banner");
const tile = (page: Page, name: string) => page.locator(`#bento-tile-${name}`);
const weight = (id: string, kg: number, daysAgo: number): Schemas["WeightLogResponse"] => ({
  id,
  weight_kg: kg,
  logged_at: `${dateAgo(daysAgo)}T07:00:00Z`,
});

async function openProgress(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator("#view-progress")).toBeVisible();
  await expect(page.locator("#progress-skeleton")).toBeHidden();
}

/** Five complete days in a row at `calories`, and nothing yet today. */
function fiveDaysAt(api: { logs: Schemas["DailyLogResponse"][]; trends: Schemas["TrendsResponse"] }, calories: number) {
  seed(
    api,
    [5, 4, 3, 2, 1].map((n) => food("Dinner", n, calories, 100, 200, 60, 20)),
  );
}

test.describe("Progress → the bento", () => {
  test("calories: the logged days' average against the target, and seven bars", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await expect(page.locator("#bento-cal-value")).toHaveText("2,010");
    await expect(page.locator("#bento-cal-unit")).toHaveText("/ 2,200 avg");
    // Nothing six days ago, over, under, on target (not over), under, under,
    // nothing yet today.
    const bars = page.locator("#bento-cal-spark rect");
    await expect(bars).toHaveCount(7);
    expect(await bars.evaluateAll((els) => els.map((el) => el.getAttribute("class")))).toEqual([
      "bento-spark-bar empty",
      "bento-spark-bar over",
      "bento-spark-bar",
      "bento-spark-bar",
      "bento-spark-bar",
      "bento-spark-bar",
      "bento-spark-bar empty",
    ]);
    await expect(page.locator("#bento-cal-empty")).toBeHidden();
  });

  test("macros: P, C, F, Fb with this week's share of each target", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    const rows = page.locator("#bento-macro-rows .bento-macro-row");
    await expect(rows.locator(".bento-macro-letter")).toHaveText(["P", "C", "F", "Fb"]);
    await expect(rows.locator(".bento-macro-pct")).toHaveText(["72%", "97%", "87%", "37%"]);
    const fills = rows.locator(".bento-macro-fill");
    expect(await fills.evaluateAll((els) => els.map((el) => [(el as HTMLElement).dataset.macro, (el as HTMLElement).style.transform]))).toEqual([
      ["protein", "scaleX(0.72)"],
      ["carbs", "scaleX(0.97)"],
      ["fats", "scaleX(0.87)"],
      ["fiber", "scaleX(0.37)"],
    ]);
  });

  test("nothing logged, no weigh-ins, no workouts: each tile says how to start", async ({ page, api: _api }) => {
    await openProgress(page);
    await expect(page.locator("#bento-cal-empty")).toHaveText("Log a meal to see your week");
    await expect(page.locator("#bento-cal-value")).toBeHidden();
    // The old tile set `hidden` on the <svg> as a property, which SVG
    // elements do not have: an empty 30px box stayed under the text.
    await expect(page.locator("#bento-cal-spark")).toBeHidden();
    await expect(page.locator("#bento-macro-empty")).toHaveText("Log a meal to see your split");
    await expect(page.locator("#bento-macro-rows")).toBeHidden();
    await expect(page.locator("#bento-weight-empty")).toHaveText("Log a weigh-in to start");
    await expect(page.locator("#bento-training-empty")).toHaveText("Log a workout to start");
    await expect(banner(page)).toBeHidden();
  });

  test("weight: the latest weigh-in and the trend, a loss signed minus as the Weight sheet signs it", async ({ page, api }) => {
    api.weights = [weight("c", 79, 1), weight("b", 80, 8), weight("a", 81, 15)];
    await openProgress(page);
    await expect(page.locator("#bento-weight-value")).toHaveText("79 kg");
    const sub = page.locator("#bento-weight-sub");
    await expect(sub).toHaveAttribute("data-dir", "down");
    // The old tile signed the rate's magnitude: every loss read "↓ +…".
    await expect(sub).toHaveText(/^↓ -\d+(\.\d)? kg\/wk avg$/);
  });

  test("weight: a gain, a flat line, and too few weigh-ins for a trend", async ({ page, api }) => {
    api.weights = [weight("c", 81, 1), weight("b", 80, 8), weight("a", 79, 15)];
    await openProgress(page);
    await expect(page.locator("#bento-weight-sub")).toHaveAttribute("data-dir", "up");
    await expect(page.locator("#bento-weight-sub")).toHaveText(/^↑ \+\d+(\.\d)? kg\/wk avg$/);

    api.weights = [weight("c", 80, 1), weight("b", 80, 8), weight("a", 80, 15)];
    await page.reload();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#bento-weight-sub")).toHaveText("no change");
    await expect(page.locator("#bento-weight-sub")).toHaveAttribute("data-dir", "steady");

    api.weights = [weight("b", 80, 1), weight("a", 81, 8)];
    await page.reload();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#bento-weight-value")).toHaveText("80 kg");
    await expect(page.locator("#bento-weight-sub")).toHaveText("");
    await expect(page.locator("#bento-weight-sub")).toHaveAttribute("data-dir", "none");
  });

  test("training: sessions in the last seven days and the least-trained group, then every group covered", async ({ page, api }) => {
    api.sessions = [
      workoutSession("a", 0, [["Bench Press", "Chest"]]),
      workoutSession("b", 6, [["Squat", "Legs"]]),
      workoutSession("c", 9, [["Row", "Back"]]),
    ];
    await openProgress(page);
    await expect(page.locator("#bento-training-value")).toHaveText("2 this week");
    await expect(page.locator("#bento-training-sub")).toHaveText("Least trained: Back");

    api.sessions = [
      workoutSession("d", 1, [
        ["Bench Press", "Chest"],
        ["Row", "Back"],
        ["Squat", "Legs"],
        ["Press", "Shoulders"],
        ["Curl", "Arms"],
        ["Plank", "Core"],
      ]),
    ];
    await page.reload();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#bento-training-value")).toHaveText("1 this week");
    await expect(page.locator("#bento-training-sub")).toHaveText("All areas covered");
  });

  test("each tile is a named button that opens its own sheet", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    const cases = [
      ["calories", /^Calories 2,010/, "Open calorie details", "Calories vs target"],
      ["macros", /^Macros Protein \d+% Carbs/, "Open macro details", "Macro consistency"],
      ["weight", /^Weight /, "Open weight details", "Body weight"],
      ["training", /^Training /, "Open training details", "Training"],
    ] as const;
    for (const [name, says, opens, title] of cases) {
      // Its figures are its name; what a tap does is its description.
      const button = page.getByRole("button", { name: says });
      await expect(button).toHaveId(`bento-tile-${name}`);
      await expect(button).toHaveAccessibleDescription(opens);
      await tile(page, name).click();
      await expect(page.locator("#progress-detail-sheet")).toBeVisible();
      await expect(page.locator("#progress-detail-title")).toHaveText(title);
      await expect(page.locator(`#progress-detail-sheet .progress-detail-section[data-section="${name}"]`)).toBeVisible();
      await page.locator("#progress-detail-sheet .progress-detail-close").click();
      await expect(page.locator("#progress-detail-sheet")).toBeHidden();
    }
  });

  test("a food logged on the dashboard moves the calorie tile", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await expect(page.locator("#bento-cal-value")).toHaveText("2,010");
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator("#fab-add").click();
    await page.locator("#opt-manual").click();
    const sheet = page.locator("#manual-sheet");
    await sheet.locator("#manual-name").fill("Greek yogurt");
    const field = (name: string) => sheet.locator(`.ingredient-input[data-field="${name}"]`).first();
    await field("weight_g").fill("200");
    await field("protein").fill("20");
    await field("carbs").fill("7");
    await field("fats").fill("4");
    await field("calories").fill("146");
    await sheet.locator("#manual-submit-btn").click();
    await expect(sheet).toBeHidden();
    await page.locator('.nav-btn[data-view="progress"]').click();
    // (2600 + 1000 + 2200 + 2150 + 2100 + 146) / 6
    await expect(page.locator("#bento-cal-value")).toHaveText("1,699");
    await expect(page.locator("#bento-cal-spark rect").last()).toHaveAttribute("class", "bento-spark-bar");
  });
});

test.describe("Progress → the target-review banner", () => {
  test("five days over: the banner sits between the hero and the bento", async ({ page, api }) => {
    fiveDaysAt(api, 2500);
    await openProgress(page);
    await expect(banner(page)).toBeVisible();
    await expect(page.locator("#target-review-text")).toHaveText(
      "You've been consistently over your calorie goal for 5 days — want to review your targets?",
    );
    // In the document, after the hero and before the bento.
    const order = await page.evaluate(() => {
      const [hero, b, bento] = ["momentum-hero", "target-review-banner", "progress-bento"].map((id) => document.getElementById(id));
      if (!hero || !b || !bento) return null;
      return [
        Boolean(hero.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING),
        Boolean(b.compareDocumentPosition(bento) & Node.DOCUMENT_POSITION_FOLLOWING),
      ];
    });
    expect(order).toEqual([true, true]);
    // The host draws no box: the banner keeps the tab's 16px rhythm with the
    // hero above it and the bento below it.
    const gaps = await page.evaluate(() => {
      const box = (id: string) => document.getElementById(id)?.getBoundingClientRect();
      const hero = box("momentum-hero");
      const b = box("target-review-banner");
      const bento = box("progress-bento");
      return hero && b && bento ? [Math.round(b.top - hero.bottom), Math.round(bento.top - b.bottom)] : null;
    });
    expect(gaps).toEqual([16, 16]);
  });

  test("five days under says so", async ({ page, api }) => {
    fiveDaysAt(api, 1500);
    await openProgress(page);
    await expect(page.locator("#target-review-text")).toHaveText(
      "You've been consistently under your calorie goal for 5 days — want to review your targets?",
    );
  });

  test("hidden, it leaves no gap between the hero and the bento", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await expect(banner(page)).toBeHidden();
    const gap = await page.evaluate(() => {
      const hero = document.getElementById("momentum-hero")?.getBoundingClientRect();
      const bento = document.getElementById("progress-bento")?.getBoundingClientRect();
      return hero && bento ? Math.round(bento.top - hero.bottom) : null;
    });
    expect(gap).toBe(16);
  });

  test("Not now hides it for the rest of the day, across a reload, and clears older days' markers", async ({ page, api }) => {
    fiveDaysAt(api, 2500);
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem("ironlog_target_review_dismissed:2020-01-01:over", "1");
        sessionStorage.setItem("seeded", "1");
      }
    });
    await openProgress(page);
    await page.getByRole("button", { name: "Not now" }).click();
    await expect(banner(page)).toBeHidden();
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("ironlog_target_review_dismissed")));
    // Keyed on the week's last day, today.
    expect(keys).toEqual([`ironlog_target_review_dismissed:${TODAY}:over`]);
    await page.reload();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#progress-skeleton")).toBeHidden();
    await expect(page.locator("#bento-cal-value")).toHaveText("2,500");
    await expect(banner(page)).toBeHidden();
  });

  test("a dismissal is for one direction: a run that flips shows again", async ({ page, api }) => {
    fiveDaysAt(api, 2500);
    await openProgress(page);
    await page.getByRole("button", { name: "Not now" }).click();
    await expect(banner(page)).toBeHidden();
    fiveDaysAt(api, 1500);
    await page.reload();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#target-review-text")).toContainText("under your calorie goal for 5 days");
  });

  test("Review targets opens Settings and hides the banner", async ({ page, api }) => {
    fiveDaysAt(api, 2500);
    await openProgress(page);
    await page.getByRole("button", { name: "Review targets" }).click();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    await expect(banner(page)).toBeHidden();
  });

  test("today's log extends the run once today has one", async ({ page, api }) => {
    seed(
      api,
      [4, 3, 2, 1].map((n) => food("Dinner", n, 2500, 100, 200, 60, 20)),
    );
    // A day this far over also asks the dashboard's damage-control card for
    // its plan; it has a fallback for a failed one, and it is not this test.
    api.failing.add("GET /coach/damage-control");
    await openProgress(page);
    // Four days, and today has nothing yet: no banner.
    await expect(banner(page)).toBeHidden();
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator("#fab-add").click();
    await page.locator("#opt-manual").click();
    const sheet = page.locator("#manual-sheet");
    await sheet.locator("#manual-name").fill("Feast");
    const field = (name: string) => sheet.locator(`.ingredient-input[data-field="${name}"]`).first();
    await field("weight_g").fill("900");
    await field("protein").fill("100");
    await field("carbs").fill("300");
    await field("fats").fill("120");
    await field("calories").fill("2700");
    await sheet.locator("#manual-submit-btn").click();
    await expect(sheet).toBeHidden();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#target-review-text")).toContainText("over your calorie goal for 5 days");
  });
});

test.describe("Progress → the bento in Romanian", () => {
  test.use({ lang: "ro" });
  test("labels, units, the banner and the tiles' names", async ({ page, api }) => {
    fiveDaysAt(api, 2500);
    api.sessions = [workoutSession("a", 0, [["Bench Press", "Chest"]])];
    await openProgress(page);
    await expect(tile(page, "calories").locator(".bento-tile-label")).toHaveText("Calorii");
    await expect(page.locator("#bento-cal-unit")).toHaveText("/ 2.200 medie");
    await expect(page.locator("#bento-training-value")).toHaveText("1 săptămâna asta");
    await expect(page.locator("#bento-training-sub")).toHaveText("Cel mai puțin: Spate");
    await expect(page.getByRole("button", { name: /^Macro Proteine \d+% Carbohidrați/ })).toHaveAccessibleDescription("Deschide detaliile macro");
    await expect(page.locator("#target-review-text")).toContainText("peste obiectivul caloric timp de 5 zile");
    await expect(page.getByRole("button", { name: "Nu acum" })).toBeVisible();
  });
});

test.describe("Progress → the bento: a language switch", () => {
  test("every tile and the banner follow the language", async ({ page, api }) => {
    fiveDaysAt(api, 2500);
    await openProgress(page);
    await expect(page.locator("#bento-cal-unit")).toHaveText("/ 2,200 avg");
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /Română/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await expect(page.locator("#bento-cal-unit")).toHaveText(/ medie$/);
    await expect(page.locator("#bento-weight-empty")).toHaveText("Înregistrează o cântărire ca să începi");
    await expect(page.locator("#target-review-open-btn")).toHaveText("Revizuiește obiectivele");
  });
});

test.describe("Progress → the bento at sign-out", () => {
  test("nothing of this account stays in the bento or the banner", async ({ page, api }) => {
    fiveDaysAt(api, 2500);
    api.weights = [weight("a", 80, 1)];
    api.sessions = [workoutSession("a", 0, [["Bench Press", "Chest"]])];
    await openProgress(page);
    await expect(banner(page)).toBeVisible();
    await expect(page.locator("#bento-weight-value")).toHaveText("80 kg");
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator("#bento-cal-value")).toHaveText("—");
    await expect(page.locator("#bento-cal-spark rect")).toHaveCount(0);
    await expect(page.locator("#bento-macro-rows")).toHaveCount(0);
    await expect(page.locator("#bento-weight-value")).toHaveText("—");
    await expect(page.locator("#bento-training-value")).toHaveCount(0);
  });
});
