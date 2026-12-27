// The Progress milestones: the shelf, the badge sheet and the unlock moment.
// The week helpers: ./progressWeek.ts.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test, workoutSession } from "./fixtures";
import { dateAgo, food, seed } from "./progressWeek";

type Schemas = components["schemas"];
type Api = { logs: Schemas["DailyLogResponse"][]; trends: Schemas["TrendsResponse"]; weights: Schemas["WeightLogResponse"][] };

const shelf = (page: Page) => page.locator("#milestones-groups");
const badge = (page: Page, key: string) => page.locator(`.milestone-badge[data-key="${key}"]`);
const sheet = (page: Page) => page.locator("#milestone-detail-sheet");

const weight = (id: string, kg: number, daysAgo: number): Schemas["WeightLogResponse"] => ({
  id,
  weight_kg: kg,
  logged_at: `${dateAgo(daysAgo)}T07:00:00Z`,
});
const measurement = (id: string, daysAgo: number): Schemas["MeasurementResponse"] => ({
  id,
  name: "Waist",
  value: 80,
  unit: "cm",
  logged_at: `${dateAgo(daysAgo)}T08:00:00Z`,
  created_at: `${dateAgo(daysAgo)}T08:00:00Z`,
});

/** One snack today, ten weigh-ins, four measurements, two workouts and one
 *  tap on Ollie: a shelf with something in every part of it. */
function mixed(api: Api & { measurements: Schemas["MeasurementResponse"][]; sessions: Schemas["WorkoutSessionResponse"][] }) {
  seed(api, [food("Snack", 0, 500, 10, 60, 20, 2)]);
  api.weights = Array.from({ length: 10 }, (_, i) => weight(`w${i}`, 80, i + 1));
  api.measurements = Array.from({ length: 4 }, (_, i) => measurement(`m${i}`, i + 1));
  api.sessions = [workoutSession("a", 1, [["Bench Press", "Chest"]]), workoutSession("b", 2, [["Squat", "Legs"]])];
}

/** Records every toast and every confetti burst from the first paint on. */
async function watchCelebrations(page: Page, taps = 0) {
  await page.addInitScript((tapCount) => {
    try {
      localStorage.setItem("ollieTapCount", String(tapCount));
    } catch {
      // about:blank
    }
    const w = window as unknown as { __toasts: string[]; __confetti: number };
    w.__toasts = [];
    w.__confetti = 0;
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n instanceof HTMLCanvasElement && n.classList.contains("confetti-canvas")) w.__confetti++;
        }
      }
      const text = document.getElementById("toast")?.textContent?.trim();
      if (text && w.__toasts[w.__toasts.length - 1] !== text) w.__toasts.push(text);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, taps);
}
const celebrations = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __toasts: string[]; __confetti: number };
    return { toasts: w.__toasts.filter((t) => t.startsWith("Achievement") || t.startsWith("Realizare")), confetti: w.__confetti };
  });

async function openProgress(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator("#view-progress")).toBeVisible();
  await expect(page.locator("#progress-skeleton")).toBeHidden();
}

