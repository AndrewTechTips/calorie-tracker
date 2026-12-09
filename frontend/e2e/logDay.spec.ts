// "Which day is this going into?": the day pill on the manual and scan
// sheets. Written against the legacy js/logDayPicker.js first, so the React
// port has to match it.
import type { Page, Request } from "@playwright/test";
import { expect, openApp, test } from "./fixtures";
import { dateAgo, seed } from "./progressWeek";

const TODAY = new Date().toISOString().slice(0, 10);
const NOW = `${TODAY}T09:00:00Z`;

/** The window the picker offers, oldest first, as "YYYY-MM-DD". */
function windowDays(today = TODAY) {
  const base = new Date(`${today}T00:00:00`);
  return Array.from({ length: 7 }, (_v, i) => {
    const d = new Date(base);
    d.setDate(base.getDate() - (6 - i));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
}
const DAYS = windowDays();
const YESTERDAY = DAYS[5] as string;
const THREE_AGO = DAYS[3] as string;
const at = (s: string) => new Date(`${s}T00:00:00`);
const short = (s: string, locale = "en-US") => at(s).toLocaleDateString(locale, { month: "short", day: "numeric" });

function logBodies(page: Page) {
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (r: Request) => {
    if (r.method() === "POST" && new URL(r.url()).pathname.endsWith("/logs")) bodies.push(r.postDataJSON());
  });
  return bodies;
}

async function openManual(page: Page) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  await expect(page.locator("#manual-sheet")).toBeVisible();
}

const picker = (page: Page, id = "manual-day-picker") => page.locator(`#${id}`);
const pill = (page: Page, id?: string) => picker(page, id).locator(".log-day-pill");
const chips = (page: Page, id?: string) => picker(page, id).locator(".log-day-chip");

test.describe("the manual sheet", () => {
  test("starts on today; the chips are the last seven days, today last and picked", async ({ page, api: _api }) => {
    await openApp(page);
    await openManual(page);
    await expect(picker(page)).toBeVisible();
    await expect(picker(page)).toHaveClass(/log-day-picker/);
    await expect(pill(page)).toHaveText(`Today · ${short(TODAY)}`);
    await expect(pill(page)).not.toHaveClass(/is-past/);
    await expect(pill(page)).toHaveAttribute("aria-expanded", "false");
    await expect(pill(page)).toHaveAttribute("aria-label", `Logging to Today, ${short(TODAY)} — change the day`);
    await expect(picker(page).locator(".log-day-options")).toBeHidden();

    await pill(page).click();
    await expect(pill(page)).toHaveAttribute("aria-expanded", "true");
    await expect(picker(page)).toHaveClass(/open/);
    const options = picker(page).locator(".log-day-options");
    await expect(options).toBeVisible();
    await expect(pill(page)).toHaveAttribute("aria-controls", "manual-day-picker-options");
    await expect(options).toHaveAttribute("id", "manual-day-picker-options");
    await expect(picker(page).locator(".log-day-chips")).toHaveAttribute("role", "radiogroup");
    await expect(picker(page).locator(".log-day-chips")).toHaveAttribute("aria-label", "Choose the day to log to");
    await expect(picker(page).locator(".log-day-hint")).toHaveText("You can add meals to any of the last 7 days.");
    await expect(chips(page)).toHaveCount(7);
    await expect(chips(page).locator(".log-day-chip-num")).toHaveText(DAYS.map((d) => String(at(d).getDate())));
    const names = DAYS.map((d, i) => (i === 6 ? "Today" : at(d).toLocaleDateString("en-US", { weekday: "short" })));
    await expect(chips(page).locator(".log-day-chip-name")).toHaveText(names);
    await expect(chips(page).nth(6)).toHaveAttribute("aria-checked", "true");
    await expect(chips(page).nth(6)).toHaveClass(/active/);
    await expect(chips(page).nth(5)).toHaveAttribute("aria-checked", "false");
    await expect(chips(page).nth(5)).toHaveAttribute("role", "radio");
    await expect(chips(page).nth(5)).toHaveAttribute(
      "aria-label",
      at(YESTERDAY).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }),
    );
    // A second tap folds it away again.
    await pill(page).click();
    await expect(options).toBeHidden();
    await expect(picker(page)).not.toHaveClass(/open/);
  });

  test("picking a past day names it everywhere and logs there; the next open is back on today", async ({ page, api }) => {
    const bodies = logBodies(page);
    await openApp(page);
    await openManual(page);
    await pill(page).click();
    await chips(page).nth(5).click();
    await expect(pill(page)).toHaveText(`Yesterday · ${short(YESTERDAY)}`);
    await expect(pill(page)).toHaveClass(/is-past/);
    await expect(picker(page).locator(".log-day-options")).toBeHidden();
    await expect(page.locator("#manual-submit-btn")).toHaveText(`Log to ${short(YESTERDAY)}`);
    // An older day is named by its weekday.
    await pill(page).click();
    await chips(page).nth(3).click();
    const weekday = at(THREE_AGO).toLocaleDateString("en-US", { weekday: "long" });
    await expect(pill(page)).toHaveText(`${weekday} · ${short(THREE_AGO)}`);
    await expect(chips(page).nth(3)).toHaveAttribute("aria-checked", "true");
    await page.locator("#manual-name").fill("Late snack");
    await page.locator('#manual-ingredients-list .ingredient-input[data-field="weight_g"]').first().fill("50");
    await page.locator('#manual-ingredients-list .ingredient-input[data-field="calories"]').first().fill("150");
    await page.locator("#manual-submit-btn").click();
    await expect(page.locator("#manual-sheet")).toBeHidden();
    await expect.poll(() => api.logs.length).toBe(1);
    expect(bodies[0]).toMatchObject({ food_name: "Late snack", log_date: THREE_AGO });

    // Back to today, and picking today's chip again means "today" (no date sent).
    await openManual(page);
    await expect(pill(page)).toHaveText(`Today · ${short(TODAY)}`);
    await pill(page).click();
    await chips(page).nth(5).click();
    await pill(page).click();
    await chips(page).nth(6).click();
    await expect(pill(page)).not.toHaveClass(/is-past/);
    await expect(page.locator("#manual-submit-btn")).toHaveText("Log food");
  });

  test("editing a logged entry has no day to choose", async ({ page, api }) => {
    api.logs = [
      { id: "a", food_name: "Toast", weight_g: 60, calories: 120, protein: 5, carbs: 17, fats: 4, fiber: 2, source: "manual", saved_meal_id: null, log_date: TODAY, logged_at: NOW, ingredients: [] },
    ] as unknown as typeof api.logs;
    await openApp(page);
    await page.locator('.journal-card[data-id="a"] .journal-card-content').click();
    await expect(page.locator("#manual-sheet")).toBeVisible();
    await expect(picker(page)).toBeHidden();
  });

  test("with today ended, today is shown but cannot be picked", async ({ page, api }) => {
    seed(api);
    api.day = { ...api.day, ended: true };
    // An ended day refuses the + button; a past day's "+ Add" still opens the sheet.
    await openApp(page);
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#progress-skeleton")).toBeHidden();
    await page.locator("#bento-tile-calories").click();
    await page.locator("#day-history-list .day-history-item").nth(2).click();
    await expect(page.locator("#day-detail-sheet")).toBeVisible();
    await page.locator("#day-detail-add-btn").click();
    await expect(page.locator("#manual-sheet")).toBeVisible();
    await expect(pill(page)).toHaveText(`${at(dateAgo(2)).toLocaleDateString("en-US", { weekday: "long" })} · ${short(dateAgo(2))}`);
    await pill(page).click();
    await expect(chips(page).nth(6)).toBeDisabled();
    await expect(chips(page).nth(6)).toHaveClass(/locked/);
    await expect(chips(page).nth(6)).toHaveAttribute("title", "Day is ended — reopen it to add food.");
    await expect(chips(page).nth(5)).toBeEnabled();
    await expect(chips(page).nth(5)).toHaveAttribute("title", "");
    // Disabled means a tap does nothing.
    await chips(page).nth(6).click({ force: true });
    await expect(chips(page).nth(4)).toHaveAttribute("aria-checked", "true");
  });
});

