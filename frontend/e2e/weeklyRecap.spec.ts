// The "Your week" recap sheet (UPGRADE_PLAN.md Phase 3.4f): opened from the
// Sunday push's deep link and from the AI Coach's recap chip.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, test } from "./fixtures";

type Schemas = components["schemas"];
type Recap = Schemas["WeeklyRecapResponse"];

const sheet = (page: Page) => page.locator("#weekly-recap-sheet");
const body = (page: Page) => page.locator("#weekly-recap-body");

const spark: Schemas["RecapSparkPoint"][] = [
  { date: "2026-11-23", calories: 2100, logged: true, adherent: true },
  { date: "2026-11-24", calories: 2900, logged: true, adherent: false },
  { date: "2026-11-25", calories: 0, logged: false, adherent: false },
  { date: "2026-11-26", calories: 2000, logged: true, adherent: true },
  { date: "2026-11-27", calories: 2150, logged: true, adherent: true },
  { date: "2026-11-28", calories: 1500, logged: true, adherent: false },
  { date: "2026-11-29", calories: 2050, logged: true, adherent: true },
];

function recap(over: Partial<Recap> = {}, metrics: Partial<Schemas["RecapMetrics"]> = {}): Recap {
  return {
    week_start: "2026-11-23",
    week_end: "2026-11-29",
    caption: "A strong week — keep the rhythm going.",
    insights: [
      { kind: "onTargetDays", variant: "strong", family: "calories", score: 0.9, data: { hit: 4, of: 6 } },
      { kind: "weekendEffect", variant: "higher", family: "pattern", score: 0.7, data: { delta_kcal: 1250, delta_pct: 18 } },
    ],
    metrics: {
      headline: { kind: "onTarget", value: 4, of: 6 },
      spark,
      target_calories: 2100,
      target_protein: 150,
      target_water_ml: 2500,
      days_logged: 6,
      days_adherent: 4,
      adherence_pct: 67,
      avg_calories: 2117,
      avg_protein: 132,
      avg_water_ml: 2100,
      protein_hit_days: 3,
      water_hit_days: 5,
      window_days: 7,
      streak: 0,
      weigh_ins: 0,
      baseline_days: 0,
      prev_week_avg_calories: 2000,
      ...metrics,
    },
    ...over,
  };
}

/** The Sunday notification's deep link. */
async function openFromPush(page: Page) {
  await page.goto("/?view=weekly_recap");
  await expect(page.locator("#view-dashboard")).toBeVisible();
  await expect(sheet(page)).toBeVisible();
}