test.describe("Progress → the milestone shelf", () => {
  test("closest first with their count, a divider, the earned in order, then the rest by progress", async ({ page, api }) => {
    mixed(api);
    await watchCelebrations(page, 1);
    await openProgress(page);
    await expect(shelf(page).locator(".milestone-badge")).toHaveCount(24);
    const order = await shelf(page)
      .locator(":scope > *")
      .evaluateAll((els) => els.map((el) => (el.classList.contains("milestone-shelf-divider") ? "|" : (el as HTMLElement).dataset.key)));
    expect(order.slice(0, 13)).toEqual([
      "bodyTracker", // 4/5
      "wellRounded", // 3/4: a weigh-in, a measurement, a workout
      "trackingPro", // 10/20
      "|",
      "firstLog",
      "firstWeighIn",
      "firstWorkout",
      "ollieFirstHello",
      "ollieChef",
      "weightVeteran", // .2, ties keep the definition order
      "precisionTracker",
      "consistentLifter",
      "heavyHitter", // 960 kg of 10,000
    ]);
    await expect(shelf(page).locator(".milestone-badge.is-closest .milestone-badge-progress")).toHaveText(["4/5", "3/4", "10/20"]);
    await expect(shelf(page).locator(".milestone-badge-progress")).toHaveCount(3);
    await expect(shelf(page).locator(".milestone-badge.earned")).toHaveCount(5);
    await expect(badge(page, "weightVeteran")).toHaveClass(/has-progress/);
    await expect(badge(page, "streak7")).not.toHaveClass(/has-progress/);
    await expect(badge(page, "bodyTracker")).toHaveAttribute("style", /--progress: 0\.800/);
    await expect(badge(page, "firstLog")).toHaveAttribute("data-tier", "bronze");
    // Each badge is a named button.
    await expect(page.getByRole("button", { name: "Tracking Pro, Not yet earned — 10/20" })).toBeVisible();
    await expect(page.getByRole("button", { name: "First Log, Earned" })).toBeVisible();
    await expect(page.locator("#consistency-score-stat")).toHaveText("Consistency 5/100");
  });

  test("the first shelf plays the entrance and celebrates nothing it already holds", async ({ page, api }) => {
    mixed(api);
    await watchCelebrations(page, 1);
    await openProgress(page);
    await expect(badge(page, "firstLog")).toHaveClass(/entering/);
    await expect(shelf(page).locator(".just-earned")).toHaveCount(0);
    expect(await celebrations(page)).toEqual({ toasts: [], confetti: 0 });
  });

  test("swiped to, its card stays, and its badges come in the first time only", async ({ page, api }) => {
    mixed(api);
    await page.addInitScript(() => {
      const w = window as unknown as { __played: string[] };
      w.__played = [];
      document.addEventListener("animationstart", (e) => (e.target as Element).closest("#milestones-card") && w.__played.push(e.animationName), true);
    });
    await openApp(page);
    await expect(shelf(page).locator(".milestone-badge").first()).toBeAttached({ timeout: 15_000 });
    const swipe = async (from: number, to: number) => {
      await page.evaluate(() => {
        (window as unknown as { __played: string[] }).__played = [];
      });
      await page.mouse.move(from, 300);
      await page.mouse.down();
      await page.mouse.move(to, 300, { steps: 8 });
      await page.mouse.up();
    };
    const played = () => page.evaluate(() => [...new Set((window as unknown as { __played: string[] }).__played)]);
    await swipe(330, 60);
    await expect(badge(page, "firstLog")).not.toHaveClass(/entering/, { timeout: 5000 });
    expect(await played()).toEqual(["milestone-enter"]);
    await swipe(60, 330);
    await expect(page.locator("#view-progress")).toBeHidden();
    await swipe(330, 60);
    await expect(page.locator("#view-dashboard")).toBeHidden();
    await page.waitForTimeout(300);
    expect(await played()).toEqual([]);
  });

  test("the consistency score counts the streak", async ({ page, api }) => {
    seed(api);
    await openProgress(page);
    // Streak 3 (today is not over; three days on target; two misses in a
    // row end it), 3 of 7 days adherent, 5 logged.
    await expect(page.locator("#consistency-score-stat")).toHaveText("Consistency 52/100");
  });

  test("the score and the ⓘ do not run into each other at 280 px", async ({ page, api }) => {
    await page.setViewportSize({ width: 280, height: 653 });
    seed(api);
    await openProgress(page);
    const gap = await page.locator("#consistency-score-stat").evaluate((pill) => {
      pill.textContent = "Consecvență 100/100"; // the longest it gets
      const info = document.querySelector('.card-info-btn[data-info-key="achievements"]') as HTMLElement;
      return info.getBoundingClientRect().left - pill.getBoundingClientRect().right;
    });
    expect(gap).toBeGreaterThanOrEqual(0);
  });

  test("nothing at all: every badge locked, no closest row, no divider", async ({ page, api: _api }) => {
    await openProgress(page);
    await expect(shelf(page).locator(".milestone-badge")).toHaveCount(24);
    await expect(shelf(page).locator(".earned, .is-closest, .milestone-shelf-divider")).toHaveCount(0);
    await expect(shelf(page).locator(".milestone-badge").first()).toHaveAttribute("data-key", "firstLog");
    await expect(page.locator("#consistency-score-stat")).toHaveText("Consistency 0/100");
  });

  test("a food logged on the dashboard unlocks two badges: one toast, two bursts, once", async ({ page, api }) => {
    await watchCelebrations(page);
    await openProgress(page);
    await expect(badge(page, "firstLog")).not.toHaveClass(/earned/);
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.locator("#fab-add").click();
    await page.locator("#opt-manual").click();
    const manual = page.locator("#manual-sheet");
    await manual.locator("#manual-name").fill("Greek yogurt");
    const field = (name: string) => manual.locator(`.ingredient-input[data-field="${name}"]`).first();
    await field("weight_g").fill("200");
    await field("protein").fill("20");
    await field("carbs").fill("7");
    await field("fats").fill("4");
    await field("calories").fill("146");
    await manual.locator("#manual-submit-btn").click();
    await expect(manual).toBeHidden();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(badge(page, "firstLog")).toHaveClass(/earned/);
    await expect(badge(page, "firstLog")).toHaveClass(/just-earned/);
    await expect(badge(page, "ollieChef")).toHaveClass(/just-earned/);
    await expect(badge(page, "firstLog")).not.toHaveClass(/entering/);
    await expect.poll(() => celebrations(page)).toEqual({ toasts: ["Achievement unlocked: First Log"], confetti: 2 });
    // Another paint of the same shelf (a language round trip) celebrates nothing more.
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /Română/ }).click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /English/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings-sheet")).toBeHidden();
    expect(await celebrations(page)).toEqual({ toasts: ["Achievement unlocked: First Log"], confetti: 2 });
    // A reload starts a fresh shelf: earned, not just earned, no celebration.
    await page.reload();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(badge(page, "firstLog")).toHaveClass(/earned/);
    await expect(shelf(page).locator(".just-earned")).toHaveCount(0);
    expect(await celebrations(page)).toEqual({ toasts: [], confetti: 0 });
  });

  test("a mouse tilts the badge under it and lets go when it leaves", async ({ page, api }) => {
    mixed(api);
    await openProgress(page);
    const target = badge(page, "trackingPro");
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error("no box");
    // Inside the rounded corners, and two moves so the second is a move within the badge.
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.3);
    await expect(target).toHaveClass(/tilting/);
    await expect(target).toHaveAttribute("style", /perspective\(700px\) rotateX\(/);
    await page.mouse.move(box.x - 200, box.y - 200);
    await expect(target).not.toHaveClass(/tilting/);
    await expect(target).not.toHaveAttribute("style", /perspective/);
  });
});

