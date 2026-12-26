// The first-run onboarding, the First steps card and the tab tips
// (UPGRADE_PLAN.md 2.6), end to end on the production build against the
// mocked API.
//
// OB_SHOTS=<dir> also saves a screenshot of every step, for reviewing the
// design by eye in each theme and language.
import type { Page } from "@playwright/test";
import { expect, fakePush, horizontalOverflow, type MockApi, openApp, test } from "./fixtures";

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

async function newAccountWithPush(page: Page, api: MockApi) {
  newAccount(api);
  await fakePush(page);
}

async function laterTwice(page: Page) {
  await expect(page.getByRole("heading", { name: "What did you last eat?" })).toBeVisible();
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByRole("heading", { name: "Want a nudge each day?" })).toBeVisible();
  await page.getByRole("button", { name: "Later" }).click();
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
    await newAccountWithPush(page, api);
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
    await page.getByRole("button", { name: "Looks good" }).click();

    // Saved at the payoff; the flow carries on to the first log.
    await expect(page.getByRole("heading", { name: "What did you last eat?" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Back" })).toHaveCount(0);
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
    await shot(page, "6-log");

    // A common food logs straight away, through the app's own log path.
    await ob(page).getByRole("button", { name: /^Banana/ }).click();
    await expect(page.getByRole("heading", { name: "Logged. Good start." })).toBeVisible();
    await expect(page.locator(".ob-ring-value")).toHaveText("2,102");
    await expect(ob(page)).toContainText("105 kcal in, 2,102 to go today.");
    await expect.poll(() => api.logs.map((l) => [l.food_name, l.calories, l.source])).toEqual([["Banana", 105, "manual"]]);
    await shot(page, "7-logged");
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page.getByRole("heading", { name: "Want a nudge each day?" })).toBeVisible();
    await ob(page).getByLabel("Remind me at").fill("08:30");
    await expect(ob(page).locator(".ob-notif-time")).toHaveText("08:30");
    await shot(page, "8-reminder");
    await page.getByRole("button", { name: "Turn on reminders" }).click();

    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator("#app")).not.toHaveAttribute("inert", "");
    expect(api.writes.find((w) => w.key === "PUT /notifications/preferences")?.body).toMatchObject({
      push_enabled: true,
      daily_reminder_enabled: true,
      reminder_mode: "fixed",
      daily_reminder_time: "08:30",
      language: "en",
    });
    expect(api.writes.some((w) => w.key === "POST /notifications/subscribe")).toBe(true);

    // The first week's card takes over on the dashboard, the meal already done.
    await expect(page.getByRole("heading", { name: "Your first week" })).toBeVisible();
    await expect(page.locator(".fs")).toContainText("1 of 7");
    await shot(page, "9-first-steps");
    // Finished: a reload goes straight to the dashboard.
    await page.reload();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(dialog(page)).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });

  test("a failed save keeps the numbers on screen with a retry", async ({ page, api }) => {
    newAccount(api);
    api.targetsWriteFails = true;
    await page.goto("/");
    await answerEverything(page);
    await page.getByRole("button", { name: "Looks good" }).click();
    await expect(page.getByRole("alert")).toHaveText("Couldn't save. Check your connection and try again.");
    await expect(page.getByRole("heading", { name: "Your day, in numbers" })).toBeVisible();
    expect(api.calls).not.toContain("POST /targets/onboarding-complete");

    api.targetsWriteFails = false;
    await page.getByRole("button", { name: "Looks good" }).click();
    await expect(page.getByRole("heading", { name: "What did you last eat?" })).toBeVisible();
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
    await newAccountWithPush(page, api);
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
    await page.getByRole("button", { name: "Looks good" }).click();
    await laterTwice(page);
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
    await expect(page.getByRole("heading", { name: "Your first week" })).toBeVisible();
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

  test("describing a meal goes through the real scan sheet, then comes back", async ({ page, api, consoleErrors }) => {
    await newAccountWithPush(page, api);
    await page.goto("/");
    await answerEverything(page);
    await page.getByRole("button", { name: "Looks good" }).click();
    await page.getByRole("button", { name: /^Describe it/ }).click();

    // The onboarding steps aside while the sheet is up.
    await expect(page.locator("#scan-sheet")).toBeVisible();
    await expect(ob(page)).toBeHidden();
    await expect(page.locator("#app")).not.toHaveAttribute("inert", "");
    await page.locator("#scan-describe-text").fill("two eggs and a slice of toast");
    await page.locator("#scan-analyze-btn").click();
    await expect(page.locator("#scan-confirm-btn")).toBeVisible();
    await page.locator("#scan-confirm-btn").click();

    await expect(page.getByRole("heading", { name: "Logged. Good start." })).toBeVisible();
    await expect(page.locator(".ob-ring-value")).toHaveText("1,887");
    await expect(page.locator("#app")).toHaveAttribute("inert", "");
    expect(api.calls).toContain("POST /scan/describe");
    await expect.poll(() => api.logs.length).toBe(1);
    expect(consoleErrors).toEqual([]);
  });

  test("closing the scan sheet without logging returns to the same step", async ({ page, api }) => {
    await newAccountWithPush(page, api);
    await page.goto("/");
    await answerEverything(page);
    await page.getByRole("button", { name: "Looks good" }).click();
    await page.getByRole("button", { name: /^Take a photo/ }).click();
    await expect(page.locator("#scan-sheet")).toBeVisible();
    await page.locator('#scan-sheet [data-close="scan-sheet"]:visible').first().click();
    await expect(page.getByRole("heading", { name: "What did you last eat?" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "What did you last eat?" })).toBeFocused();
    expect(api.logs).toEqual([]);
  });

  test("offline, the first log offers only the common foods", async ({ page, api, context }) => {
    await newAccountWithPush(page, api);
    await page.goto("/");
    await answerEverything(page);
    await page.getByRole("button", { name: "Looks good" }).click();
    await expect(page.getByRole("button", { name: /^Describe it/ })).toBeVisible();
    await context.setOffline(true);
    await expect(ob(page)).toContainText("You're offline");
    await expect(page.getByRole("button", { name: /^Describe it/ })).toHaveCount(0);
    await expect(ob(page).getByRole("button", { name: /^Banana/ })).toBeVisible();
    await context.setOffline(false);
  });

  test("closed after the payoff, it resumes there on the next open", async ({ page, api }) => {
    await newAccountWithPush(page, api);
    await page.goto("/");
    await answerEverything(page);
    await page.getByRole("button", { name: "Looks good" }).click();
    await expect(page.getByRole("heading", { name: "What did you last eat?" })).toBeVisible();
    // The server has it as done now; this device's draft still resumes.
    expect(api.targets.onboarding_completed_at).toBeTruthy();
    await page.reload();
    await expect(page.getByRole("heading", { name: "What did you last eat?" })).toBeVisible();
    await expect(page.locator(".ob-ring-value")).toHaveText("2,207");
    await laterTwice(page);
    await expect(dialog(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(dialog(page)).toHaveCount(0);
  });

  test("a blocked notification prompt says how to fix it and still lets the user finish", async ({ page, api }) => {
    newAccount(api);
    await fakePush(page, "denied");
    await page.goto("/");
    await answerEverything(page);
    await page.getByRole("button", { name: "Looks good" }).click();
    await page.getByRole("button", { name: "Later" }).click();
    await page.getByRole("button", { name: "Turn on reminders" }).click();
    await expect(page.getByRole("alert")).toContainText("Notifications are blocked for this site.");
    expect(api.writes.some((w) => w.key === "PUT /notifications/preferences")).toBe(false);
    await page.getByRole("button", { name: "Done" }).click();
    await expect(dialog(page)).toHaveCount(0);
  });

  test("without push support the reminder step is left out", async ({ page, api }) => {
    newAccount(api);
    await page.addInitScript(() => {
      delete (window as unknown as { PushManager?: unknown }).PushManager;
    });
    await page.goto("/");
    await answerEverything(page);
    await page.getByRole("button", { name: "Looks good" }).click();
    await ob(page).getByRole("button", { name: /^2 boiled eggs/ }).click();
    await expect(page.getByRole("heading", { name: "Logged. Good start." })).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator(".fs")).toContainText("1 of 7");
  });

  test("there is no old tutorial any more", async ({ page, api }) => {
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Skip" }).click();
    await expect(page.locator("#tutorial-overlay")).toHaveCount(0);
    await page.waitForTimeout(800);
    await expect(page.locator(".tutorial-overlay, [id^='tutorial']")).toHaveCount(0);
  });

  test("fits a 320 px phone at every step", async ({ page, api }) => {
    await newAccountWithPush(page, api);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    // Measured once each step's slide-in has settled: a transform mid-flight
    // is not a layout that overflows. Waited for, not timed: a busy machine
    // may only be starting it after any fixed wait.
    const overflow = async () => {
      await expect(page.locator(".ob-panel").first()).toBeVisible();
      await page.waitForTimeout(600);
      const moving = () => page.locator(".ob").evaluate((e) => e.getAnimations({ subtree: true }).filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY).length);
      await expect.poll(moving).toBe(0);
      return page.evaluate(() => {
        const root = document.querySelector(".ob");
        if (!root) return ["no .ob"];
        return [...root.querySelectorAll<HTMLElement>("*")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1);
          })
          .map((el) => el.className.toString());
      });
    };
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
    await page.getByRole("button", { name: "Looks good" }).click();
    await expect(page.getByRole("heading", { name: "What did you last eat?" })).toBeVisible();
    expect(await overflow()).toEqual([]);
    await shot(page, "320-6-log");
    await ob(page).getByRole("button", { name: /^Bowl of porridge/ }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Want a nudge each day?" })).toBeVisible();
    expect(await overflow()).toEqual([]);
    await shot(page, "320-8-reminder");
    await expect(page.getByRole("button", { name: "Turn on reminders" })).toBeInViewport();
    expect(await horizontalOverflow(page)).toEqual([]);
  });
});

