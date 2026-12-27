// The top of the dashboard: the calorie ring, the four macros, Ollie's status
// line and End day. Written against the old vanilla version first (Phase
// 3.8c parity), then kept.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, type MockApi, openApp, test } from "./fixtures";

const NOW = new Date().toISOString();
let n = 0;
const food = (name: string, calories: number, protein = 0, carbs = 0, fats = 0, fiber = 0) =>
  ({ id: `f${++n}`, food_name: name, weight_g: 100, calories, protein, carbs, fats, fiber, source: "manual", saved_meal_id: null, log_date: NOW.slice(0, 10), logged_at: NOW, workout_tag: "regular", ingredients: null }) as unknown as components["schemas"]["DailyLogResponse"];

const row = (page: Page, macro: string) => page.locator(`.macro-row[data-macro="${macro}"]`);
const top = (page: Page, macro: string) => row(page, macro).locator(".macro-cell");
const detail = (page: Page, macro: string) => page.locator(`#${macro}-detail`);
const banner = (page: Page) => page.locator("#status-banner");
const toast = (page: Page) => page.locator("#toast");
const sheet = (page: Page) => page.locator("#end-day-sheet");
const CIRCUMFERENCE = 2 * Math.PI * 88;
const ringShown = (page: Page) =>
  page.locator("#ring-calories").evaluate((e) => {
    const s = (e as unknown as SVGElement).style;
    return { offset: Number.parseFloat(s.strokeDashoffset), dash: Number.parseFloat(s.strokeDasharray), stroke: s.stroke };
  });

async function logFood(page: Page, name: string, calories: string, protein: string) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  const s = page.locator("#manual-sheet");
  await s.locator("#manual-name").fill(name);
  for (const [field, value] of [["weight_g", "100"], ["protein", protein], ["calories", calories]]) await s.locator(`.ingredient-input[data-field="${field}"]`).first().fill(value as string);
  await s.locator("#manual-submit-btn").click();
  await expect(s).toBeHidden();
}

test.describe("the ring", () => {
  test("fills with what was eaten, and says what is left", async ({ page, api }) => {
    api.logs = [food("Lunch", 1100, 30, 60, 14, 6)];
    await openApp(page);
    await expect(page.locator("#cal-remaining")).toHaveText("1,100");
    await expect(page.locator("#ring-label")).toHaveText("kcal left");
    await expect(page.locator("#cal-consumed-of-target")).toHaveText("1100 / 2200 kcal");
    await expect(page.locator("#ring-wrap")).toHaveClass("ring-wrap");
    const ring = await ringShown(page);
    expect(ring.dash).toBeCloseTo(CIRCUMFERENCE, 1);
    expect(ring.offset).toBeCloseTo(CIRCUMFERENCE / 2, 1);
    expect(ring.stroke).toBe("var(--c-calories)");
  });

  test("counts today only, and gives a deleted food back at once", async ({ page, api }) => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    api.logs = [food("Lunch", 1100, 30), food("Snack", 100), { ...food("Old", 900), log_date: yesterday.slice(0, 10), logged_at: yesterday }];
    await openApp(page);
    await expect(page.locator("#cal-remaining")).toHaveText("1,000");
    await page.locator("#log-list .journal-card", { hasText: "Lunch" }).locator('[data-action="swipe-delete"]').dispatchEvent("click");
    await expect(page.locator("#cal-remaining")).toHaveText("2,100");
    await expect(page.locator("#protein-current")).toHaveText("0");
  });

  test("over the target it is full, red, and says by how much", async ({ page, api }) => {
    api.logs = [food("Feast", 2500)];
    await openApp(page);
    await expect(page.locator("#cal-remaining")).toHaveText("300");
    await expect(page.locator("#ring-label")).toHaveText("kcal over");
    await expect(page.locator("#ring-wrap")).toHaveClass("ring-wrap over-target");
    const ring = await ringShown(page);
    expect(ring.offset).toBeCloseTo(0, 1);
    expect(ring.stroke).toBe("var(--c-danger)");
  });

  test("follows today's trimmed target, and so does the end-of-day recap", async ({ page, api }) => {
    api.targets = { ...api.targets, effective_daily_calories: 2000 } as MockApi["targets"];
    api.logs = [food("Feast", 2100)];
    await openApp(page);
    await expect(page.locator("#cal-remaining")).toHaveText("100");
    await expect(page.locator("#cal-consumed-of-target")).toHaveText("2100 / 2000 kcal");
    await page.locator("#end-day-btn").click();
    await expect(page.locator("#end-day-calories")).toHaveText("2,100 / 2,000");
    // Tomorrow is back to the daily one.
    await expect(page.locator("#end-day-tomorrow")).toHaveText("Tomorrow2,200 kcal, 150 g protein");
  });

  test("the tick shows where an even day would be by now, from 7 to 23", async ({ page, api: _api }) => {
    const at = async (hour: number) => {
      const time = new Date();
      time.setHours(hour, 0, 0, 0);
      await page.clock.setFixedTime(time);
      await openApp(page);
      return page.locator("#ring-pace-marker").evaluate((e) => ["x1", "y1", "x2", "y2"].map((a) => e.getAttribute(a)));
    };
    // Midday of the waking day: half way round.
    expect(await at(15)).toEqual(["25.00", "100.00", "1.00", "100.00"]);
    expect(await at(5)).toEqual(["175.00", "100.00", "199.00", "100.00"]);
    expect(await at(11)).toEqual(["100.00", "175.00", "100.00", "199.00"]);
  });

  test("a food logged moves all of it at once", async ({ page, api }) => {
    let release = () => {};
    api.holding.set("POST /logs", new Promise((resolve) => {
      release = () => resolve();
    }));
    await openApp(page);
    await expect(page.locator("#cal-remaining")).toHaveText("2,200");
    await logFood(page, "Cake", "400", "20");
    await expect(page.locator("#cal-remaining")).toHaveText("1,800");
    await expect(page.locator("#protein-current")).toHaveText("20");
    release();
    await expect.poll(() => api.logs.length).toBe(1);
    await expect(page.locator("#cal-remaining")).toHaveText("1,800");
  });
});

