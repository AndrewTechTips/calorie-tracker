// Intermittent fasting and Damage Control (UPGRADE_PLAN.md Phase 3.6a).
import type { Page } from "@playwright/test";
import { expect, openApp, test, USER_ID } from "./fixtures";

const sheet = (page: Page) => page.locator("#fasting-sheet");
const toggle = (page: Page) => page.locator("#fasting-toggle-btn");
const header = (page: Page) => page.locator("#fasting-header-btn");
const card = (page: Page) => page.locator("#damage-control-card");
const toast = (page: Page) => page.locator("#toast");
const KEY = `ironlog_fasting_state:${USER_ID}`;

/** From the header while a fast runs, else from the + menu. */
async function openFasting(page: Page, from: "header" | "menu" = "menu") {
  if (from === "header") await header(page).click();
  else {
    await page.locator("#fab-add").click();
    await page.locator("#opt-fast").click();
  }
  await expect(sheet(page)).toBeVisible();
}

const stored = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), KEY);

async function seed(page: Page, value: unknown) {
  await page.addInitScript(
    ([k, v]) => {
      try {
        if (!sessionStorage.getItem("__seeded")) {
          sessionStorage.setItem("__seeded", "1");
          localStorage.setItem(k as string, v as string);
        }
      } catch {
        // about:blank
      }
    },
    [KEY, typeof value === "string" ? value : JSON.stringify(value)],
  );
}

