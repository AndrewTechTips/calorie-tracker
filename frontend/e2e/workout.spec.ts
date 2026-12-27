// A workout from the first tap to the review: the Train tab's card, choosing
// exercises, ticking sets, finishing, looking back. The muscle map, the
// calendar, cardio and the weekly plan are in train.spec.ts.
import type { Page } from "@playwright/test";
import { expect, type MockApi, openApp, planned, routine, test, workoutSession } from "./fixtures";

async function openTrain(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="train"]').click();
  await expect(page.locator("#train-today")).toBeVisible();
}
const today = (page: Page) => page.locator("#train-today");
const picker = (page: Page) => page.locator("#exercise-picker-view");
const logger = (page: Page) => page.locator("#workout-session-view");
const title = (page: Page) => page.locator(".gym-exercise-head h3");
const field = (page: Page, set: number, which: "w" | "r") => page.locator(".gym-set").nth(set - 1).locator(`input[data-field="${which}"]`);
const tick = (page: Page, set: number) => page.locator(".gym-set").nth(set - 1).locator(".gym-check");
const doneRows = (page: Page) => page.locator(".gym-set-done");
const setWrites = (api: MockApi) => api.writes.filter((w) => w.key === "POST /workouts/sessions/:id/sets").map((w) => w.body);
const finishes = (api: MockApi) => api.writes.filter((w) => w.key === "PATCH /workouts/sessions/:id");
const TODAY_WD = (new Date().getDay() + 6) % 7;

type Done = [name: string, category: string | null, weight: number, reps: number];
/** A workout of `daysAgo` that took `minutes`, or that is still going. */
function workout(id: string, daysAgo: number, sets: Done[], { minutes = 45, running = false } = {}) {
  const s = workoutSession(
    id,
    daysAgo,
    sets.map(([name, category]) => [name, category]),
  );
  const start = Date.parse(s.started_at) - minutes * 60000;
  s.started_at = new Date(start).toISOString();
  if (running) s.ended_at = null;
  s.sets.forEach((set, i) => {
    const [, , weight_kg, reps] = sets[i] as Done;
    Object.assign(set, { weight_kg, reps, logged_at: new Date(start + (i + 1) * 60000).toISOString() });
  });
  return s;
}
const BENCH: Done[] = [
  ["Bench Press", "Chest", 60, 8],
  ["Bench Press", "Chest", 60, 8],
  ["Bench Press", "Chest", 60, 7],
];

/** Straight into a workout of these exercises, found by name. */
async function start(page: Page, ...names: string[]) {
  await openTrain(page);
  await page.locator("#train-see-exercises").click();
  await expect(picker(page)).toBeVisible();
  for (const name of names) {
    await page.locator("#exercise-search").fill(name);
    await picker(page).locator(".gym-row-main", { hasText: new RegExp(`^${name}`) }).first().click();
  }
  await page.locator("#exercise-picker-done").click();
  await expect(logger(page)).toBeVisible();
  await expect(picker(page)).toBeHidden();
}

/** Holds every POST of a set; each call of the returned function lets the
 *  oldest one still held through to the server. */
async function holdSets(page: Page) {
  const waiting: (() => void)[] = [];
  let credits = 0;
  await page.route(/\/workouts\/sessions\/[^/]+\/sets$/, async (route) => {
    if (route.request().method() === "POST") {
      if (credits > 0) credits -= 1;
      else await new Promise<void>((resolve) => waiting.push(resolve));
    }
    await route.fallback();
  });
  return () => {
    const next = waiting.shift();
    if (next) next();
    else credits += 1;
  };
}