test.describe("the macros", () => {
  test("each shows its figure and bar; a budget passed is a warning, protein or fiber reached is good", async ({ page, api }) => {
    api.logs = [food("Feast", 1500, 180, 120, 77, 42)];
    await openApp(page);
    for (const [macro, name, figure, target] of [["protein", "Protein", "180", "150"], ["carbs", "Carbs", "120", "240"], ["fats", "Fats", "77", "70"], ["fiber", "Fiber", "42", "30"]] as const) {
      await expect(row(page, macro).locator(".macro-name")).toHaveText(name);
      await expect(page.locator(`#${macro}-current`)).toHaveText(figure);
      await expect(row(page, macro).locator(".macro-figure")).toHaveText(`${figure}/${target}g`);
    }
    const scale = (macro: string) => page.locator(`#bar-${macro}`).evaluate((e) => (e as HTMLElement).style.transform);
    expect(await Promise.all(["protein", "carbs", "fats", "fiber"].map(scale))).toEqual(["scaleX(1)", "scaleX(0.5)", "scaleX(1)", "scaleX(1)"]);
    await expect(row(page, "protein")).toHaveClass("macro-row bonus-target");
    await expect(row(page, "fats")).toHaveClass("macro-row over-target");
    await expect(row(page, "carbs")).toHaveClass("macro-row");
    await expect(row(page, "fiber")).toHaveClass("macro-row bonus-target");
    await expect(page.locator("#protein-warning")).toHaveClass(/is-visible/);
    await expect(page.locator("#protein-warning")).toHaveAccessibleName("30g past your protein target — target reached");
    await expect(page.locator("#fats-warning")).toHaveAccessibleName("7g over target");
    const colour = (macro: string) => row(page, macro).locator(".macro-figure").evaluate((e) => getComputedStyle(e).color);
    expect(await Promise.all(["protein", "fats", "fiber"].map(colour))).toEqual(["rgb(51, 214, 166)", "rgb(255, 84, 112)", "rgb(139, 195, 74)"]);
    await expect(page.locator("#fiber-warning")).toHaveAccessibleName("12g past your fiber target — nice, that's a bonus");
    await expect(page.locator("#fiber-warning")).toHaveClass(/macro-warning-bonus/);
    await expect(page.locator("#carbs-warning")).not.toHaveClass(/is-visible/);
  });

  test("protein exactly on its target is reached, not passed", async ({ page, api }) => {
    api.logs = [food("Chicken", 700, 150)];
    await openApp(page);
    await expect(row(page, "protein")).toHaveClass("macro-row bonus-target");
    await expect(page.locator("#protein-warning")).toHaveAccessibleName("Target reached");
  });

  test("a tap or a key opens what drove it: the top six, merged by food", async ({ page, api }) => {
    api.logs = [...[1, 2, 3, 4, 5, 6].map((i) => food(`Food ${i}`, 100, i)), food("Chicken", 200, 30), food("Chicken", 100, 9), food("<b>Oil</b>", 100, 0)];
    await openApp(page);
    await expect(detail(page, "protein")).toBeHidden();
    await expect(top(page, "protein")).toHaveAttribute("aria-expanded", "false");
    await top(page, "protein").click();
    await expect(detail(page, "protein").locator("li")).toHaveCount(6);
    await expect(detail(page, "protein").locator("li").first()).toHaveText(/Chicken\s*39g · 65%/);
    await expect(top(page, "protein")).toHaveAttribute("aria-expanded", "true");
    await expect(detail(page, "carbs")).toBeHidden();
    await top(page, "protein").click();
    await expect(detail(page, "protein")).toBeHidden();
    await top(page, "carbs").focus();
    await page.keyboard.press("Enter");
    await expect(detail(page, "carbs")).toHaveText("Nothing logged yet today.");
    await page.keyboard.press("Space");
    await expect(detail(page, "carbs")).toBeHidden();
  });

  test("one is open at a time, its foods the whole width under its own pair", async ({ page, api }) => {
    api.logs = [food("Chicken", 200, 30, 10, 8, 1)];
    await openApp(page);
    const box = async (selector: string) => (await page.locator(selector).boundingBox()) as { x: number; y: number; width: number; height: number };
    const cell = (macro: string) => box(`.macro-row[data-macro="${macro}"] .macro-cell`);
    // All at once: the screen may still be sliding in.
    const cells = await page.locator(".macro-cell").evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
    const [protein, carbs, fats, fiber] = cells as [DOMRect, DOMRect, DOMRect, DOMRect];
    expect([carbs.y, fiber.y]).toEqual([protein.y, fats.y]);
    expect([fats.x, fiber.x]).toEqual([protein.x, carbs.x]);
    expect(carbs.x).toBeGreaterThanOrEqual(protein.x + protein.width - 1);
    expect(fats.y).toBeGreaterThanOrEqual(protein.y + protein.height - 1);
    for (const [macro, below] of [["protein", "fats"], ["carbs", "fats"], ["fats", null], ["fiber", null]] as const) {
      await top(page, macro).click();
      await expect(page.locator(".macro-row-detail:visible")).toHaveCount(1);
      await expect(page.locator('.macro-cell[aria-expanded="true"]')).toHaveCount(1);
      await page.waitForTimeout(300); // it slides in
      const foods = await box(`#${macro}-detail`);
      const own = await cell(macro);
      expect(foods.y).toBeGreaterThanOrEqual(own.y + own.height - 1);
      expect(foods.width).toBeGreaterThan(own.width * 1.9);
      if (below) expect((await cell(below)).y).toBeGreaterThanOrEqual(foods.y + foods.height - 1);
    }
  });

  test("an open one keeps up with the day", async ({ page, api }) => {
    api.logs = [food("Chicken", 200, 30)];
    await openApp(page);
    await top(page, "protein").click();
    await expect(detail(page, "protein").locator("li")).toHaveCount(1);
    await logFood(page, "Tuna", "100", "25");
    await expect(detail(page, "protein").locator("li")).toHaveCount(2);
  });
});