test.describe("the weekly recap", () => {
  test("the range, the headline, the week's bars, the caption, the insights and the cards", async ({ page, api }) => {
    // Five cards would qualify (a streak too); four are shown.
    api.recap = recap({}, { streak: 3 });
    await openFromPush(page);
    await expect(body(page).locator(".recap-eyebrow")).toHaveText("YOUR WEEK");
    await expect(body(page).locator(".recap-daterange")).toHaveText("Nov 23 – Nov 29");
    await expect(body(page).locator(".recap-hero-value")).toHaveText("4/6");
    await expect(body(page).locator(".recap-hero-of")).toHaveText("/6");
    await expect(body(page).locator(".recap-hero-label")).toHaveText("days on target");
    await expect(body(page).locator(".recap-hero-sub")).toHaveCount(0);
    const bars = body(page).locator(".recap-spark rect");
    await expect(bars).toHaveCount(7);
    expect(await bars.evaluateAll((els) => els.map((e) => e.getAttribute("class")))).toEqual([
      "recap-spark-bar recap-spark-bar--hit",
      "recap-spark-bar",
      "recap-spark-bar recap-spark-bar--empty",
      "recap-spark-bar recap-spark-bar--hit",
      "recap-spark-bar recap-spark-bar--hit",
      "recap-spark-bar",
      "recap-spark-bar recap-spark-bar--hit",
    ]);
    // The tallest bar is 2900; the scale tops out 10% above it.
    expect(await bars.nth(1).getAttribute("height")).toBe(((2900 / (2900 * 1.1)) * 52).toFixed(1));
    expect(await bars.nth(2).getAttribute("height")).toBe("3.0");
    await expect(body(page).locator(".recap-spark-target")).toHaveCount(1);
    await expect(body(page).locator(".recap-spark-caption")).toHaveText("Daily calories vs target");
    await expect(body(page).locator(".recap-caption")).toHaveText("A strong week — keep the rhythm going.");
    await expect(body(page).locator(".recap-insight-card")).toHaveText([
      "You hit your calorie target 4 of 6 logged days.",
      "Weekends ran about 1,250 kcal (18%) higher than your weekdays.",
    ]);
    await expect(body(page).locator(".recap-insight-card").first()).toHaveAttribute("data-family", "calories");
    const cards = body(page).locator(".recap-metric");
    await expect(cards).toHaveCount(4);
    await expect(cards.nth(0)).toHaveText("Avg calories2,117+117 kcal vs last week");
    await expect(cards.nth(1)).toHaveText("Days on target4/667% of them");
    await expect(cards.nth(2)).toHaveText("Protein days3/6avg 132g");
    await expect(cards.nth(3)).toHaveText("Water days5/7");
    expect(api.requests.filter((r) => r.startsWith("GET /coach/weekly-recap"))).toEqual(["GET /coach/weekly-recap?language=en"]);
  });

  test("a streak headline, and the cards' other comparisons", async ({ page, api }) => {
    api.recap = recap(
      { caption: "", insights: [] },
      {
        headline: { kind: "streak", value: 5 },
        streak: 5,
        prev_week_avg_calories: null,
        baseline_avg_calories: 2200,
        target_protein: 0,
        target_water_ml: 0,
        weigh_ins: 3,
        weight_change_kg: -0.6,
      },
    );
    await openFromPush(page);
    await expect(body(page).locator(".recap-hero-value")).toHaveText("5");
    await expect(body(page).locator(".recap-hero-label")).toHaveText("day streak");
    await expect(body(page).locator(".recap-caption")).toHaveCount(0);
    await expect(body(page).locator(".recap-insight-card")).toHaveCount(0);
    const cards = body(page).locator(".recap-metric");
    await expect(cards).toHaveText([
      "Avg calories2,117−83 kcal vs your norm",
      "Days on target4/667% of them",
      "Streak55 days",
      "Weigh-ins3−0.6 kg",
    ]);
  });

  test("a quiet week: the gentle line, no target line, the target comparison", async ({ page, api }) => {
    api.recap = recap(
      { insights: [] },
      {
        headline: { kind: "quiet", value: 1 },
        spark: spark.map((d, i) => (i === 3 ? d : { ...d, calories: 0, logged: false, adherent: false })),
        target_calories: 0,
        days_logged: 1,
        days_adherent: 1,
        avg_calories: 2000,
        prev_week_avg_calories: null,
        baseline_avg_calories: null,
        target_protein: 0,
        target_water_ml: 0,
      },
    );
    await openFromPush(page);
    await expect(body(page).locator(".recap-hero-label")).toHaveText("days logged");
    await expect(body(page).locator(".recap-hero-sub")).toHaveText("A quiet week. Next one's a clean start.");
    await expect(body(page).locator(".recap-spark-target")).toHaveCount(0);
    await expect(body(page).locator(".recap-metric").first()).toHaveText("Avg calories2,000+2,000 kcal vs target");
  });

  test("a failed load says so, and Try again loads it", async ({ page, api }) => {
    api.recap = recap();
    api.failing.add("GET /coach/weekly-recap");
    await openFromPush(page);
    await expect(body(page).locator(".recap-error")).toContainText("Couldn't load your week.");
    api.failing.delete("GET /coach/weekly-recap");
    await body(page).getByRole("button", { name: "Try again" }).click();
    await expect(body(page).locator(".recap-hero-value")).toHaveText("4/6");
  });

  test("the close button closes it", async ({ page, api }) => {
    api.recap = recap();
    await openFromPush(page);
    await expect(body(page).locator(".recap-hero-value")).toHaveText("4/6");
    await page.locator("#weekly-recap-close-btn").click();
    await expect(sheet(page)).toBeHidden();
  });

  test("a named dialog that Escape closes", async ({ page, api }) => {
    api.recap = recap();
    await openFromPush(page);
    await expect(sheet(page).getByRole("dialog")).toHaveAccessibleName("My weekly recap");
    // Focused for screen readers, but no ring around the whole sheet.
    await expect(sheet(page).getByRole("dialog")).toBeFocused();
    expect(await sheet(page).getByRole("dialog").evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("none");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
  });

  test("a second open loads the week again, and shows loading, not the last one, first", async ({ page, api }) => {
    test.slow(); // Ollie in 3D, as in onboarding.spec.ts
    api.recap = recap();
    await openFromPush(page);
    await expect(body(page).locator(".recap-hero-value")).toHaveText("4/6");
    await page.keyboard.press("Escape");
    api.recap = recap({}, { headline: { kind: "streak", value: 9 } });
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/coach/weekly-recap*", async (route) => {
      await held;
      await route.fallback();
    });
    await page.locator("#status-banner").click();
    await expect(page.locator("#ai-coach-sheet")).toBeVisible({ timeout: 10_000 });
    await page.locator(".ai-coach-suggestion-chip-recap").click();
    await expect(sheet(page)).toBeVisible();
    await expect(body(page).locator(".recap-loading")).toBeVisible();
    await expect(body(page).locator(".recap-hero-value")).toHaveCount(0);
    release();
    await expect(body(page).locator(".recap-hero-value")).toHaveText("9");
  });

  test("a recap that cannot be downloaded says so, and the next tap tries again", async ({ page, api }) => {
    test.slow(); // Ollie in 3D, as in onboarding.spec.ts
    api.recap = recap();
    // The recap's code is one of several files called mount; the coach's own
    // must still load, so only what is asked for after the tap is refused.
    await page.goto("/");
    await page.locator("#status-banner").click();
    await expect(page.locator("#ai-coach-sheet")).toBeVisible({ timeout: 10_000 });
    await page.route(/assets\/mount-/, (route) => route.abort());
    await page.locator(".ai-coach-suggestion-chip-recap").click();
    await expect(page.locator("#toast")).toContainText("Could not open this");
    await page.unroute(/assets\/mount-/);
    await page.locator(".ai-coach-suggestion-chip-recap").click();
    await expect(sheet(page)).toBeVisible();
  });

  test("opens from the AI Coach's recap chip, on top of the coach", async ({ page, api }) => {
    test.slow(); // Ollie in 3D, as in onboarding.spec.ts
    api.recap = recap();
    await page.goto("/");
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.locator("#status-banner").click();
    await expect(page.locator("#ai-coach-sheet")).toBeVisible({ timeout: 10_000 });
    await page.locator(".ai-coach-suggestion-chip-recap").click();
    await expect(sheet(page)).toBeVisible();
    await expect(body(page).locator(".recap-hero-value")).toHaveText("4/6");
    const z = await page.evaluate(() =>
      ["weekly-recap-sheet", "ai-coach-sheet"].map((id) => Number(getComputedStyle(document.getElementById(id) as Element).zIndex)),
    );
    expect(z[0]).toBeGreaterThan(z[1] as number);
    await page.locator("#weekly-recap-close-btn").click();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator("#ai-coach-sheet")).toBeVisible();
  });
});