test.describe("the scan sheet", () => {
  test("a describe result logged to a past day carries that day", async ({ page, api }) => {
    const bodies = logBodies(page);
    await openApp(page);
    await page.locator('#journal-empty-actions [data-scan-mode="describe"]').click();
    const id = "scan-day-picker";
    await expect(pill(page, id)).toHaveText(`Today · ${short(TODAY)}`);
    await pill(page, id).click();
    await chips(page, id).nth(5).click();
    await expect(pill(page, id)).toHaveText(`Yesterday · ${short(YESTERDAY)}`);
    await page.locator("#scan-describe-text").fill("two eggs and a slice of toast");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-confirm-btn")).toHaveText(`Log to ${short(YESTERDAY)}`);
    await page.locator("#scan-confirm-btn").click();
    await expect.poll(() => api.logs.length).toBe(1);
    expect(bodies[0]).toMatchObject({ log_date: YESTERDAY });
  });
});

test.describe("handed over from the manual sheet", () => {
  test("a past day picked there is the scan's day: the pill, the button and the log", async ({ page, api }) => {
    const bodies = logBodies(page);
    await openApp(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-manual").click();
    await pill(page, "manual-day-picker").click();
    await chips(page, "manual-day-picker").nth(5).click();
    await page.locator('#manual-smart-tools [data-scan-mode="describe"]').click();
    await expect(pill(page, "scan-day-picker")).toHaveText(`Yesterday · ${short(YESTERDAY)}`);
    await page.locator("#scan-describe-text").fill("two eggs");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-confirm-btn")).toHaveText(`Log to ${short(YESTERDAY)}`);
    await page.locator("#scan-confirm-btn").click();
    await expect.poll(() => api.logs.length).toBe(1);
    expect(bodies[0]).toMatchObject({ log_date: YESTERDAY });
  });
});

test.describe("in Romanian", () => {
  test.use({ lang: "ro" });
  test("the pill names the day in Romanian, capitalised", async ({ page, api: _api }) => {
    await openApp(page);
    await openManual(page);
    await expect(pill(page)).toHaveText(`Azi · ${short(TODAY, "ro-RO")}`);
    await pill(page).click();
    await chips(page).nth(3).click();
    const weekday = at(THREE_AGO).toLocaleDateString("ro-RO", { weekday: "long" });
    await expect(pill(page)).toHaveText(`${weekday.charAt(0).toLocaleUpperCase("ro-RO")}${weekday.slice(1)} · ${short(THREE_AGO, "ro-RO")}`);
    await expect(chips(page).nth(6).locator(".log-day-chip-name")).toHaveText("Azi");
  });
});