test.describe("the status line", () => {
  for (const [name, logs, tone] of [
    ["early, all to play for", [], "success"],
    ["half way", [food("Lunch", 1300, 100, 100, 30)], "info"],
    ["nearly there", [food("Lunch", 2100, 100, 100, 30)], "warning"],
    ["over", [food("Feast", 2600, 100, 100, 30)], "danger"],
  ] as const)
    test(`its tone: ${name}`, async ({ page, api }) => {
      api.logs = [...logs];
      await openApp(page);
      await expect(banner(page)).toHaveAttribute("data-tone", tone);
      await expect(page.locator("#status-banner-text")).toHaveText(/\d/);
      // Read out, with where it leads: it used to be only "Open Ollie".
      await expect(banner(page)).toHaveAccessibleName(/\d.* Open Ollie$/);
    });

  test("a tap opens Ollie", async ({ page, api: _api }) => {
    await openApp(page);
    await banner(page).click();
    await expect(page.locator("#ai-coach-sheet")).toBeVisible();
  });

  test("so does a key, the first time too", async ({ page, api: _api }) => {
    await openApp(page);
    await banner(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#ai-coach-sheet")).toBeVisible();
  });
});

test.describe("End day", () => {
  test("shows the day's numbers, and only Done ends it", async ({ page, api }) => {
    api.logs = [food("Lunch", 1300, 100, 120, 30, 8)];
    api.waterEntries = [{ id: "a", amount_ml: 1250, log_date: NOW.slice(0, 10), logged_at: NOW }] as MockApi["waterEntries"];
    await openApp(page);
    await page.locator("#end-day-btn").click();
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).getByRole("heading", { level: 2 })).toHaveText("Today's summary");
    for (const [id, value] of [["calories", "1,300 / 2,200"], ["protein", "100 / 150g"], ["carbs", "120 / 240g"], ["fats", "30 / 70g"], ["fiber", "8 / 30g"], ["water", "1,250 / 2,500 ml"]]) await expect(page.locator(`#end-day-${id}`)).toHaveText(value as string);
    await expect(sheet(page).locator(".end-day-stat-label")).toHaveText(["Calories", "Protein", "Carbs", "Fats", "Fiber", "Water"]);
    await sheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(sheet(page)).toBeHidden();
    expect(api.calls).not.toContain("POST /day/end");
  });

  test("ended: says so, closes new logging, and can be reopened", async ({ page, api }) => {
    await openApp(page);
    await expect(page.locator("#journal-empty-actions")).toBeVisible();
    await expect(page.locator("#end-day-btn")).not.toHaveClass(/pop-in/);
    await page.locator("#end-day-btn").click();
    await page.locator("#end-day-done-btn").click();
    await expect(sheet(page)).toBeHidden();
    await expect(toast(page)).toContainText("Day ended");
    await expect(page.locator("#status-banner-text")).toHaveText("That's today done. Tomorrow: 2,200 kcal and 150 g of protein.");
    await expect(banner(page)).toHaveAttribute("data-tone", "info");
    await expect(banner(page)).toHaveAttribute("data-face", "asleep");
    await expect(page.locator("#end-day-btn")).toBeHidden();
    await expect(page.locator("#reopen-day-btn")).toHaveText("Reopen day");
    await expect(page.locator("#reopen-day-btn")).toHaveClass(/pop-in/);
    await expect(page.locator("#journal-empty-actions")).toBeHidden();
    await page.locator("#reopen-day-btn").click();
    await expect(toast(page)).toContainText("Day reopened");
    await expect(page.locator("#reopen-day-btn")).toBeHidden();
    await expect(page.locator("#end-day-btn")).toHaveClass(/pop-in/);
    await expect(page.locator("#status-banner-text")).not.toContainText("today done");
    expect(api.calls.filter((c) => c.startsWith("POST /day"))).toEqual(["POST /day/end", "POST /day/reopen"]);
  });

  test("a failure leaves the day as it was, and can be tried again", async ({ page, api }) => {
    await openApp(page);
    api.failWith.set("POST /day/end", { status: 500, detail: "No luck" });
    await page.locator("#end-day-btn").click();
    await page.locator("#end-day-done-btn").click();
    await expect(toast(page)).toContainText("No luck");
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator("#end-day-done-btn")).toBeEnabled();
    api.failWith.clear();
    api.failWith.set("POST /day/reopen", { status: 500, detail: "Not now" });
    await page.locator("#end-day-done-btn").click();
    await expect(sheet(page)).toBeHidden();
    await page.locator("#reopen-day-btn").click();
    await expect(toast(page)).toContainText("Not now");
    await expect(page.locator("#reopen-day-btn")).toBeEnabled();
  });

  test("one tap, one request", async ({ page, api }) => {
    let release = () => {};
    api.holding.set("POST /day/end", new Promise((resolve) => {
      release = () => resolve();
    }));
    await openApp(page);
    await page.locator("#end-day-btn").click();
    await page.locator("#end-day-done-btn").click();
    await expect(page.locator("#end-day-done-btn")).toBeDisabled();
    release();
    await expect(sheet(page)).toBeHidden();
    expect(api.calls.filter((c) => c === "POST /day/end")).toHaveLength(1);
  });
});