test.describe("Progress → a milestone's sheet", () => {
  test("a locked badge: its tier, what it asks, and how far along it is; Escape closes it", async ({ page, api }) => {
    mixed(api);
    await openProgress(page);
    await badge(page, "trackingPro").click();
    const dialog = page.getByRole("dialog", { name: "Tracking Pro" });
    await expect(dialog).toBeVisible();
    await expect(sheet(page).locator("#milestone-detail-icon")).toHaveText("📈");
    await expect(sheet(page).locator("#milestone-detail-icon")).not.toHaveClass(/earned/);
    await expect(sheet(page).locator("#milestone-detail-tier")).toHaveText("🥈 Silver");
    await expect(sheet(page).locator("#milestone-detail-tier")).toHaveAttribute("data-tier", "silver");
    await expect(sheet(page).locator("#milestone-detail-title")).toHaveText("Tracking Pro");
    await expect(sheet(page).locator("#milestone-detail-status")).toHaveText("Not yet earned");
    await expect(sheet(page).locator("#milestone-detail-desc")).not.toBeEmpty();
    await expect(sheet(page).locator("#milestone-detail-progress-label")).toHaveText("10 / 20");
    await expect(sheet(page).locator("#milestone-detail-progress-fill")).toHaveAttribute("style", /scaleX\(0\.5\)/);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toBeHidden();
  });

  test("an earned badge from the keyboard, and the close button", async ({ page, api }) => {
    mixed(api);
    await openProgress(page);
    await badge(page, "firstWeighIn").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "First Weigh-In" })).toBeVisible();
    await expect(sheet(page).locator("#milestone-detail-status")).toHaveText("Earned");
    await expect(sheet(page).locator("#milestone-detail-status")).toHaveClass(/earned/);
    await expect(sheet(page).locator("#milestone-detail-icon")).toHaveClass(/earned/);
    await expect(sheet(page).locator("#milestone-detail-tier")).toHaveText("🥉 Bronze");
    // Ten weigh-ins against a target of one: shown capped.
    await expect(sheet(page).locator("#milestone-detail-progress-label")).toHaveText("1 / 1");
    await sheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(sheet(page)).toBeHidden();
    await badge(page, "heavyHitter").focus();
    await page.keyboard.press(" ");
    await expect(page.getByRole("dialog", { name: "Heavy Hitter" })).toBeVisible();
    await expect(sheet(page).locator("#milestone-detail-progress-label")).toHaveText("960 / 10,000");
    await expect(sheet(page).locator("#milestone-detail-tier")).toHaveText("🥇 Gold");
  });

  test("the info button opens the card's own explainer", async ({ page, api }) => {
    mixed(api);
    await openProgress(page);
    await page.getByRole("button", { name: "About milestones" }).click();
    const info = page.locator("#card-info-sheet-overlay");
    await expect(info).toBeVisible();
    await expect(page.locator("#card-info-sheet-title")).toHaveText("Milestones");
    await page.keyboard.press("Escape");
    await expect(info).toBeHidden();
    await expect(sheet(page)).toBeHidden();
  });
});

