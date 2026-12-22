// The Momentum hero, the Sunday check-in, the past-weeks rack and the
// retention note (UPGRADE_PLAN.md Phase 3.4e). The week helpers:
// ./progressWeek.ts.
import type { Page } from "@playwright/test";
import { computeMomentum } from "../src/progress/momentumMath";
import { expect, openApp, test } from "./fixtures";
import { dateAgo, food, seed, TARGET, TODAY, trendsFor, weekLogs } from "./progressWeek";

const USER_ID = "00000000-0000-4000-8000-000000000001";
const OWN_KEY = `ironlog_week_history:${USER_ID}`;
const LEGACY_KEY = "ironlog_week_history";

const hero = (page: Page) => page.locator("#momentum-hero");
const cells = (page: Page) => page.locator("#momentum-week .momentum-day");
const checkin = (page: Page) => page.locator("#sunday-checkin");
const rack = (page: Page) => page.locator("#past-weeks-list .past-week-card");

/** The local Monday of the week containing `date`. */
function monday(date: string) {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const LAST_MONDAY = monday(dateAgo(7));

/** A finished week already on the rack (`dismissed`) or still pending. */
function snapshot(key: string, onTrack: number, dismissed: boolean) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${key}T00:00:00`);
    d.setDate(d.getDate() - 7 + i);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return { date, adherent: i < onTrack, logged: i < onTrack + 1 };
  });
  return {
    key,
    startDate: days[0]?.date,
    endDate: days[6]?.date,
    savedAt: 1,
    days,
    score: 40,
    tierKey: "Rolling",
    onTrack,
    judged: 7,
    headline: { key: "progress.weekHeadlineOnTrack", vars: { count: onTrack } },
    nudgeKey: "progress.weekNudgeBuilding",
    dismissed,
    lang: "en",
  };
}

/** Seeds storage once: a reload keeps what the app wrote since. */
async function store(page: Page, entries: Record<string, unknown>) {
  await page.addInitScript((e) => {
    try {
      if (sessionStorage.getItem("__seeded")) return;
      sessionStorage.setItem("__seeded", "1");
      for (const [k, v] of Object.entries(e)) localStorage.setItem(k, JSON.stringify(v));
    } catch {
      // about:blank
    }
  }, entries);
}
const stored = (page: Page, key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), key);

/** Records every class added to the hero and to Ollie, from the first paint:
 *  the beats are one-shots, gone again within a second. */
async function watchClasses(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __classes: string[] };
    w.__classes = [];
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as Element;
        if (el.id !== "momentum-hero" && el.id !== "pulse-ollie") continue;
        for (const c of el.classList) w.__classes.push(`${el.id}.${c}`);
      }
    }).observe(document, { attributes: true, attributeFilter: ["class"], subtree: true });
  });
}
const classLog = (page: Page, id: string) =>
  page.evaluate((i) => (window as unknown as { __classes: string[] }).__classes.filter((c) => c.startsWith(`${i}.`)).map((c) => c.slice(i.length + 1)), id);

async function logMeal(page: Page, name: string, calories: string, { stay = false } = {}) {
  if (!stay) await page.locator('.nav-btn[data-view="dashboard"]').click();
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  const sheet = page.locator("#manual-sheet");
  await sheet.locator("#manual-name").fill(name);
  const field = (f: string) => sheet.locator(`.ingredient-input[data-field="${f}"]`).first();
  await field("weight_g").fill("100");
  await field("calories").fill(calories);
  await sheet.locator("#manual-submit-btn").click();
  await expect(sheet).toBeHidden();
}

async function openProgress(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator("#view-progress")).toBeVisible();
  await expect(page.locator("#progress-skeleton")).toBeHidden();
}

test.describe("Progress → the Momentum hero", () => {
  test("the score, tier, sub-line, insight and the week's marks", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    const m = computeMomentum(trendsFor(weekLogs()).days, TARGET);
    await expect(page.locator("#momentum-score")).toHaveText(String(m.score));
    await expect(page.locator("#momentum-tier")).not.toBeEmpty();
    await expect(page.locator("#momentum-sub")).toHaveText(`${m.onTrackDays} of ${m.judgedDays} days on track`);
    await expect(cells(page)).toHaveCount(7);
    // nothing, over, the short day the freeze bridged, three on target, today
    await expect
      .poll(() => cells(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-state"))))
      .toEqual(["none", "off", "grace", "on", "on", "on", "today"]);
    await expect(page.locator("#momentum-week")).toHaveAttribute(
      "aria-label",
      "This week: 3 days on track, 1 over target, 1 not logged. Today is 0% toward your calorie goal.",
    );
    await expect(page.locator("#momentum-insight-text")).not.toBeEmpty();
    // The arc agrees with the number.
    const offset = await page.locator("#momentum-dial-value").evaluate((e) => Number.parseFloat((e as SVGElement).style.strokeDashoffset));
    expect(offset).toBeCloseTo(201.06 * (1 - m.score / 100), 1);
  });

  test("an empty week says how to start", async ({ page, api: _api }) => {
    await openProgress(page);
    await expect(page.locator("#momentum-sub")).toHaveText("Log a meal to get started");
    await expect(page.locator("#momentum-insight-text")).toHaveText(/Log a meal and some water today/);
  });

  test("the entrance plays on the first open and again on the next", async ({ page, api }) => {
    seed(api);
    await watchClasses(page);
    await openProgress(page);
    await expect.poll(() => classLog(page, "momentum-hero")).toContain("is-entered");
    await expect(hero(page)).not.toHaveClass(/is-entering|is-entered/);
    const m = computeMomentum(trendsFor(weekLogs()).days, TARGET);
    await expect(page.locator("#momentum-score")).toHaveText(String(m.score));
    await page.evaluate(() => {
      (window as unknown as { __classes: string[] }).__classes = [];
    });
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect.poll(() => classLog(page, "momentum-hero")).toContain("is-entered");
    await expect(page.locator("#momentum-score")).toHaveText(String(m.score));
  });

  test("a meal logged elsewhere fills today's mark and Ollie hops on return; a rolled-back one makes him dip", async ({ page, api }) => {
    seed(api);
    await watchClasses(page);
    await openProgress(page);
    const todayFill = cells(page).last().locator(".momentum-day-fill");
    await expect(todayFill).toHaveAttribute("style", /height: 0(\.0)?%/);
    await expect.poll(() => classLog(page, "momentum-hero")).toContain("is-entered");
    await expect(hero(page)).not.toHaveClass(/is-entering|is-entered/);

    await logMeal(page, "Oats", "1100");
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(todayFill).toHaveAttribute("style", /height: 50(\.0)?%/);
    await expect.poll(() => classLog(page, "pulse-ollie")).toContain("is-reacting");
    expect(await classLog(page, "pulse-ollie")).not.toContain("is-sulking");

    await page.route("**/logs", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, body: "{}" }) : route.fallback()));
    await logMeal(page, "Rice", "500");
    await expect(page.locator("#log-list")).not.toContainText("Rice");
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect.poll(() => classLog(page, "pulse-ollie")).toContain("is-sulking");
    await expect(todayFill).toHaveAttribute("style", /height: 50(\.0)?%/);
  });

  test("a meal logged on the tab itself swells today's mark, Ollie hops and the arc follows", async ({ page, api }) => {
    seed(api);
    await watchClasses(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __fills: number };
      w.__fills = 0;
      new MutationObserver((records) => {
        for (const r of records) if ((r.target as Element).classList?.contains("is-feeding")) w.__fills++;
      }).observe(document, { attributes: true, attributeFilter: ["class"], subtree: true });
    });
    await openProgress(page);
    await expect.poll(() => classLog(page, "momentum-hero")).toContain("is-entered");
    await expect(hero(page)).not.toHaveClass(/is-entering|is-entered/);
    await logMeal(page, "Oats", "1100", { stay: true });
    await expect(page.locator("#view-progress")).toBeVisible();
    await expect(cells(page).last().locator(".momentum-day-fill")).toHaveAttribute("style", /height: 50(\.0)?%/);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __fills: number }).__fills)).toBeGreaterThan(0);
    await expect.poll(() => classLog(page, "pulse-ollie")).toContain("is-reacting");
    const logs = [...weekLogs(), food("Oats", 0, 1100, 0, 0, 0, 0)];
    const m = computeMomentum(trendsFor(logs).days, TARGET);
    await expect(page.locator("#momentum-score")).toHaveText(String(m.score));
    const offset = await page.locator("#momentum-dial-value").evaluate((e) => Number.parseFloat((e as SVGElement).style.strokeDashoffset));
    expect(offset).toBeCloseTo(201.06 * (1 - m.score / 100), 1);
  });

  test("Ollie wears the pet's mood", async ({ page, api }) => {
    seed(api);
    // Before 10:00 the mood is the hearts' alone; later in the day today's
    // eating and drinking can make it worse (petHud.js's needMoodFor).
    await page.clock.setFixedTime(new Date(`${TODAY}T08:00:00`));
    api.pet = { hearts: 1, mood: "worried", max_hearts: 4 };
    await openProgress(page);
    await expect(page.locator("#pulse-ollie")).toHaveAttribute("data-mood", "worried");
  });
});

test.describe("Progress → the Sunday check-in and past weeks", () => {
  test("the first week is seeded silently: no check-in, no rack", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await expect(checkin(page)).toHaveCount(0);
    await expect(page.locator("#past-weeks-group")).toHaveCount(0);
    expect((await stored(page, OWN_KEY)).seededKey).toBe(monday(TODAY));
  });

  test("a new week records the last one and shows it as the check-in", async ({ page, api }) => {
    seed(api);
    await store(page, { [OWN_KEY]: { v: 1, seededKey: LAST_MONDAY, weeks: [] } });
    await openProgress(page);
    await expect(checkin(page)).toBeVisible();
    await expect(page.locator("#sunday-checkin-headline")).toHaveText("Your strongest week yet");
    await expect(page.locator("#sunday-checkin-week .momentum-day")).toHaveCount(7);
    await expect(page.locator("#past-weeks-group")).toHaveCount(0);
    const saved = await stored(page, OWN_KEY);
    expect(saved.weeks).toHaveLength(1);
    expect(saved.weeks[0]).toMatchObject({ key: monday(TODAY), endDate: TODAY, onTrack: 3, dismissed: false });
    // Per day only whether it was on target and whether anything was logged:
    // no food names, no calories.
    for (const day of saved.weeks[0].days) expect(Object.keys(day).sort()).toEqual(["adherent", "date", "logged"]);
  });

  test("Done folds the week into the rack, newest first and marked fresh", async ({ page, api }) => {
    seed(api);
    await store(page, { [OWN_KEY]: { v: 1, seededKey: LAST_MONDAY, weeks: [snapshot(LAST_MONDAY, 2, true)] } });
    await openProgress(page);
    await expect(rack(page)).toHaveCount(1);
    await page.locator("#sunday-checkin-dismiss").click();
    await expect(checkin(page)).toHaveCount(0);
    await expect(rack(page)).toHaveCount(2);
    await expect(rack(page).first()).toHaveClass(/is-fresh/);
    await expect(rack(page).nth(1)).not.toHaveClass(/is-fresh/);
    await expect(rack(page).first().locator(".past-week-card-headline")).toHaveText("Your strongest week yet");
    await expect(rack(page).first()).not.toHaveClass(/is-fresh/, { timeout: 4000 });
    expect((await stored(page, OWN_KEY)).weeks.every((w: { dismissed: boolean }) => w.dismissed)).toBe(true);
    // It stays dismissed.
    await page.reload();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(rack(page)).toHaveCount(2);
    await expect(checkin(page)).toHaveCount(0);
  });

  test("the card still leaves when its exit transition never ends", async ({ page, api }) => {
    seed(api);
    await store(page, { [OWN_KEY]: { v: 1, seededKey: LAST_MONDAY, weeks: [] } });
    await openProgress(page);
    await page.addStyleTag({ content: "#sunday-checkin { transition: none !important; }" });
    await page.locator("#sunday-checkin-dismiss").click();
    await expect(checkin(page)).toHaveCount(0);
    await expect(rack(page)).toHaveCount(1);
  });

  test("another account's weeks on this device are never shown", async ({ page, api }) => {
    seed(api);
    await store(page, {
      [OWN_KEY]: { v: 1, seededKey: monday(TODAY), weeks: [] },
      "ironlog_week_history:someone-else": { v: 1, seededKey: LAST_MONDAY, weeks: [snapshot(LAST_MONDAY, 5, false)] },
    });
    await openProgress(page);
    await expect(checkin(page)).toHaveCount(0);
    await expect(page.locator("#past-weeks-group")).toHaveCount(0);
  });

  test("the old device-wide record is adopted by this account and removed", async ({ page, api }) => {
    seed(api);
    await store(page, { [LEGACY_KEY]: { v: 1, seededKey: LAST_MONDAY, weeks: [snapshot(LAST_MONDAY, 4, true)] } });
    await openProgress(page);
    // Adopted, then today's week recorded on top of it.
    await expect(rack(page)).toHaveCount(1);
    await expect(checkin(page)).toBeVisible();
    expect(await stored(page, LEGACY_KEY)).toBeNull();
    expect((await stored(page, OWN_KEY)).weeks).toHaveLength(2);
  });

  test("the retention note names the window", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    await expect(page.locator("#progress-retention-note")).toHaveText(/Showing the last 7 days/);
  });
});

test.describe("Progress → Momentum in Romanian", () => {
  test.use({ lang: "ro" });
  test("the hero, the check-in and the rack follow the language", async ({ page, api }) => {
    seed(api);
    await store(page, { [OWN_KEY]: { v: 1, seededKey: LAST_MONDAY, weeks: [snapshot(LAST_MONDAY, 2, true)] } });
    await openProgress(page);
    await expect(page.locator("#momentum-sub")).toHaveText(/din \d+ zile în obiectiv/);
    await expect(page.locator("#sunday-checkin-dismiss")).toHaveText("Gata");
    await expect(page.locator("#past-weeks-group .progress-group-label")).toContainText("Săptămâni anterioare");
    await expect(page.locator("#progress-retention-note")).toHaveText(/Se afișează ultimele 7 zile/);
  });
});

test.describe("Progress → Momentum at sign-out", () => {
  test("the check-in, the rack and the hero's week are gone for the next account", async ({ page, api }) => {
    seed(api);
    await store(page, { [OWN_KEY]: { v: 1, seededKey: LAST_MONDAY, weeks: [snapshot(LAST_MONDAY, 2, true)] } });
    await openProgress(page);
    await expect(checkin(page)).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(checkin(page)).toHaveCount(0);
    await expect(rack(page)).toHaveCount(0);
    await expect(cells(page)).toHaveCount(0);
    await expect(page.locator("#progress-skeleton")).not.toHaveAttribute("hidden");
  });
});