test.describe("in Romanian", () => {
  test.use({ lang: "ro" });
  test("all of it", async ({ page, api }) => {
    api.logs = [food("Lunch", 2500, 180)];
    await openApp(page);
    await expect(page.locator("#ring-label")).toHaveText("kcal peste");
    await expect(page.locator(".macro-name")).toHaveText(["Proteine", "Carbohidrați", "Grăsimi", "Fibre"]);
    await expect(page.locator("#protein-warning")).toHaveAccessibleName("30g peste obiectivul de proteine — obiectiv atins");
    await page.locator("#end-day-btn").click();
    await expect(sheet(page).getByRole("heading", { level: 2 })).toHaveText("Rezumatul zilei");
    await expect(page.locator("#end-day-done-btn")).toHaveText("Gata — pe mâine");
  });
});

for (const [lang, width, height] of [["ro", 412, 860], ["en", 412, 860], ["ro", 360, 800], ["ro", 320, 640], ["ro", 280, 653]] as const)
  test.describe(`${lang} at ${width}`, () => {
    test.use({ lang, viewport: { width, height } });
    test("no macro is cut, whatever its figures, and the ring is as it was", async ({ page, api }) => {
      api.targets = { ...api.targets, daily_protein: 220, daily_carbs: 1050 } as MockApi["targets"];
      api.logs = [food("Feast", 1500, 1234, 1180, 135, 142)];
      await openApp(page);
      await expect(page.locator("#carbs-current")).toHaveText(lang === "ro" ? "1.180" : "1,180");
      const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".macro-cell, .macro-name, .macro-amount")].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
      expect(cut).toEqual([]);
      expect((await page.locator("#ring-wrap").boundingBox())?.width).toBe(width > 360 ? 210 : 182);
    });
  });