test.describe("fasting", () => {
  test("idle: the eating face, nothing running, a start button, the 16:8 goal", async ({ page, api: _api }) => {
    await openApp(page);
    await expect(header(page)).toHaveCount(0);
    await openFasting(page);
    await expect(sheet(page).locator("h2")).toHaveText("Intermittent Fasting");
    await expect(page.locator("#fasting-flip-inner")).toHaveClass(/flipped/);
    await expect(page.locator("#fasting-time-eating")).toHaveText("00:00:00");
    await expect(page.locator("#fasting-sub-eating")).toHaveText("Tap Start Fast when you're ready");
    await expect(page.locator("#fasting-sub-fasting")).toHaveText("Goal: 16h");
    await expect(toggle(page)).toHaveClass(/phase-eating/);
    await expect(page.locator("#fasting-toggle-label")).toHaveText("Start Fast");
    await expect(page.locator("#fasting-goal-tabs .pill-tab")).toHaveText(["16:8", "18:6", "20:4"]);
    await expect(page.locator('#fasting-goal-tabs [data-type="16"]')).toHaveClass(/active/);
    await expect(page.locator("#fasting-goal-tabs .pill-tab.active")).toHaveCount(1);
  });

  test("a fast starts, ticks, lights the header, survives a reload, and ends clean", async ({ page, api: _api }) => {
    await page.clock.install();
    await openApp(page);
    await openFasting(page);
    await toggle(page).click();
    await expect(page.locator("#fasting-flip-inner")).not.toHaveClass(/flipped/);
    await expect(toggle(page)).toHaveClass(/phase-fasting/);
    await expect(page.locator("#fasting-toggle-label")).toHaveText("End Fast");
    await expect(page.locator("#fasting-toggle-icon-path")).toHaveAttribute("d", /^M7 6h10/);
    await expect(header(page)).toBeVisible();
    const saved = await stored(page);
    expect(saved).toMatchObject({ phase: "fasting", goalHours: 16 });
    expect(typeof saved.startedAt).toBe("number");
    await page.clock.runFor(65_000);
    await expect(page.locator("#fasting-time-fasting")).toHaveText("00:01:05");
    const offset = await page.locator("#fasting-ring-fasting").evaluate((e) => Number.parseFloat((e as SVGElement).style.strokeDashoffset));
    const circ = 2 * Math.PI * 88;
    expect(offset).toBeCloseTo(circ * (1 - 65 / (16 * 3600)), 1);

    await page.reload();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect(header(page)).toBeVisible();
    await openFasting(page, "header");
    await expect(page.locator("#fasting-time-fasting")).toHaveText(/^00:01:0\d$/);

    await toggle(page).click();
    await expect(page.locator("#fasting-flip-inner")).toHaveClass(/flipped/);
    await expect(header(page)).toHaveCount(0);
    expect(await stored(page)).toMatchObject({ phase: "eating", startedAt: null });
    await page.clock.runFor(5_000);
    await expect(page.locator("#fasting-time-eating")).toHaveText("00:00:00");
    await expect(page.locator("#fasting-sub-eating")).toHaveText("Tap Start Fast when you're ready");
  });

  test("the goal changes and is kept; reaching it says so", async ({ page, api: _api }) => {
    await seed(page, { phase: "fasting", startedAt: Date.now() - (18 * 3600 + 30) * 1000, goalHours: 16 });
    await openApp(page);
    await openFasting(page, "header");
    await expect(page.locator("#fasting-face-fasting")).toHaveClass(/goal-reached/);
    await expect(page.locator("#fasting-sub-fasting")).toHaveText("Goal reached — keep going or end your fast");
    await page.locator('#fasting-goal-tabs [data-type="20"]').click();
    await expect(page.locator('#fasting-goal-tabs [data-type="20"]')).toHaveClass(/active/);
    await expect(page.locator("#fasting-sub-fasting")).toHaveText("Goal: 20h");
    await expect(page.locator("#fasting-face-fasting")).not.toHaveClass(/goal-reached/);
    expect((await stored(page)).goalHours).toBe(20);
  });

  test("an eating window left running by an older version counts toward its window", async ({ page, api: _api }) => {
    await seed(page, { phase: "eating", startedAt: Date.now() - 9 * 3600 * 1000, goalHours: 16 });
    await openApp(page);
    // An eating window is not a fast: it is not in the header.
    await expect(header(page)).toHaveCount(0);
    await openFasting(page);
    await expect(page.locator("#fasting-sub-eating")).toHaveText("Eating window closed");
    await expect(page.locator("#fasting-face-eating")).toHaveClass(/window-closed/);
    await expect(page.locator("#fasting-time-eating")).toHaveText(/^09:00:0\d$/);
    await page.locator('#fasting-goal-tabs [data-type="20"]').click();
    await expect(page.locator("#fasting-sub-eating")).toHaveText("Eating window closed");
  });

  test("corrupt or impossible stored state falls back to idle 16:8", async ({ page, api: _api }) => {
    await seed(page, { phase: "fasting", startedAt: Date.now() + 3_600_000, goalHours: 13 });
    await openApp(page);
    await openFasting(page);
    await expect(page.locator('#fasting-goal-tabs [data-type="16"]')).toHaveClass(/active/);
    await expect(page.locator("#fasting-time-fasting")).toHaveText("00:00:00");
  });

  test("a named dialog that Escape closes; the goals say which is on", async ({ page, api: _api }) => {
    await openApp(page);
    await openFasting(page);
    await expect(sheet(page).getByRole("dialog")).toHaveAccessibleName("Intermittent Fasting");
    await expect(page.locator('#fasting-goal-tabs [data-type="16"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('#fasting-goal-tabs [data-type="18"]')).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
    await openFasting(page);
    await expect(sheet(page)).toBeVisible();
  });

  test("belongs to the account: another one's fast is not shown, and signing out ends the dot", async ({ page, api: _api }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("ironlog_fasting_state:someone-else", JSON.stringify({ phase: "fasting", startedAt: 1, goalHours: 20 }));
      } catch {
        // about:blank
      }
    });
    await openApp(page);
    await expect(header(page)).toHaveCount(0);
    await openFasting(page);
    await toggle(page).click();
    await expect(header(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(header(page)).toHaveCount(0);
  });

  test("in Romanian", async ({ page, api: _api }) => {
    await page.addInitScript(() => localStorage.setItem("ironlog_lang", "ro"));
    await openApp(page);
    await openFasting(page);
    await expect(page.locator("#fasting-toggle-label")).not.toHaveText("Start Fast");
    await expect(page.locator("#fasting-sub-fasting")).toHaveText("Obiectiv: 16h");
  });
});

/** Logs one manual entry of `calories` kcal from the dashboard. */
async function logMeal(page: Page, name: string, calories: number) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  const s = page.locator("#manual-sheet");
  await s.locator("#manual-name").fill(name);
  const field = (n: string) => s.locator(`.ingredient-input[data-field="${n}"]`).first();
  await field("weight_g").fill("300");
  await field("calories").fill(String(calories));
  await s.locator("#manual-submit-btn").click();
  await expect(s).toBeHidden();
}