test.describe("first-run onboarding in Romanian", () => {
  test.use({ lang: "ro" });

  test("speaks Romanian throughout", async ({ page, api }) => {
    await newAccountWithPush(page, api);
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
    await page.getByRole("button", { name: "Arată bine" }).click();
    await expect(page.getByRole("heading", { name: "Ce ai mâncat ultima dată?" })).toBeVisible();
    await shot(page, "ro-6-log");
    await ob(page).getByRole("button", { name: /^Iaurt grecesc/ }).click();
    await expect(page.getByRole("heading", { name: "Notat. Un început bun." })).toBeVisible();
    await expect(ob(page)).toContainText("kcal rămase azi");
    await shot(page, "ro-7-logged");
    await page.getByRole("button", { name: "Continuă" }).click();
    await expect(page.getByRole("heading", { name: "Vrei un memento zilnic?" })).toBeVisible();
    await shot(page, "ro-8-reminder");
    await page.getByRole("button", { name: "Mai târziu" }).click();
    await expect(page.getByRole("heading", { name: "Prima săptămână" })).toBeVisible();
    expect(api.logs[0]?.food_name).toBe("Iaurt grecesc");
    expect(api.writes.find((w) => w.key === "POST /weight")?.body).toEqual({ weight_kg: 64.5 });
  });
});