test.describe("Progress → milestones in Romanian", () => {
  test.use({ lang: "ro" });
  test("the card, the badges' names and the sheet", async ({ page, api }) => {
    mixed(api);
    await openProgress(page);
    await expect(page.locator("#milestones-card-title")).toHaveText("Realizări");
    await expect(page.locator("#consistency-score-stat")).toHaveText("Consecvență 5/100");
    await expect(page.getByRole("button", { name: "Prima înregistrare, Obținut" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Despre realizări" })).toBeVisible();
    await badge(page, "trackingPro").click();
    await expect(page.getByRole("dialog", { name: "Expert în monitorizare" })).toBeVisible();
    await expect(sheet(page).locator("#milestone-detail-tier")).toHaveText("🥈 Argint");
    await expect(sheet(page).locator("#milestone-detail-status")).toHaveText("Neobținut încă");
  });
});

test.describe("Progress → milestones: a language switch", () => {
  test("the card, every badge and an open sheet follow the language", async ({ page, api }) => {
    mixed(api);
    await openProgress(page);
    await badge(page, "trackingPro").click();
    await expect(sheet(page).locator("#milestone-detail-title")).toHaveText("Tracking Pro");
    await page.keyboard.press("Escape");
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /Română/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await expect(page.locator("#milestones-card-title")).toHaveText("Realizări");
    await expect(page.locator("#consistency-score-stat")).toHaveText("Consecvență 5/100");
    await expect(badge(page, "trackingPro").locator(".milestone-badge-label")).toHaveText("Expert în monitorizare");
    await expect(badge(page, "firstLog")).toHaveAttribute("aria-label", "Prima înregistrare, Obținut");
    await badge(page, "trackingPro").click();
    await expect(sheet(page).locator("#milestone-detail-status")).toHaveText("Neobținut încă");
  });
});

test.describe("Progress → milestones at sign-out", () => {
  test("nothing of this account stays on the shelf", async ({ page, api }) => {
    mixed(api);
    await openProgress(page);
    // No tap on Ollie in this one: four, not five.
    await expect(shelf(page).locator(".milestone-badge.earned")).toHaveCount(4);
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(shelf(page).locator(".milestone-badge")).toHaveCount(0);
    await expect(page.locator("#consistency-score-stat")).toHaveText("");
  });
});