test.describe("Damage Control", () => {
  test("sign-out takes the card away", async ({ page, api: _api }) => {
    await openApp(page);
    await logMeal(page, "Pizza", 1400);
    await expect(card(page)).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(card(page)).toBeHidden();
  });

  test("a meal of 60% of the day opens it: the opener at once, then the plan's chart, average and deflation", async ({ page, api }) => {
    await openApp(page);
    await logMeal(page, "Pizza", 1400);
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toHaveClass(/show/);
    await expect(card(page).locator("strong")).toHaveText("A note about today");
    await expect(page.locator("#damage-control-opener")).not.toBeEmpty();
    await expect(page.locator("#damage-control-subtitle")).toHaveText("400 kcal over");
    const bars = page.locator("#dc-sparkline rect");
    await expect(bars).toHaveCount(14);
    await expect(bars.nth(13)).toHaveClass("dc-spark-bar dc-spark-bar--today");
    await expect(bars.nth(5)).toHaveClass("dc-spark-bar dc-spark-bar--empty");
    await expect(bars.nth(5)).toHaveAttribute("height", "3.0");
    await expect(page.locator("#dc-sparkline line.dc-spark-avg")).toHaveCount(1);
    await expect(page.locator("#dc-sparkline-caption")).toHaveText("Average 2,200 → 2,257 kcal+57 kcal/day");
    await expect(page.locator("#damage-control-deflation")).toHaveText("That's about 57 kcal/day if you even it out over the next 7 days.");
    for (const id of ["dc-coast-btn", "dc-trim-btn", "dc-move-btn"]) await expect(page.locator(`#${id}`)).toBeEnabled();
    expect(api.calls.filter((c) => c === "GET /coach/damage-control")).toHaveLength(1);
  });

  test("the actions wait for the plan; one big meal on a day not yet over has no over figure", async ({ page, api }) => {
    let release: () => void = () => {};
    await page.route("**/coach/damage-control", async (route) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await route.fallback();
    });
    api.failing.add("GET /coach/damage-control");
    await openApp(page);
    await logMeal(page, "Pizza", 1400);
    await expect(card(page)).toBeVisible();
    for (const id of ["dc-coast-btn", "dc-trim-btn", "dc-move-btn"]) await expect(page.locator(`#${id}`)).toBeDisabled();
    await expect(page.locator("#damage-control-subtitle")).toHaveText("");
    release();
    await expect(page.locator("#dc-coast-btn")).toBeEnabled();
    await expect(page.locator("#damage-control-subtitle")).toHaveText("");
  });

  test("a small meal does nothing", async ({ page, api }) => {
    await openApp(page);
    await logMeal(page, "Apple", 90);
    await page.waitForTimeout(400);
    await expect(card(page)).toBeHidden();
    expect(api.calls).not.toContain("GET /coach/damage-control");
  });

  test("a failed plan still reassures, and Move it falls back to a local estimate", async ({ page, api }) => {
    api.failing.add("GET /coach/damage-control");
    await openApp(page);
    await logMeal(page, "Pizza", 2700);
    await expect(card(page)).toBeVisible();
    await expect(page.locator("#damage-control-subtitle")).toHaveText("500 kcal over");
    await expect(page.locator("#dc-sparkline-wrap")).toHaveAttribute("hidden", "");
    await expect(page.locator("#damage-control-deflation")).toHaveAttribute("hidden", "");
    await expect(page.locator("#dc-move-btn")).toBeEnabled();
    await page.locator("#dc-move-btn").click();
    await expect(card(page)).toBeHidden();
    // 500 kcal at 5.3 kcal/min, rounded: 94, capped at 60.
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /workouts/sessions").map((w) => w.body)).toEqual([
      { activity: "Brisk walk", duration_minutes: 60 },
    ]);
    await expect(toast(page)).toContainText("Logged a 60-min walk");
  });

  test("Coast, the ✕ and Trim tomorrow", async ({ page, api }) => {
    await openApp(page);
    await logMeal(page, "Pizza", 1400);
    await expect(page.locator("#dc-coast-btn")).toBeEnabled();
    await page.locator("#dc-coast-btn").click();
    await expect(card(page)).toBeHidden();
    await expect(toast(page)).toContainText("Nothing to fix — see you at your next meal.");

    await logMeal(page, "Burger", 1500);
    await expect(card(page)).toBeVisible();
    await page.locator("#damage-control-dismiss-btn").click();
    await expect(card(page)).toBeHidden();

    await logMeal(page, "Cake", 1600);
    await expect(page.locator("#dc-trim-btn")).toBeEnabled();
    await page.locator("#dc-trim-btn").click();
    await expect(toast(page)).toContainText("Tomorrow's target: 2,000 kcal. Back to normal the day after.");
    await expect(card(page)).toBeHidden();
    expect(api.writes.filter((w) => w.key === "POST /coach/damage-control/trim-tomorrow")).toHaveLength(1);
  });

  test("a failed trim says so and the button works again", async ({ page, api }) => {
    api.failing.add("POST /coach/damage-control/trim-tomorrow");
    await openApp(page);
    await logMeal(page, "Pizza", 1400);
    await page.locator("#dc-trim-btn").click();
    await expect(toast(page)).toContainText("Couldn't set tomorrow's target. Try again in a moment.");
    await expect(page.locator("#dc-trim-btn")).toBeEnabled();
    await expect(card(page)).toBeVisible();
  });

  test("Move it logs the plan's walk, with an Undo", async ({ page, api }) => {
    await openApp(page);
    await logMeal(page, "Pizza", 1400);
    await expect(page.locator("#dc-move-btn")).toBeEnabled();
    await page.locator("#dc-move-btn").click();
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /workouts/sessions").map((w) => w.body)).toEqual([
      { activity: "Brisk walk", duration_minutes: 25 },
    ]);
    await expect(toast(page)).toContainText("Logged a 25-min walk. Every bit counts.");
    await page.locator("#toast-action").click();
    await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /workouts/sessions/:id").length).toBe(1);
  });

  test("a day over 140% of target opens it once, small meals after do not", async ({ page, api }) => {
    await openApp(page);
    // Each under 60% of 2200 (1320); together past 140% (3080).
    await logMeal(page, "Lunch", 1300);
    await logMeal(page, "Dinner", 1300);
    await expect(card(page)).toBeHidden();
    await logMeal(page, "Dessert", 600);
    await expect(card(page)).toBeVisible();
    await page.locator("#damage-control-dismiss-btn").click();
    await expect(card(page)).toBeHidden();
    await logMeal(page, "Snack", 200);
    await page.waitForTimeout(400);
    await expect(card(page)).toBeHidden();
    expect(api.calls.filter((c) => c === "GET /coach/damage-control")).toHaveLength(1);
  });

  test("in Romanian", async ({ page, api: _api }) => {
    await page.addInitScript(() => localStorage.setItem("ironlog_lang", "ro"));
    await openApp(page);
    await logMeal(page, "Pizza", 1400);
    await expect(card(page)).toBeVisible();
    await expect(card(page).locator("strong")).not.toHaveText("A note about today");
    await expect(page.locator("#dc-coast-btn")).not.toHaveText("Coast");
  });
});