test.describe("the first week", () => {
  const card = (page: Page) => page.locator(".fs");
  const goal = (page: Page, name: string) => card(page).getByRole("button", { name });

  test("a goal or two a day, ticked off by what the user does", async ({ page, api, consoleErrors: _ }) => {
    test.slow(); // Ollie in 3D is drawn by the processor here, and holds everything up
    const start = new Date();
    start.setHours(12, 0, 0, 0);
    const onDay = async (n: number) => {
      const now = new Date(start.getTime() + n * 86_400_000);
      api.day = { date: now.toISOString().slice(0, 10), ended: false };
      await page.clock.setSystemTime(now);
      await page.reload();
    };
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Skip" }).click();
    await expect(card(page)).toContainText("0 of 7");
    await expect(card(page).locator(".fs-item")).toHaveText(["Log your first meal", "Add a glass of water"]);

    await goal(page, "Add a glass of water").click();
    await expect(goal(page, "Add a glass of water, done")).toBeVisible();
    await expect(card(page)).toContainText("1 of 7");
    // Done stays done after a reload.
    await page.reload();
    await expect(card(page)).toContainText("1 of 7");

    // Days later: the next goal, whatever happened to the last one.
    await onDay(4);
    await expect(card(page).locator(".fs-item")).toHaveText(["Log your first meal", "Save a meal you eat often"]);
    await onDay(5);
    await goal(page, "Say hi to Ollie").click();
    // The coach's module loads on that first tap, so the sheet takes a moment.
    await expect(page.locator("#ai-coach-sheet")).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(goal(page, "Say hi to Ollie, done")).toBeVisible();
    await onDay(6);
    await goal(page, "See how your days add up").click();
    await expect(page.locator("#view-progress")).toBeVisible();
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await expect(goal(page, "See how your days add up, done")).toBeVisible();
    await expect(card(page)).toContainText("3 of 7");
  });

  test("the day's goals done, it says what tomorrow brings; all seven, it says goodbye", async ({ page, api }) => {
    const today = new Date().toISOString().slice(0, 10);
    const record = (done: string[], open: string[]) =>
      page.addInitScript(
        ([value]) => localStorage.setItem("ironlog_first_steps:00000000-0000-4000-8000-000000000001", value as string),
        [JSON.stringify({ done, open, day: today, days: 6, doneToday: [], hidden: false })],
      );
    api.day = { date: today, ended: false };
    await record(["meal"], ["meal", "water"]);
    await openApp(page);
    await goal(page, "Add a glass of water").click();
    await expect(card(page)).toContainText("Tomorrow: Save a meal you eat often");

    await record(["meal", "water", "favourite", "ollie", "progress", "discover"], ["train"]);
    await page.reload();
    await goal(page, "Plan a workout, or log one").click();
    await expect(page.locator("#view-train")).toBeVisible();
    // Said when they are back to read it.
    await page.waitForTimeout(500);
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await expect(card(page)).toContainText("All seven done");
    await expect(card(page)).toHaveCount(0, { timeout: 8000 });
  });

  test("Hide folds the card away, with an undo", async ({ page, api }) => {
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Skip" }).click();
    await goal(page, "Hide").click();
    await expect(page.locator(".fs-fold.is-closing")).toHaveCount(1);
    await expect(card(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(card(page)).toContainText("0 of 7");

    await goal(page, "Hide").click();
    await expect(card(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(card(page)).toHaveCount(0);
  });
});

// An account onboarded before the new flow existed (the migration stamped it
// with its sign-up time).
function existingAccount(api: MockApi) {
  api.targets.onboarding_completed_at = "2026-03-01T10:00:00Z";
  Object.assign(api.targets, { biological_sex: "male", age: 30, height_cm: 180 });
}

const whatsNew = (page: Page) => page.locator(".wn");

async function recalcToCompare(page: Page) {
  await whatsNew(page).getByRole("button", { name: "Recalculate my targets" }).click();
  // Starts at the goal with the profile filled in; no Back past it.
  await expect(page.getByRole("button", { name: "Back" })).toHaveCount(0);
  await ob(page).getByRole("radio", { name: /^Lose\ fat/ }).click();
  await expect(page.getByRole("heading", { name: "A little about you" })).toBeVisible();
  await expect(ob(page).getByLabel("Age")).toHaveValue("30");
  await expect(ob(page).getByLabel("Height")).toHaveValue("180");
  await ob(page).getByLabel("Weight").fill("80");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "See my numbers" }).click();
  await expect(page.getByRole("heading", { name: "Your numbers, recalculated" })).toBeVisible();
}

test.describe("what's new, for accounts that predate the onboarding", () => {
  test("recalculating shows both sets of numbers and keeping mine changes nothing", async ({ page, api, consoleErrors }) => {
    existingAccount(api);
    await page.goto("/");
    await expect(whatsNew(page)).toContainText("Ollie learned a few things");
    await expect(dialog(page)).toHaveCount(0);
    await shot(page, "wn-card");
    await recalcToCompare(page);
    const table = page.locator(".ob-compare");
    await expect(table.getByRole("row", { name: /^Calories 2,200 kcal/ })).toBeVisible();
    await shot(page, "wn-compare");
    // Once the stage has settled, the last row sits clear of the pinned buttons.
    const fat = table.getByRole("row", { name: /^fat /i });
    const use = page.getByRole("button", { name: "Use the new numbers" });
    await expect
      .poll(async () => {
        // To the very end, as a finger would: the footer is sticky.
        await ob(page).evaluate((node) => node.scrollTo(0, node.scrollHeight));
        const [row, button] = await Promise.all([fat.boundingBox(), use.boundingBox()]);
        return row && button ? row.y + row.height <= button.y : false;
      })
      .toBe(true);
    await page.getByRole("button", { name: "Keep mine" }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(api.writes.filter((w) => w.key === "PUT /targets")).toEqual([]);
    expect(api.calls).not.toContain("POST /targets/onboarding-complete");
    // The recalculation was offered; the tips still are.
    await page.reload();
    await expect(whatsNew(page).getByRole("button", { name: "Show me around" })).toBeVisible();
    await expect(whatsNew(page).getByRole("button", { name: "Recalculate my targets" })).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });

  test("using the new numbers saves them but leaves the water target alone", async ({ page, api }) => {
    existingAccount(api);
    await page.goto("/");
    await recalcToCompare(page);
    await page.getByRole("button", { name: "Use the new numbers" }).click();
    await expect(page.getByText("Your new targets are set")).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    const puts = api.writes.filter((w) => w.key === "PUT /targets");
    expect(puts).toHaveLength(1);
    const body = puts[0]?.body as Record<string, unknown>;
    expect(body.daily_calories).not.toBe(2200);
    // The water target is sent back as it was, never recalculated.
    expect(body.daily_water_ml).toBe(2500);
    expect(api.writes.filter((w) => w.key === "POST /weight")).toHaveLength(1);
    expect(api.calls).not.toContain("POST /targets/onboarding-complete");
  });

  test("show me around turns the tips on; no thanks puts the card away for good", async ({ page, api }) => {
    existingAccount(api);
    await page.goto("/");
    await whatsNew(page).getByRole("button", { name: "Show me around" }).click();
    await expect(whatsNew(page).getByRole("button", { name: "Tips are on" })).toBeDisabled();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator(".tab-tip")).toContainText("Your record lives here");
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await whatsNew(page).getByRole("button", { name: "No thanks" }).click();
    await expect(whatsNew(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(whatsNew(page)).toHaveCount(0);
  });

  test("a new account never sees it", async ({ page, api }) => {
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Skip" }).click();
    await expect(page.locator(".fs")).toBeVisible();
    await expect(whatsNew(page)).toHaveCount(0);
  });
});

test.describe("what's new in Romanian", () => {
  test.use({ lang: "ro" });

  test("speaks Romanian", async ({ page, api }) => {
    existingAccount(api);
    await page.goto("/");
    await expect(whatsNew(page)).toContainText("Ollie a învățat câteva lucruri");
    await shot(page, "ro-wn-card");
  });
});

test.describe("tab tips", () => {
  test("each tab explains itself once, and Settings brings the tips back", async ({ page, api, consoleErrors }) => {
    newAccount(api);
    await page.goto("/");
    await page.getByRole("button", { name: "Skip" }).click();
    await expect(dialog(page)).toHaveCount(0);

    await page.locator('.nav-btn[data-view="progress"]').click();
    const tip = page.locator(".tab-tip");
    await expect(tip).toContainText("Your record lives here");
    await shot(page, "tip-progress");
    await tip.getByRole("button", { name: "Got it" }).click();
    await expect(tip).toHaveCount(0);

    // Leaving the tab takes its tip with it; the next tab has its own.
    await page.locator('.nav-btn[data-view="train"]').click();
    await expect(tip).toContainText("Log a session, set by set");
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await expect(tip).toHaveCount(0);

    // Seen once is seen: not again on the way back, nor after a reload.
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#view-progress")).toBeVisible();
    await page.waitForTimeout(600);
    await expect(tip).toHaveCount(0);
    await page.reload();
    await page.locator('.nav-btn[data-view="train"]').click();
    await page.waitForTimeout(600);
    await expect(tip).toHaveCount(0);

    await page.locator("#settings-btn").click();
    await page.locator("#accordion-app-btn").click();
    await shot(page, "tip-settings");
    await page.locator("#tips-reset-btn").click();
    await expect(page.getByText("Tips will show again on Progress, Recipes and Train.")).toBeVisible();
    await page.locator('#settings-sheet [data-close="settings-sheet"]').first().click();
    await page.locator('.nav-btn[data-view="discover"]').click();
    await expect(tip).toContainText("Ideas for what's left of your day");
    expect(consoleErrors).toEqual([]);
  });

  test("an account that predates the onboarding never gets them", async ({ page, api }) => {
    await page.goto("/");
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.locator('.nav-btn[data-view="progress"]').click();
    await expect(page.locator("#view-progress")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.locator(".tab-tip")).toHaveCount(0);
    expect(api.calls).not.toContain("POST /targets/onboarding-complete");
  });
});

for (const theme of ["light", "amoled"] as const) {
  test(`renders in the ${theme} theme`, async ({ page, api }) => {
    await page.addInitScript((value) => localStorage.setItem("ironlog_theme", value), theme);
    await newAccountWithPush(page, api);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await shot(page, `${theme}-1-hello`);
    await page.getByRole("button", { name: "Let's set it up" }).click();
    await shot(page, `${theme}-2-goal`);
    await page.getByRole("button", { name: "Back" }).click();
    await answerEverything(page);
    await expect(page.getByRole("heading", { name: "Your day, in numbers" })).toBeVisible();
    await shot(page, `${theme}-5-payoff`);
    await page.getByRole("button", { name: "Looks good" }).click();
    await expect(page.getByRole("heading", { name: "What did you last eat?" })).toBeVisible();
    await shot(page, `${theme}-6-log`);
    await ob(page).getByRole("button", { name: /^Grilled chicken/ }).click();
    await expect(page.getByRole("heading", { name: "Logged. Good start." })).toBeVisible();
    await shot(page, `${theme}-7-logged`);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Want a nudge each day?" })).toBeVisible();
    await shot(page, `${theme}-8-reminder`);
    await page.getByRole("button", { name: "Later" }).click();
    await shot(page, `${theme}-9-first-steps`);
  });
}

for (const theme of ["light", "amoled"] as const) {
  test(`what's new renders in the ${theme} theme`, async ({ page, api }) => {
    await page.addInitScript((value) => localStorage.setItem("ironlog_theme", value), theme);
    existingAccount(api);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await whatsNew(page).scrollIntoViewIfNeeded();
    await shot(page, `${theme}-wn-card`);
    await recalcToCompare(page);
    await shot(page, `${theme}-wn-compare`);
  });
}