test.describe("the Train tab's card", () => {
  test("a free day asks what to train, and starts nothing by itself", async ({ page, api, consoleErrors }) => {
    await openTrain(page);
    await expect(today(page)).toHaveAttribute("data-state", "free");
    await expect(today(page).locator(".gym-plate-title")).toHaveText("What are you training today?");
    await expect(today(page).locator(".gym-chip")).toHaveText(["Chest", "Back", "Shoulders", "Biceps", "Triceps", "Legs", "Glutes", "Calves", "Abs", "Full body"]);
    await expect(page.locator("#train-today-cardio")).toBeVisible();
    const chest = today(page).getByRole("button", { name: "Chest", exact: true });
    await chest.click();
    await expect(chest).toHaveAttribute("aria-pressed", "true");
    await page.locator("#train-see-exercises").click();
    // What a first chest workout is made of, chosen already.
    await expect(picker(page).locator(".gym-section").first().locator(".gym-row-on .gym-row-name")).toHaveText(["Bench press", "Incline dumbbell press", "Pec deck", "Cable fly", "Push-up"]);
    await expect(page.locator("#exercise-picker-done")).toHaveText("Start with 5 exercises");
    await page.keyboard.press("Escape");
    await expect(picker(page)).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    expect(api.writes).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("a planned day names the routine with its scheme, and something else can be done instead", async ({ page, api }) => {
    const upper = routine("r9", "Upper", [
      ["Bench Press", "Chest", 4, 8],
      ["Barbell Row", "Back", 4, 8],
      ["Overhead Press", "Shoulders", 3, 10],
      ["Barbell Curl", "Arms", 3, 12],
      ["Triceps Pushdown", "Arms", 3, 12],
      ["Plank", "Core", null, null],
    ]);
    api.routines = [upper];
    api.plan = [planned(TODAY_WD, upper)];
    await openTrain(page);
    await expect(today(page)).toHaveAttribute("data-state", "planned");
    await expect(today(page).locator(".gym-plate-title").first()).toHaveText("Upper");
    await expect(today(page).locator(".gym-names li")).toHaveText([/Bench press\s*4 × 8/, /Barbell row\s*4 × 8/, /3 × 10/, /3 × 12/, "+2 more"]);
    await expect(page.locator("#train-see-exercises")).toBeVisible();
    await page.locator("#train-today-primary").click();
    await expect(title(page)).toHaveText("Bench press");
    await expect(page.locator("#gym-title")).toHaveText("Upper");
    await expect(page.locator(".gym-set")).toHaveCount(4);
    await expect(page.locator(".gym-progress button")).toHaveCount(6);
    expect(api.writes[0]).toMatchObject({ key: "POST /workouts/sessions", body: { name: "Upper" } });
  });

  test("under way: Continue goes back to the same page, on the same exercise", async ({ page, api }) => {
    await start(page, "Bench press", "Barbell row");
    await field(page, 1, "w").fill("50");
    await tick(page, 1).click();
    await page.locator(".gym-progress button").nth(1).click();
    await expect(title(page)).toHaveText("Barbell row");
    await page.locator("#gym-close").click();
    await expect(today(page)).toHaveAttribute("data-state", "progress");
    await expect(today(page)).toContainText("1 set so far.");
    await expect.poll(() => setWrites(api).length).toBe(1);
    await page.reload();
    await expect(today(page)).toHaveAttribute("data-state", "progress");
    await page.locator("#train-today-primary").click();
    await expect(title(page)).toHaveText("Barbell row");
    await page.locator(".gym-progress button").first().click();
    await expect(doneRows(page)).toHaveCount(1);
    await expect(field(page, 2, "w")).toHaveValue("50");
  });

  test("done: what it came to, a way back to it, and room for more", async ({ page, api }) => {
    api.sessions = [workout("done", 0, [["Squat", "Legs", 100, 5]], { minutes: 40 })];
    await openTrain(page);
    await expect(today(page)).toHaveAttribute("data-state", "done");
    await expect(today(page).locator(".gym-totals")).toContainText("500");
    await expect(today(page).locator(".gym-chip")).toHaveCount(10);
    await page.locator("#train-today-primary").click();
    await expect(page.locator("#gym-title")).toHaveText("Legs");
    await expect(page.locator(".gym-did")).toContainText("100 kg × 5");
  });

  test("an earlier workout is started again in one tap, and today's is not offered", async ({ page, api }) => {
    api.sessions = [
      workout("a", 2, [...BENCH, ["Triceps Pushdown", "Triceps", 25, 12]]),
      workout("same", 9, [["Triceps Pushdown", "Triceps", 20, 12], ...BENCH]),
      workout("b", 4, [["Squat", "Legs", 80, 8]]),
    ];
    await openTrain(page);
    const again = page.getByRole("button", { name: /^Start (Chest|Legs)/ });
    await expect(again).toHaveCount(2); // the same exercises twice are one
    await expect(again.first()).toContainText("Chest and triceps");
    await again.first().click();
    await expect(title(page)).toHaveText("Bench press");
    await expect(page.locator(".gym-progress button")).toHaveCount(2);
    await expect(field(page, 1, "w")).toHaveValue("60");
  });

  test("the card moves to the next day when the tab is opened after midnight", async ({ page, api }) => {
    await page.clock.install({ time: new Date(2026, 11, 3, 23, 30) });
    api.sessions = [{ ...workout("t", 0, BENCH), session_date: "2026-12-03", started_at: "2026-12-03T18:00:00Z", ended_at: "2026-12-03T19:00:00Z" }];
    await openTrain(page);
    await expect(today(page)).toHaveAttribute("data-state", "done");
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.clock.fastForward("40:00");
    await page.locator('.nav-btn[data-view="train"]').click();
    await expect(today(page)).toHaveAttribute("data-state", "free");
  });
});

test.describe("the last workouts", () => {
  test("newest first, six at most, named by what was trained; a tap opens one", async ({ page, api }) => {
    api.sessions = Array.from({ length: 8 }, (_, i) => ({
      ...workoutSession(`r${i}`, i + 1, [["Squat", "Legs"]]),
      ...(i === 0 ? { name: "Heavy legs" } : i === 1 ? { calories_burned: 0 } : {}),
    })).reverse();
    await openTrain(page);
    const rows = page.locator("#train-recent-list .log-item");
    await expect(rows).toHaveCount(6);
    expect(await rows.evaluateAll((li) => li.map((n) => (n as HTMLElement).dataset.id))).toEqual(["r0", "r1", "r2", "r3", "r4", "r5"]);
    await expect(rows.nth(0).locator(".log-item-name")).toHaveText("Heavy legs");
    await expect(rows.nth(0).locator(".log-item-meta")).toHaveText(/, 1 set$/);
    await expect(rows.nth(0).locator(".log-item-cal")).toHaveText("200 kcal");
    await expect(rows.nth(1).locator(".log-item-name")).toHaveText("Legs");
    await expect(rows.nth(1).locator(".log-item-cal")).toHaveText("");
    await rows.nth(2).click();
    await expect(page.locator("#gym-title")).toHaveText("Legs");
  });

  test("none yet says where they gather; Calendar opens on today", async ({ page, api: _api }) => {
    await openTrain(page);
    await expect(page.locator("#train-recent-empty")).toHaveText("Your workouts gather here.");
    await page.locator("#train-history-btn").click();
    const selected = page.locator(".wd-calendar-day.wd-selected");
    await expect(selected).toHaveText(String(new Date().getDate()));
    // Another day picked and the calendar closed: it still opens on today.
    await page.locator(".wd-calendar-day:not(.wd-selected):not(.wd-other-month)").first().click();
    await expect(selected).not.toHaveText(String(new Date().getDate()));
    await page.locator("#workout-diary-close-btn").click();
    await page.locator("#train-history-btn").click();
    await expect(selected).toHaveText(String(new Date().getDate()));
  });

  test("a deleted one leaves the tab at once, and comes back on undo", async ({ page, api }) => {
    api.sessions = [workout("t", 0, BENCH)];
    await openTrain(page);
    await page.locator("#train-today-primary").click();
    await page.locator("#gym-remove").click();
    await expect(logger(page)).toBeHidden();
    await expect(page.locator('#train-recent-list .log-item[data-id="t"]')).toHaveCount(0);
    await expect(today(page)).toHaveAttribute("data-state", "free");
    await page.locator("#toast-action").click();
    await expect(page.locator('#train-recent-list .log-item[data-id="t"]')).toBeVisible();
    await expect(today(page)).toHaveAttribute("data-state", "done");
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });
});

test.describe("choosing exercises", () => {
  test("chosen by what was done last time, and found by any name, typos too", async ({ page, api }) => {
    api.sessions = [workout("a", 3, [...BENCH, ["Triceps Pushdown", "Triceps", 25, 12]])];
    await openTrain(page);
    await today(page).getByRole("button", { name: "Chest", exact: true }).click();
    await page.locator("#train-see-exercises").click();
    await expect(picker(page).locator(".gym-row-on .gym-row-name")).toHaveText(["Bench press"]);
    await expect(picker(page).locator(".gym-row-on .gym-row-about")).toHaveText("last time 60 kg × 8");
    await page.locator("#exercise-search").fill("deadlfit");
    const names = picker(page).locator(".gym-row-name");
    await expect(names.first()).toHaveText("Deadlift");
    // Nothing asks the server: the list is the app's own.
    expect(api.requests.filter((r) => r.includes("/discover/exercises"))).toEqual([]);
    await names.first().click();
    await page.getByRole("button", { name: "Clear the search" }).click();
    await expect(page.locator("#exercise-search")).toBeFocused();
    await expect(page.locator("#exercise-picker-done")).toHaveText("Start with 2 exercises");
    // Tapped again, it is off.
    await picker(page).locator(".gym-row-on", { hasText: "Bench press" }).locator(".gym-row-main").click();
    await expect(page.locator("#exercise-picker-done")).toHaveText("Start with 1 exercise");
  });

  test("a group's own list, and the ones that need nothing", async ({ page, api: _api }) => {
    await openTrain(page);
    await page.locator("#train-see-exercises").click();
    await expect(page.locator("#exercise-picker-done")).toBeDisabled();
    await picker(page).locator(".gym-chip", { hasText: "Calves" }).click();
    await expect(picker(page).locator(".gym-row-name", { hasText: "Standing calf raise" })).toBeVisible();
    await expect(picker(page).locator(".gym-row-name", { hasText: "Bench press" })).toHaveCount(0);
    await picker(page).locator(".gym-chip", { hasText: "No equipment" }).click();
    await expect(picker(page).locator(".gym-row-name", { hasText: /^Push-up$/ })).toBeVisible();
  });

  test("one that is not in the list is added as one's own, with its group", async ({ page, api }) => {
    await openTrain(page);
    await page.locator("#train-see-exercises").click();
    await page.locator("#exercise-search").fill("Zercher march");
    await expect(picker(page).locator(".gym-none")).toHaveText("It's not in the list.");
    await picker(page).locator(".gym-add-own").click();
    await expect(picker(page).locator(".gym-own-title")).toHaveText("What does “Zercher march” work?");
    await picker(page).getByRole("button", { name: "Back", exact: true }).last().click();
    await expect(page.locator("#exercise-search")).toHaveValue("Zercher march");
    await picker(page).locator(".gym-add-own").click();
    await picker(page).locator(".gym-own .gym-chip", { hasText: "Legs" }).click();
    await page.locator("#exercise-picker-done").click();
    await expect(title(page)).toHaveText("Zercher march");
    await field(page, 1, "w").fill("40");
    await tick(page, 1).click();
    await expect.poll(() => setWrites(api)).toMatchObject([{ exercise_name: "Zercher march", category: "Legs", weight_kg: 40 }]);
  });

  test("how an exercise is done opens over the list and hands it back", async ({ page, api: _api }) => {
    await openTrain(page);
    await page.locator("#train-see-exercises").click();
    await page.locator("#exercise-search").fill("goblet");
    await page.getByRole("button", { name: "How to do Goblet squat" }).click();
    const sheet = page.locator("#exercise-info-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.locator(".gym-steps li").first()).not.toHaveText("");
    await expect(sheet.locator(".gym-tip")).toBeVisible();
    await page.goBack(); // one layer at a time
    await expect(sheet).toBeHidden();
    await expect(picker(page)).toBeVisible();
    await page.goBack();
    await expect(picker(page)).toBeHidden();
    await expect(page.locator("#view-train")).toBeVisible();
  });
});

test.describe("ticking sets", () => {
  test("filled in ahead from last time, kept at once, sent behind it", async ({ page, api, consoleErrors }) => {
    api.sessions = [workout("a", 3, BENCH)];
    await start(page, "Bench press");
    await expect(page.locator(".gym-exercise > .gym-quiet")).toContainText("60 kg × 8, 8, 7");
    await expect(page.locator(".gym-advice")).toHaveText("Last time you did 8, 8, 7. Try 8 on every set today.");
    await expect(field(page, 1, "w")).toHaveValue("60");
    await expect(field(page, 1, "r")).toHaveValue("8");
    const release = await holdSets(page);
    await page.getByRole("button", { name: "More: Weight, set 1" }).click();
    await expect(field(page, 1, "w")).toHaveValue("62.5");
    await tick(page, 1).click();
    await expect(doneRows(page)).toHaveCount(1);
    // The sets still to come follow the new weight.
    await expect(field(page, 2, "w")).toHaveValue("62.5");
    await expect(page.locator("#gym-rest-time")).toHaveText(/^1:(30|29)$/);
    await expect(page.locator("#toast-message")).toHaveText("Record on Bench press: 62.5 kg × 8");
    expect(setWrites(api)).toEqual([]);
    release();
    await expect.poll(() => setWrites(api)).toEqual([{ session: "s-new-2", exercise_name: "Bench press", category: "Chest", reps: 8, weight_kg: 62.5, rpe: null }]);
    await expect(doneRows(page)).toHaveCount(1);
    expect(consoleErrors).toEqual([]);
  });

  test("two quick sets both stay while the first answer lands", async ({ page, api }) => {
    await start(page, "Push-up");
    const release = await holdSets(page);
    await tick(page, 1).click();
    await tick(page, 2).click();
    await expect(doneRows(page)).toHaveCount(2);
    release();
    await expect.poll(() => setWrites(api).length).toBe(1);
    await page.waitForTimeout(150);
    await expect(doneRows(page)).toHaveCount(2);
    release();
    await expect.poll(() => setWrites(api).length).toBe(2);
    await expect(doneRows(page)).toHaveCount(2);
  });

  test("a weight left out is asked for, not kept as zero", async ({ page, api }) => {
    await start(page, "Bench press");
    await expect(field(page, 1, "w")).toHaveValue("");
    await tick(page, 1).click();
    await expect(field(page, 1, "w")).toBeFocused();
    await expect(doneRows(page)).toHaveCount(0);
    await field(page, 1, "w").pressSequentially("42.5");
    await tick(page, 1).click();
    await expect.poll(() => setWrites(api)).toMatchObject([{ weight_kg: 42.5 }]);
  });

  test("a tick taken back removes the set; one the server refused comes back empty and says why", async ({ page, api }) => {
    await start(page, "Push-up");
    await tick(page, 1).click();
    await expect.poll(() => setWrites(api).length).toBe(1);
    await tick(page, 1).click();
    await expect(doneRows(page)).toHaveCount(0);
    await expect(page.locator("#gym-rest-time")).toBeHidden();
    await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /workouts/sets/:id").length).toBe(1);
    api.failing.add("POST /workouts/sessions/s-new-1/sets");
    await tick(page, 2).click();
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(doneRows(page)).toHaveCount(0);
  });

  test("offline a set is kept and queued, and taken back without a request", async ({ page, api }) => {
    await start(page, "Push-up");
    api.down = true;
    await tick(page, 1).click();
    await expect(page.locator("#toast-message")).toHaveText("You're offline — this will sync automatically once you're back online");
    await expect(doneRows(page)).toHaveCount(1);
    await tick(page, 1).click();
    await expect(doneRows(page)).toHaveCount(0);
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });

  test("what is counted fits the exercise: seconds, or repetitions with weight on request", async ({ page, api }) => {
    await start(page, "Plank", "Pull-up");
    await expect(page.locator(".gym-cols")).toHaveText("seconds");
    await page.getByRole("button", { name: "More: Seconds, set 1" }).click();
    await tick(page, 1).click();
    await expect.poll(() => setWrites(api)).toMatchObject([{ exercise_name: "Plank", weight_kg: 0 }]);
    await page.locator(".gym-progress button").nth(1).click();
    await expect(page.locator(".gym-cols")).toHaveText("reps");
    await page.getByRole("button", { name: "With extra weight" }).click();
    await expect(page.locator(".gym-cols")).toContainText("kg");
  });

  test("the rest: longer, shorter, over early, and remembered", async ({ page, api: _api }) => {
    await start(page, "Push-up");
    await tick(page, 1).click();
    const time = page.locator("#gym-rest-time");
    await page.getByRole("button", { name: "15 seconds more" }).click();
    await expect(time).toHaveText(/^1:4[45]$/);
    await page.locator(".gym-rest-done").click();
    await expect(time).toBeHidden();
    await tick(page, 2).click();
    await expect(time).toHaveText(/^1:4[45]$/);
    for (let i = 0; i < 7; i++) if (await time.isVisible()) await page.getByRole("button", { name: "15 seconds less" }).click();
    await expect(time).toBeHidden();
  });

  test("once every set is done it asks how it felt, and keeps the answer", async ({ page, api }) => {
    await start(page, "Push-up", "Plank");
    await expect(page.locator(".gym-felt")).toHaveCount(0);
    for (const n of [1, 2, 3]) await tick(page, n).click();
    const hard = page.locator(".gym-felt").getByRole("button", { name: "Hard" });
    await hard.click();
    await expect(hard).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => api.writes.filter((w) => w.key === "PATCH /workouts/sets/:id").map((w) => w.body)).toEqual([{ set: "s-new-1-set-3", rpe: 9 }]);
    await page.locator("#gym-main").click();
    await expect(title(page)).toHaveText("Plank");
  });

  test("exercises are added and left out on the way", async ({ page, api: _api }) => {
    await start(page, "Push-up");
    await expect(page.locator(".gym-progress")).toHaveCount(0);
    await page.locator("#gym-add").click();
    await page.locator("#exercise-search").fill("Plank");
    await picker(page).locator(".gym-row-main", { hasText: /^Plank/ }).first().click();
    await expect(page.locator("#exercise-picker-done")).toHaveText("Add 1 exercise");
    await page.locator("#exercise-picker-done").click();
    await expect(title(page)).toHaveText("Plank");
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
    await page.getByRole("button", { name: "Leave this one out" }).click();
    await expect(title(page)).toHaveText("Push-up");
    await expect(page.locator(".gym-progress")).toHaveCount(0);
  });

  test("Close and the phone's Back both leave it and let the page go", async ({ page, api: _api }) => {
    await start(page, "Push-up");
    await page.locator("#gym-close").click();
    await expect(logger(page)).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    await page.locator("#train-today-primary").click();
    await expect(logger(page)).toBeVisible();
    await page.goBack();
    await expect(logger(page)).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    await expect(page.locator("#view-train")).toBeVisible();
  });
});

test.describe("finishing and looking back", () => {
  test("one request however often it is tapped; what went better, what next, and a routine out of it", async ({ page, api }) => {
    api.sessions = [workout("a", 3, BENCH)];
    await start(page, "Bench press");
    await field(page, 3, "r").fill("8");
    for (const n of [1, 2, 3]) await tick(page, n).click();
    await expect.poll(() => setWrites(api).length).toBe(3);
    await expect(page.locator("#gym-main")).toHaveText("Finish workout");
    await page.locator("#gym-main").dblclick();
    await expect(page.locator("#gym-title")).toHaveText("Done for today, well done!");
    await expect(page.locator(".gym-over .gym-better")).toContainText("1 rep more than");
    await expect(page.locator(".gym-over .gym-totals")).toContainText("1,440");
    await expect(logger(page).locator(".gym-section").first()).toContainText("Stay at 60 kg");
    await expect(page.locator(".gym-did")).toContainText("60 kg × 8, 8, 8");
    expect(finishes(api)).toHaveLength(1);
    await page.locator("#gym-keep").click();
    await expect(page.locator("#gym-keep")).toHaveText("Kept in Routines");
    expect(api.writes.filter((w) => w.key === "POST /routines").map((w) => w.body)).toMatchObject([
      { name: "Chest", exercises: [{ exercise_name: "Bench press", category: "Chest", target_sets: 3, target_reps: 8 }] },
    ]);
    await page.locator("#gym-main").click();
    await expect(logger(page)).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    await expect(today(page)).toHaveAttribute("data-state", "done");
  });

  test("a whole routine done is what is praised", async ({ page, api }) => {
    const push = routine("r1", "Push", [["Push-Up", "Chest", 1, 10], ["Plank", "Core", 1, 30]]);
    api.routines = [push];
    api.plan = [planned(TODAY_WD, push)];
    await openApp(page);
    await page.locator("#routine-today-banner-btn").click();
    await tick(page, 1).click();
    await page.locator("#gym-main").click();
    await tick(page, 1).click();
    await expect.poll(() => setWrites(api).length).toBe(2);
    await page.locator("#gym-main").click();
    await expect(page.locator("#gym-title")).toHaveText("The whole plan, done!");
  });

  test("a finish that failed keeps the page, and one with nothing in it leaves nothing behind", async ({ page, api }) => {
    await start(page, "Push-up");
    await tick(page, 1).click();
    await expect.poll(() => setWrites(api).length).toBe(1);
    api.failing.add("PATCH /workouts/sessions/s-new-1");
    await page.locator("#gym-main").click();
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(title(page)).toHaveText("Push-up");
    await tick(page, 1).click();
    await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /workouts/sets/:id").length).toBe(1);
    await page.locator("#gym-main").click();
    await expect(logger(page)).toBeHidden();
    await expect(today(page)).toHaveAttribute("data-state", "free");
    await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /workouts/sessions/:id").length).toBe(1);
  });

  test("a finished workout opens on its review; its sets can still be changed", async ({ page, api }) => {
    api.sessions = [workout("s1", 1, BENCH)];
    await openTrain(page);
    await page.locator('#train-recent-list .log-item[data-id="s1"]').click();
    await expect(page.locator("#gym-title")).toHaveText("Chest");
    await expect(page.locator("#gym-main")).toHaveText("Do it again");
    await page.locator("#gym-change").click();
    await expect(doneRows(page)).toHaveCount(3);
    await expect(page.locator(".gym-elapsed")).toHaveCount(0);
    await tick(page, 3).click();
    await field(page, 3, "r").fill("9");
    await tick(page, 3).click();
    await expect.poll(() => setWrites(api)).toMatchObject([{ session: "s1", reps: 9, weight_kg: 60 }]);
    await expect(page.locator("#gym-rest-time")).toBeHidden(); // nobody is resting
    await page.locator("#gym-main").click();
    await expect(page.locator(".gym-did")).toContainText("60 kg × 8, 8, 9");
    expect(finishes(api)).toEqual([]);
  });

  test("one from Discover's library starts today's workout on it", async ({ page, api }) => {
    api.exercises = [{ id: 1, name: "Back Squat", category: "Legs", equipment: [], muscles: [] }];
    await openApp(page);
    await page.locator('.nav-btn[data-view="discover"]').click();
    await page.locator("#discover-type-tabs button", { hasText: "Workouts" }).click();
    await page.locator("#discover-exercises-grid").getByText("Back Squat", { exact: true }).click();
    await page.locator("#exercise-detail-log-btn").click();
    await expect(title(page)).toHaveText("Back squat");
    await field(page, 1, "w").fill("100");
    await tick(page, 1).click();
    await expect.poll(() => setWrites(api)).toMatchObject([{ session: "s-new-1", category: "Legs", weight_kg: 100 }]);
  });

  test("a kept routine is started from My routines", async ({ page, api }) => {
    api.routines = [routine("r1", "Push", [["Push-Up", "Chest", 2, 10]])];
    await openTrain(page);
    await page.locator("#train-routines-btn").click();
    await page.getByRole("button", { name: "Start Push" }).click();
    await expect(page.locator("#routines-sheet")).toBeHidden();
    await expect(title(page)).toHaveText("Push-up");
    await expect(page.locator(".gym-set")).toHaveCount(2);
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
  });
});

test.describe("in Romanian", () => {
  test.use({ lang: "ro" });
  test("spoken as people do, from the question to the review", async ({ page, api }) => {
    api.sessions = [workout("a", 3, BENCH)];
    await openTrain(page);
    await expect(today(page).locator(".gym-plate-title")).toHaveText("Ce lucrezi azi?");
    await page.locator("#train-see-exercises").click();
    await page.locator("#exercise-search").fill("impins la pept");
    await picker(page).locator(".gym-row-main", { hasText: /^Împins la piept cu bara/ }).click();
    await page.locator("#exercise-picker-done").click();
    await expect(title(page)).toHaveText("Împins la piept cu bara");
    await expect(page.locator(".gym-advice")).toHaveText("Data trecută ai făcut 8, 8, 7. Azi încearcă 8 la toate.");
    await field(page, 1, "w").fill("62,5");
    await tick(page, 1).click();
    await expect(page.locator(".gym-set-done .gym-box-done").first()).toHaveText("62,5");
    await expect.poll(() => setWrites(api)).toMatchObject([{ exercise_name: "Bench press", weight_kg: 62.5 }]);
    await page.locator("#gym-main").click();
    await expect(page.locator("#gym-title")).toHaveText("Gata pe azi, bravo!");
    await expect(page.locator(".gym-over .gym-better")).toContainText("Cel mai greu de până acum: 62,5 kg.");
  });
});