test.describe("the weekly recap in Romanian", () => {
  test.use({ lang: "ro" });
  test("follows the language, and asks for it", async ({ page, api }) => {
    api.recap = recap();
    await openFromPush(page);
    await expect(body(page).locator(".recap-daterange")).toHaveText("23 nov. – 29 nov.");
    await expect(body(page).locator(".recap-metric").first().locator(".recap-metric-label")).not.toHaveText("Avg calories");
    expect(api.requests.filter((r) => r.startsWith("GET /coach/weekly-recap"))).toEqual(["GET /coach/weekly-recap?language=ro"]);
  });
});

test.describe("the week as a picture", () => {
  const canShare = (page: Page, outcome: "ok" | "AbortError" | "NotAllowedError") =>
    page.addInitScript((how) => {
      const w = window as unknown as { __shared: unknown[] };
      w.__shared = [];
      Object.defineProperty(navigator, "canShare", { value: () => true });
      Object.defineProperty(navigator, "share", {
        value: async ({ files, title }: { files: File[]; title: string }) => {
          const image = await createImageBitmap(files[0] as File);
          w.__shared.push([files[0]?.name, files[0]?.type, image.width, image.height, title]);
          if (how !== "ok") throw new DOMException("no", how);
        },
      });
    }, outcome);
  const shared = (page: Page) => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared);

  test("goes to the phone's share sheet; closing that says nothing", async ({ page, api, consoleErrors }) => {
    api.recap = recap({}, { streak: 3 });
    await canShare(page, "AbortError");
    await openFromPush(page);
    await page.locator("#recap-share-btn").click();
    await expect.poll(() => shared(page)).toEqual([["iron-log.png", "image/png", 1080, 1920, "My week"]]);
    await expect(page.locator("#recap-share-btn")).toBeEnabled();
    await expect(page.locator("#toast")).toBeHidden();
    expect(consoleErrors).toEqual([]);
  });

  test("is saved where there is nothing to share with, or it refuses", async ({ page, api }) => {
    api.recap = recap();
    await canShare(page, "NotAllowedError");
    await openFromPush(page);
    const download = page.waitForEvent("download");
    await page.locator("#recap-share-btn").click();
    expect((await download).suggestedFilename()).toBe("iron-log.png");
    await expect(page.locator("#toast")).toContainText("Image saved.");
  });

  test("a quiet week has none", async ({ page, api }) => {
    api.recap = recap({}, { headline: { kind: "quiet", value: 1, of: 7 } });
    await openFromPush(page);
    await expect(body(page).locator(".recap-hero-value")).toBeVisible();
    await expect(page.locator("#recap-share-btn")).toHaveCount(0);
  });
});