test.describe("a usual phone", () => {
  test.use({ lang: "ro", viewport: { width: 412, height: 860 } });
  test("opens with the water and what Ollie says above the bar", async ({ page, api }) => {
    api.logs = [food("Prânz", 1210, 85, 143, 29, 12)]; // three lines of Ollie's words
    await openApp(page);
    await expect(page.locator("#water-add-btn")).toBeVisible();
    const bottom = async (selector: string) => {
      const box = (await page.locator(selector).boundingBox()) as { y: number; height: number };
      return box.y + box.height;
    };
    const bar = ((await page.locator(".bottom-nav").boundingBox()) as { y: number }).y;
    expect(await bottom("#status-banner")).toBeLessThanOrEqual(bar);
    // Nearer than this, every frame of the water has the bar's blur computed
    // again; and a card that blurs beside it would pass it on.
    expect(await bottom("#water-capsule")).toBeLessThanOrEqual(bar - 110);
    const blurring = () => page.evaluate(() => [".gauge-cluster", ".water-card", ".ollie-bubble"].filter((s) => /blur/.test(getComputedStyle(document.querySelector(s) as Element).backdropFilter)));
    expect(await blurring()).toEqual([]);
  });
});

test("signed out, nothing of the day stays in the page", async ({ page, api }) => {
  api.logs = [food("Secret snack", 1100, 30)];
  await openApp(page);
  await expect(page.locator("#cal-remaining")).toHaveText("1,100");
  await top(page, "protein").click();
  await expect(detail(page, "protein")).toContainText("Secret snack");
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect(detail(page, "protein")).not.toContainText("Secret snack");
  await expect(page.locator("#cal-consumed-of-target")).not.toContainText("1100");
});

test("a tap on the ring opens the targets", async ({ page, api: _api }) => {
  await openApp(page);
  await page.getByRole("button", { name: /kcal left/ }).click();
  const targets = page.locator("#accordion-targets");
  await expect(targets.locator("#accordion-targets-btn")).toHaveAttribute("aria-expanded", "true");
  await expect(targets.getByRole("button", { name: "Save targets" })).toBeInViewport();
  await page.keyboard.press("Escape");
  await page.locator("#settings-btn").click(); // the gear still opens it folded
  await expect(targets.locator("#accordion-targets-btn")).toHaveAttribute("aria-expanded", "false");
});
