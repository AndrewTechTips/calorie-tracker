// The Train tab, ported to React one part at a time (UPGRADE_PLAN.md Phase
// 3.2), end to end on the production build against the mocked API. Each test
// pins a row of that part's parity checklist.
import type { Page } from "@playwright/test";
import { expect, type MockApi, openApp, planned, routine, test, workoutSession } from "./fixtures";

async function openTrain(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="train"]').click();
  await expect(page.locator("#view-train")).toBeVisible();
}

/** A week that trained chest twice, legs once and arms once, plus back sets
 *  from 11 days ago (outside the window). */
function seedWeek(api: MockApi) {
  api.sessions = [
    workoutSession("s1", 0, [
      ["Bench Press", "Chest"],
      ["Bench Press", "Chest"],
      ["Barbell Curl", "Arms"],
    ]),
    workoutSession("s2", 2, [
      ["Incline Dumbbell Press", "Chest"],
      ["Squat", "Legs"],
      ["Treadmill", "Cardio"],
    ]),
    workoutSession("s0", 11, [["Barbell Row", "Back"]]),
  ];
}

/** A point in the INTERIOR of `group`'s first drawn region (not on its
 *  outline) that the browser's own hit test resolves to that region, so a
 *  click there is a real tap in the middle of the muscle. An untrained region
 *  has no fill, so this only exists while the region hit-tests its interior
 *  whatever it is painted with. */
function pointOnRegion(page: Page, side: "front" | "back", group: string) {
  return page.evaluate(
    ([s, g]) => {
      const path = document.querySelector<SVGPathElement>(`.muscle-figure[data-side="${s}"] .muscle-region[data-group="${g}"]`);
      const ctm = path?.getScreenCTM();
      if (!path || !ctm) return null;
      path.closest(".muscle-figure")?.scrollIntoView({ block: "center", behavior: "instant" });
      const toUser = path.getScreenCTM()?.inverse();
      if (!toUser) return null;
      const box = path.getBoundingClientRect();
      let inside = 0;
      let own = 0;
      let point: { x: number; y: number } | null = null;
      for (let fy = 0.05; fy < 1; fy += 0.05) {
        for (let fx = 0.05; fx < 1; fx += 0.05) {
          const x = box.left + box.width * fx;
          const y = box.top + box.height * fy;
          const local = new DOMPoint(x, y).matrixTransform(toUser);
          if (!path.isPointInFill(local) || path.isPointInStroke(local)) continue;
          inside += 1;
          if (document.elementFromPoint(x, y) !== path) continue;
          own += 1;
          point ??= { x, y };
        }
      }
      // Almost all of the region's interior must be its own: a later shape
      // drawn across it would win the hit test there (the biceps once covered
      // the whole shoulder).
      return point && own / inside >= 0.9 ? point : null;
    },
    [side, group] as const,
  );
}

test.describe("muscle map", () => {
  test("nothing trained this week shows the empty state, not a grey body", async ({ page, api, consoleErrors }) => {
    api.sessions = [workoutSession("old", 9, [["Squat", "Legs"]])];
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await expect(card.locator("#muscle-map-empty")).toHaveText("Log a workout to see which muscles you've trained this week.");
    await expect(card.locator("#muscle-map-body")).toHaveCount(0);
    await expect(card.locator(".muscle-legend-chip")).toHaveCount(0);
    await expect(card.locator("#muscle-map-hint")).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });

  test("draws both sides, tints by the busiest group, and counts in the legend", async ({ page, api, consoleErrors }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await expect(card.locator(".muscle-figure-caption")).toHaveText(["Front", "Back"]);
    // Legend: six real buttons, name and set count as text, in a fixed order.
    const chips = card.locator(".muscle-legend-chip");
    await expect(chips).toHaveText(["Chest3", "Back0", "Legs1", "Shoulders0", "Arms1", "Core0"]);
    await expect(card.locator('.muscle-legend-chip[data-empty="true"]')).toHaveText(["Back0", "Shoulders0", "Core0"]);
    // Tint: relative to the busiest group (chest, 3 sets). Cardio counts for nothing.
    const intensity = (group: string) =>
      card.locator(`.muscle-region[data-group="${group}"]`).first().evaluate((n) => (n as SVGElement).style.getPropertyValue("--muscle-intensity"));
    expect(await intensity("Chest")).toBe("1");
    expect(Number(await intensity("Legs"))).toBeCloseTo(1 / 3, 5);
    expect(await intensity("Back")).toBe("0");
    await expect(card.locator('.muscle-region[data-group="Back"]').first()).toHaveAttribute("data-empty", "true");
    // Both halves of a mirrored muscle are drawn: two pectorals, one abdomen.
    await expect(card.locator('.muscle-figure[data-side="front"] .muscle-region[data-group="Chest"]')).toHaveCount(2);
    await expect(card.locator('.muscle-figure[data-side="front"] .muscle-region[data-group="Core"]')).toHaveCount(1);
    // The drawing is decorative; the legend is the control.
    await expect(card.locator(".muscle-figure-svg").first()).toHaveAttribute("aria-hidden", "true");
    await expect(card.locator("#muscle-map-hint")).toHaveText("Not trained this week: Back, Shoulders, Core");
    await expect(card.locator("#muscle-map-hint")).toHaveAttribute("data-tone", "warn");
    expect(consoleErrors).toEqual([]);
  });

  test("a legend chip opens the group's detail, and a second tap closes it", async ({ page, api }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    const chest = card.getByRole("button", { name: /^Chest/ });
    await expect(card.locator("#muscle-map-detail")).toHaveCount(0);
    await chest.click();
    await expect(chest).toHaveAttribute("aria-pressed", "true");
    const detail = card.locator("#muscle-map-detail");
    await expect(detail.locator(".muscle-detail-title")).toHaveText("Chest");
    await expect(detail.locator(".muscle-detail-meta")).toHaveText("3 sets this week · trained today");
    // Most-trained exercise first.
    await expect(detail.locator(".muscle-detail-list li")).toHaveText(["Bench Press2", "Incline Dumbbell Press1"]);
    await expect(card.locator('.muscle-region[data-group="Chest"]').first()).toHaveAttribute("data-selected", "true");

    // Another chip moves the selection.
    await card.getByRole("button", { name: /^Legs/ }).click();
    await expect(chest).toHaveAttribute("aria-pressed", "false");
    await expect(detail.locator(".muscle-detail-meta")).toHaveText("1 sets this week · last trained 2 days ago");

    await card.getByRole("button", { name: /^Legs/ }).click();
    await expect(card.locator("#muscle-map-detail")).toHaveCount(0);
    await expect(card.locator('.muscle-legend-chip[aria-pressed="true"]')).toHaveCount(0);
  });

  test("an untrained group says when it was last trained", async ({ page, api }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await card.getByRole("button", { name: /^Back/ }).click();
    const detail = card.locator("#muscle-map-detail");
    await expect(detail.locator(".muscle-detail-meta")).toHaveText("0 sets this week · last trained 11 days ago");
    await expect(detail.locator(".muscle-detail-none")).toHaveText("Nothing logged for this group in the last 7 days.");
    await card.getByRole("button", { name: /^Shoulders/ }).click();
    await expect(detail.locator(".muscle-detail-meta")).toHaveText("0 sets this week · not trained yet");
  });

  test("every group is tappable on the drawing, trained or not", async ({ page, api }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    const groups: [string, "front" | "back"][] = [
      ["Chest", "front"],
      ["Shoulders", "front"],
      ["Arms", "front"],
      ["Core", "front"],
      ["Legs", "front"],
      ["Back", "back"],
      ["Shoulders", "back"],
      ["Core", "back"],
    ];
    for (const [group, side] of groups) {
      // Polled: the tab's entrance transition briefly takes the view out of
      // hit testing.
      await expect.poll(() => pointOnRegion(page, side, group), { message: `${group} (${side}) has a tappable point` }).not.toBeNull();
      const point = await pointOnRegion(page, side, group);
      if (!point) continue;
      await page.mouse.click(point.x, point.y);
      await expect(card.locator(".muscle-detail-title")).toHaveText(group);
      // A second tap on the same group clears it, so the next one starts clean.
      await page.mouse.click(point.x, point.y);
      await expect(card.locator("#muscle-map-detail")).toHaveCount(0);
    }
  });

  test("every group covered reads as done", async ({ page, api }) => {
    api.sessions = [
      workoutSession("s1", 1, [
        ["Bench Press", "Chest"],
        ["Barbell Row", "Back"],
        ["Squat", "Legs"],
        ["Overhead Press", "Shoulders"],
        ["Barbell Curl", "Arms"],
        ["Plank", "Core"],
      ]),
    ];
    await openTrain(page);
    const hint = page.locator("#muscle-map-hint");
    await expect(hint).toHaveText("Every muscle group covered this week.");
    await expect(hint).toHaveAttribute("data-tone", "ok");
    await expect(page.locator('.muscle-legend-chip[data-empty="true"]')).toHaveCount(0);
  });

  test("follows a deleted session and its undo without leaving the tab", async ({ page, api }) => {
    api.sessions = [workoutSession("s1", 0, [["Bench Press", "Chest"]])];
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await expect(card.locator(".muscle-legend-chip").first()).toHaveText("Chest1");
    await card.locator(".muscle-legend-chip").first().click();
    await expect(card.locator("#muscle-map-detail")).toBeVisible();
    await page.locator('#train-recent-list .log-item[data-id="s1"]').click();
    await page.locator("#wd-delete-session-btn").click();
    await expect(card.locator("#muscle-map-empty")).toBeVisible();
    await page.locator("#toast-action").click();
    await expect(card.locator(".muscle-legend-chip").first()).toHaveText("Chest1");
    // An emptied week clears the selection, as the legacy map did.
    await expect(card.locator("#muscle-map-detail")).toHaveCount(0);
    // The undo kept the session, so nothing was deleted on the server.
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });
});

test.describe("muscle map in Romanian", () => {
  test.use({ lang: "ro" });
  test("labels, counts and the hint follow the language", async ({ page, api }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await expect(card.locator(".muscle-figure-caption").first()).toHaveText("Față");
    await expect(card.locator(".muscle-legend-chip").nth(2)).toHaveText("Picioare1");
    await card.locator(".muscle-legend-chip").first().click();
    await expect(card.locator(".muscle-detail-meta")).toHaveText("3 seturi săptămâna asta · lucrat azi");
    await expect(card.locator("#muscle-map-hint")).toContainText("Nelucrate săptămâna aceasta:");
  });
});

// --- 3.2b: the Workout Diary -------------------------------------------------

/** Local YYYY-MM-DD, `daysAgo` days before today. */
function isoDaysAgo(daysAgo: number) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function openDiary(page: Page) {
  await openTrain(page);
  await page.locator("#train-history-btn").click();
  await expect(page.locator("#workout-diary-view")).toBeVisible();
}

/** Selects `iso` in the calendar, paging back to its month first. */
async function pickDate(page: Page, iso: string) {
  const cell = page.locator(`.wd-calendar-day:not(.wd-other-month)[data-date="${iso}"]`);
  for (let i = 0; i < 2 && !(await cell.count()); i++) await page.locator("#wd-cal-prev").click();
  await cell.click();
}

const monthTitle = (date: Date, locale = "en-US") => date.toLocaleDateString(locale, { month: "long", year: "numeric" });

test.describe("workout diary", () => {
  test("opens on this month with today selected, Monday first, and a dot on every trained day", async ({ page, api, consoleErrors }) => {
    api.sessions = [workoutSession("s1", 0, [["Bench Press", "Chest"]])];
    await openDiary(page);
    const today = isoDaysAgo(0);
    await expect(page.locator("#wd-cal-title")).toHaveText(monthTitle(new Date()));
    await expect(page.locator(".wd-calendar-weekday")).toHaveText(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    const todayCell = page.locator(`.wd-calendar-day[data-date="${today}"]`);
    await expect(todayCell).toHaveClass(/wd-today/);
    await expect(todayCell).toHaveClass(/wd-selected/);
    await expect(todayCell).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".wd-calendar-day-dot")).toHaveCount(1);
    await expect(todayCell.locator(".wd-calendar-day-dot")).toHaveCount(1);
    // The grid starts on a Monday and holds the whole month.
    const first = await page.locator(".wd-calendar-day").first().getAttribute("data-date");
    expect(new Date(`${first}T12:00:00`).getDay()).toBe(1);
    const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
    await expect(page.locator(".wd-calendar-day:not(.wd-other-month)")).toHaveCount(daysInMonth);
    // The selected day's sessions, with their set count.
    await expect(page.locator("#wd-day-detail-date")).toHaveText(new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }));
    await expect(page.locator('#wd-session-list .log-item[data-id="s1"] .log-item-meta')).toContainText("1 set");
    await expect(page.locator("#wd-day-detail-empty")).toHaveCount(0);
    // The page underneath does not scroll while the diary is up.
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
    expect(consoleErrors).toEqual([]);
  });

  test("picking a day moves the selection without rebuilding the month", async ({ page, api }) => {
    api.sessions = [workoutSession("s1", 0, [["Bench Press", "Chest"]])];
    await openDiary(page);
    // Tag every rendered cell; a rebuild would drop the tags (and replay the
    // cells' entrance animation, the flash the legacy code was fixed for).
    await page.evaluate(() => {
      for (const b of document.querySelectorAll(".wd-calendar-day")) (b as HTMLElement & { tag?: boolean }).tag = true;
    });
    const other = page.locator(".wd-calendar-day:not(.wd-other-month):not(.wd-today)").first();
    await other.click();
    await expect(other).toHaveClass(/wd-selected/);
    await expect(page.locator(".wd-calendar-day.wd-selected")).toHaveCount(1);
    await expect(page.locator("#wd-day-detail-empty")).toHaveText("No workouts logged this day.");
    await expect(page.locator("#wd-session-list .log-item")).toHaveCount(0);
    const untagged = await page.evaluate(() => [...document.querySelectorAll(".wd-calendar-day")].filter((b) => !(b as HTMLElement & { tag?: boolean }).tag).length);
    expect(untagged).toBe(0);
  });

  test("the arrows page through months, and an outside day jumps to its month", async ({ page, api: _api }) => {
    await openDiary(page);
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    await page.locator("#wd-cal-prev").click();
    await expect(page.locator("#wd-cal-title")).toHaveText(monthTitle(prev));
    await page.locator("#wd-cal-next").click();
    await page.locator("#wd-cal-next").click();
    await expect(page.locator("#wd-cal-title")).toHaveText(monthTitle(new Date(now.getFullYear(), now.getMonth() + 1, 1)));
    // A greyed-out day from the month before is a way back to it.
    await page.locator(".wd-calendar-day.wd-other-month").first().click();
    await expect(page.locator("#wd-cal-title")).toHaveText(monthTitle(now));
    await expect(page.locator(".wd-calendar-day.wd-selected")).not.toHaveClass(/wd-other-month/);
  });

  test("a session row opens the logger over the diary", async ({ page, api }) => {
    api.sessions = [workoutSession("s1", 0, [["Bench Press", "Chest"]])];
    await openDiary(page);
    await page.locator('#wd-session-list .log-item[data-id="s1"]').click();
    await expect(page.locator("#workout-session-view")).toBeVisible();
    await page.locator("#ws-close-btn").click();
    await expect(page.locator("#workout-session-view")).toBeHidden();
    // Back in the diary, and the page is still held.
    await expect(page.locator("#workout-diary-view")).toBeVisible();
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
  });

  test("deleting a session removes its row and dot, and undo brings both back", async ({ page, api }) => {
    const iso = isoDaysAgo(1);
    api.sessions = [workoutSession("s1", 1, [["Squat", "Legs"]])];
    await openDiary(page);
    await pickDate(page, iso);
    const row = page.locator('#wd-session-list .log-item[data-id="s1"]');
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Delete session" }).click();
    await expect(row).toHaveCount(0);
    await expect(page.locator(`.wd-calendar-day[data-date="${iso}"] .wd-calendar-day-dot`)).toHaveCount(0);
    // The delete button does not also open the session.
    await expect(page.locator("#workout-session-view")).toBeHidden();
    await page.locator("#toast-action").click();
    await expect(row).toBeVisible();
    await expect(page.locator(`.wd-calendar-day[data-date="${iso}"] .wd-calendar-day-dot`)).toHaveCount(1);
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });

  test("Start workout creates a session on the selected day and opens it", async ({ page, api }) => {
    const iso = isoDaysAgo(2);
    await openDiary(page);
    await pickDate(page, iso);
    await page.locator("#wd-start-workout-btn").click();
    await expect(page.locator("#workout-session-view")).toBeVisible();
    expect(api.writes.filter((w) => w.key === "POST /workouts/sessions").map((w) => w.body)).toEqual([{ session_date: iso }]);
    await page.locator("#ws-close-btn").click();
    await expect(page.locator(`.wd-calendar-day[data-date="${iso}"] .wd-calendar-day-dot`)).toHaveCount(1);
    await expect(page.locator("#wd-session-list .log-item")).toHaveCount(1);
  });

  test("Close and system Back both close it and release the page", async ({ page, api: _api }) => {
    await openDiary(page);
    await page.locator("#workout-diary-close-btn").click();
    await expect(page.locator("#workout-diary-view")).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    await expect(page.locator("#view-train")).toBeVisible();

    await page.locator("#train-history-btn").click();
    await expect(page.locator("#workout-diary-view")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#workout-diary-view")).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    await expect(page.locator("#view-train")).toBeVisible();
  });

  test("reopening starts on the selected day's month", async ({ page, api: _api }) => {
    await openDiary(page);
    const now = new Date();
    await page.locator("#wd-cal-prev").click();
    await page.locator("#wd-cal-prev").click();
    await page.locator("#workout-diary-close-btn").click();
    await page.locator("#train-history-btn").click();
    await expect(page.locator("#wd-cal-title")).toHaveText(monthTitle(now));
  });
});

test.describe("workout diary in Romanian", () => {
  test.use({ lang: "ro" });
  test("month, weekdays and copy follow the language", async ({ page, api: _api }) => {
    await openDiary(page);
    await expect(page.locator("#workout-diary-view h2").first()).toHaveText("Jurnal de antrenament");
    await expect(page.locator("#wd-cal-title")).toHaveText(monthTitle(new Date(), "ro-RO"));
    await expect(page.locator(".wd-calendar-weekday").first()).toHaveText(new Date(2024, 0, 1).toLocaleDateString("ro-RO", { weekday: "short" }));
    await expect(page.locator("#wd-start-workout-btn")).toHaveText("Începe antrenamentul");
  });
});

// --- 3.2c: cardio -----------------------------------------------------------

const cardioSheet = (page: Page) => page.locator("#cardio-sheet");
const field = (page: Page, label: string, nth = 0) =>
  cardioSheet(page).locator(".cardio-field").filter({ hasText: label }).nth(nth).locator("input");

async function openCardio(page: Page) {
  await openTrain(page);
  await page.locator("#train-today-cardio").click();
  await expect(cardioSheet(page)).toBeVisible();
}

/** A finished session holding one treadmill and one elliptical entry. */
function seedCardio(api: MockApi) {
  const s = workoutSession("s1", 0, [["Bench Press", "Chest"]]);
  s.cardio = [
    {
      id: "c1",
      session_id: "s1",
      machine: "treadmill",
      params: { speed_kmh: 6, incline_percent: 2 },
      duration_minutes: 30,
      calories_burned: 140,
      is_estimate: false,
      logged_at: s.started_at,
      created_at: s.started_at,
    },
    {
      id: "c2",
      session_id: "s1",
      machine: "elliptical",
      params: { resistance: 10 },
      duration_minutes: 15,
      calories_burned: 90,
      is_estimate: true,
      logged_at: s.started_at,
      created_at: s.started_at,
    },
  ];
  api.sessions = [s];
}

async function openLogger(page: Page, id: string) {
  await openTrain(page);
  await page.locator(`#train-recent-list .log-item[data-id="${id}"]`).click();
  await expect(page.locator("#workout-session-view")).toBeVisible();
}

test.describe("cardio sheet", () => {
  test("opens on the treadmill with a live estimate and where it comes from", async ({ page, api, consoleErrors }) => {
    await openTrain(page);
    const weightReads = () => api.calls.filter((c) => c === "GET /weight").length;
    // Progress, loading behind the open screen, reads it for itself.
    await expect.poll(weightReads).toBeGreaterThan(0);
    const before = weightReads();
    await page.locator("#train-today-cardio").click();
    const sheet = cardioSheet(page);
    await expect(page.getByRole("dialog", { name: "Log cardio" })).toBeVisible();
    await expect(sheet.getByRole("radio", { name: "Treadmill" })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.getByRole("radio")).toHaveCount(6);
    await expect(field(page, "Speed")).toHaveValue("6");
    await expect(field(page, "Incline")).toHaveValue("0");
    await expect(field(page, "Duration")).toHaveValue("20");
    // 6 km/h flat for 20 min at 70 kg, net of resting: ACSM walking, 70 kcal.
    await expect(sheet.locator("#cardio-estimate-kcal")).toHaveText("70 kcal");
    await expect(sheet.locator("#cardio-estimate-met")).toHaveText("over 20 min");
    await expect(sheet.locator("#cardio-estimate-provenance")).toHaveText("net of resting · at 70 kg");
    await expect(sheet.locator("#cardio-estimate")).toHaveAttribute("data-estimate", "false");
    // Weight is read once, when the sheet first opens, not on every open.
    expect(weightReads()).toBe(before + 1);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await page.locator("#train-today-cardio").click();
    await expect(sheet).toBeVisible();
    expect(weightReads()).toBe(before + 1);
    expect(consoleErrors).toEqual([]);
  });

  test("prices at the latest weigh-in", async ({ page, api }) => {
    api.weights = [{ id: "w1", weight_kg: 80, logged_at: new Date().toISOString() } as MockApi["weights"][number]];
    await openCardio(page);
    await expect(cardioSheet(page).locator("#cardio-estimate-provenance")).toHaveText("net of resting · at 80 kg");
    await expect(cardioSheet(page).locator("#cardio-estimate-kcal")).toHaveText("80 kcal");
  });

  test("the estimate follows typing, and a half-typed number is left alone", async ({ page, api: _api }) => {
    await openCardio(page);
    const duration = field(page, "Duration");
    await duration.fill("40");
    await expect(cardioSheet(page).locator("#cardio-estimate-kcal")).toHaveText("140 kcal");
    const speed = field(page, "Speed");
    await speed.fill("");
    await speed.pressSequentially("6.");
    await expect(speed).toBeFocused();
    await speed.pressSequentially("5");
    await expect(speed).toHaveValue("6.5");
    await expect(cardioSheet(page).locator("#cardio-estimate-met")).toHaveText("over 40 min");
  });

  test("a machine brings its own fields, and a MET band says it is rough", async ({ page, api: _api }) => {
    await openCardio(page);
    const sheet = cardioSheet(page);
    await sheet.getByRole("radio", { name: "Bike" }).click();
    await expect(sheet.getByRole("radio", { name: "Bike" })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.locator(".cardio-field-label")).toHaveText(["Power W", "Duration min"]);
    await expect(field(page, "Power")).toHaveValue("120");
    await sheet.getByRole("radio", { name: "Elliptical" }).click();
    await expect(sheet.locator(".cardio-field-label")).toHaveText(["Resistance", "Duration min"]);
    await expect(sheet.locator("#cardio-estimate-provenance")).toHaveText("rough estimate · net of resting · at 70 kg");
    await expect(sheet.locator("#cardio-estimate")).toHaveAttribute("data-estimate", "true");
  });

  test("segments: added on the same machine, labelled, removable; the picker changes only the first", async ({ page, api: _api }) => {
    await openCardio(page);
    const sheet = cardioSheet(page);
    await sheet.getByRole("radio", { name: "Rower" }).click();
    await sheet.locator("#cardio-add-segment-btn").click();
    await expect(sheet.locator(".cardio-segment-label")).toHaveText(["Segment 1", "Segment 2"]);
    await expect(field(page, "Split", 1)).toHaveValue("135");
    await field(page, "Duration", 1).fill("5");
    await expect(sheet.locator("#cardio-estimate-met")).toHaveText("over 25 min");
    await sheet.getByRole("radio", { name: "Bike" }).click();
    await expect(field(page, "Power")).toHaveValue("120");
    await expect(field(page, "Split")).toHaveValue("135"); // the second segment kept its machine
    await sheet.getByRole("button", { name: "Remove this segment" }).first().click();
    await expect(sheet.locator(".cardio-segment-label")).toHaveCount(0);
    await expect(field(page, "Split")).toHaveValue("135");
    await expect(field(page, "Duration")).toHaveValue("5");
  });

  test("without a duration nothing is saved", async ({ page, api }) => {
    await openCardio(page);
    await field(page, "Duration").fill("");
    await cardioSheet(page).locator("#cardio-save-btn").click();
    await expect(page.locator("#toast-message")).toHaveText("Add a duration first");
    await expect(cardioSheet(page)).toBeVisible();
    expect(api.writes).toEqual([]);
  });

  test("saving with no session today starts one, attaches the cardio and closes", async ({ page, api }) => {
    await openCardio(page);
    await field(page, "Incline").fill("");
    await cardioSheet(page).locator("#cardio-save-btn").click();
    await expect(cardioSheet(page)).toBeHidden();
    await expect(page.locator("#toast-message")).toHaveText("Cardio logged — 200 kcal");
    expect(api.writes.map((w) => w.key)).toEqual(["POST /workouts/sessions", "POST /workouts/sessions/:id/cardio"]);
    expect(api.writes[1]?.body).toEqual({
      session: "s-new-1",
      segments: [{ machine: "treadmill", params: { speed_kmh: 6, incline_percent: "" }, duration_minutes: 20 }],
      net: true,
    });
    // The new session shows on the Train tab at once.
    await expect(page.locator('#train-recent-list .log-item[data-id="s-new-1"]')).toBeVisible();
  });

  test("saving reuses today's open session", async ({ page, api }) => {
    const open = workoutSession("s1", 0, [["Bench Press", "Chest"]]);
    open.ended_at = null;
    api.sessions = [open];
    await openCardio(page);
    await cardioSheet(page).locator("#cardio-save-btn").click();
    await expect(cardioSheet(page)).toBeHidden();
    expect(api.writes.map((w) => w.key)).toEqual(["POST /workouts/sessions/:id/cardio"]);
    expect((api.writes[0]?.body as { session: string }).session).toBe("s1");
  });

  test("Cancel sends nothing, and the next open starts fresh", async ({ page, api }) => {
    await openCardio(page);
    await cardioSheet(page).getByRole("radio", { name: "Bike" }).click();
    await cardioSheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(cardioSheet(page)).toBeHidden();
    await page.locator("#train-today-cardio").click();
    await expect(cardioSheet(page).getByRole("radio", { name: "Treadmill" })).toHaveAttribute("aria-checked", "true");
    expect(api.writes).toEqual([]);
  });
});

test.describe("cardio in the session logger", () => {
  test("lists the session's cardio with readings and provenance", async ({ page, api, consoleErrors }) => {
    seedCardio(api);
    await openLogger(page, "s1");
    const rows = page.locator("#wd-cardio-list .wd-cardio-row");
    await expect(page.locator("#wd-cardio-section .wk-card-label")).toHaveText("Cardio this session");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator(".wd-cardio-name")).toHaveText("Treadmill");
    await expect(rows.nth(0).locator(".wd-cardio-meta")).toHaveText("over 30 min · 6km/h · 2%");
    await expect(rows.nth(0).locator(".wd-cardio-provenance")).toHaveText("net of resting");
    await expect(rows.nth(0).locator(".wd-cardio-kcal")).toHaveText("140");
    await expect(rows.nth(1).locator(".wd-cardio-meta")).toHaveText("over 15 min · Resistance 10");
    await expect(rows.nth(1).locator(".wd-cardio-provenance")).toHaveText("rough estimate");
    await expect(rows.nth(1)).toHaveAttribute("data-estimate", "true");
    expect(consoleErrors).toEqual([]);
  });

  test("a sheet closed over the logger leaves its page held", async ({ page, api }) => {
    seedCardio(api);
    await openLogger(page, "s1");
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
    await page.locator('.wd-cardio-row[data-cardio-id="c1"] .wd-cardio-main').click();
    await expect(page.getByRole("dialog", { name: "Edit cardio" })).toBeVisible();
    await cardioSheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(cardioSheet(page)).toBeHidden();
    await expect(page.locator("#workout-session-view")).toBeVisible();
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
    await page.locator("#ws-close-btn").click();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
  });

  test("a session without cardio shows no cardio section", async ({ page, api }) => {
    api.sessions = [workoutSession("s1", 0, [["Bench Press", "Chest"]])];
    await openLogger(page, "s1");
    await expect(page.locator("#wd-cardio-section")).toHaveCount(0);
    // Not even an empty box: it would add a gap to the logger's column.
    expect(await page.locator("#wd-cardio-root").evaluate((n) => getComputedStyle(n).display)).toBe("none");
  });

  test("a row reopens the sheet on that entry, and saving corrects it", async ({ page, api }) => {
    seedCardio(api);
    await openLogger(page, "s1");
    await page.locator('.wd-cardio-row[data-cardio-id="c1"] .wd-cardio-main').click();
    await expect(page.getByRole("dialog", { name: "Edit cardio" })).toBeVisible();
    await expect(field(page, "Speed")).toHaveValue("6");
    await expect(field(page, "Incline")).toHaveValue("2");
    await expect(field(page, "Duration")).toHaveValue("30");
    // One stored row: no more segments.
    await expect(cardioSheet(page).locator("#cardio-add-segment-btn")).toHaveCount(0);
    await expect(cardioSheet(page).locator("#cardio-save-btn")).toHaveText("Save changes");
    await field(page, "Duration").fill("40");
    await cardioSheet(page).locator("#cardio-save-btn").click();
    await expect(cardioSheet(page)).toBeHidden();
    await expect(page.locator("#toast-message")).toHaveText("Cardio updated — 690 kcal");
    expect(api.writes).toEqual([
      {
        key: "PATCH /workouts/cardio/:id",
        body: { cardio: "c1", machine: "treadmill", params: { speed_kmh: 6, incline_percent: 2 }, duration_minutes: 40, net: true },
      },
    ]);
    await expect(page.locator('.wd-cardio-row[data-cardio-id="c1"] .wd-cardio-kcal')).toHaveText("400");
    await expect(page.locator('.wd-cardio-row[data-cardio-id="c1"] .wd-cardio-meta')).toHaveText("over 40 min · 6km/h · 2%");
    // The logger's own total follows.
    await expect(page.locator("#wd-summary-calories")).toHaveText("690 kcal");
  });

  test("delete: gone at once, undo brings it back, and nothing is sent", async ({ page, api }) => {
    seedCardio(api);
    await openLogger(page, "s1");
    await page.locator('.wd-cardio-row[data-cardio-id="c2"]').getByRole("button", { name: "Delete this cardio entry" }).click();
    await expect(page.locator(".wd-cardio-row")).toHaveCount(1);
    await expect(page.locator("#toast-message")).toHaveText("Cardio entry deleted");
    await page.locator("#toast-action").click();
    await expect(page.locator(".wd-cardio-row")).toHaveCount(2);
    expect(api.writes).toEqual([]);
  });

  test("delete without undo reaches the server once the undo window passes", async ({ page, api }) => {
    seedCardio(api);
    await openLogger(page, "s1");
    await page.locator('.wd-cardio-row[data-cardio-id="c1"]').getByRole("button", { name: "Delete this cardio entry" }).click();
    await expect.poll(() => api.writes.map((w) => w.key), { timeout: 10000 }).toEqual(["DELETE /workouts/cardio/:id"]);
    await expect(page.locator(".wd-cardio-row")).toHaveCount(1);
    await expect(page.locator("#wd-summary-calories")).toHaveText("290 kcal");
  });
});

test.describe("cardio in Romanian", () => {
  test.use({ lang: "ro" });
  test("the sheet follows the language", async ({ page, api: _api }) => {
    await openCardio(page);
    await expect(page.getByRole("dialog", { name: "Adaugă cardio" })).toBeVisible();
    await expect(cardioSheet(page).getByRole("radio", { name: "Bandă" })).toHaveAttribute("aria-checked", "true");
    await expect(cardioSheet(page).locator("#cardio-estimate-met")).toHaveText("în 20 min");
    await expect(cardioSheet(page).locator("#cardio-add-segment-btn")).toHaveText("+ Adaugă un interval");
  });
});

// ---------------------------------------------------------------------------
// The weekly plan (Phase 3.2d)
// ---------------------------------------------------------------------------
const TODAY_WD = (new Date().getDay() + 6) % 7;
const OTHER_WD = (TODAY_WD + 3) % 7;
const longDay = (wd: number, locale = "en-US") => new Date(2024, 0, 1 + wd).toLocaleDateString(locale, { weekday: "long" });
const shortDay = (wd: number, locale = "en-US") => new Date(2024, 0, 1 + wd).toLocaleDateString(locale, { weekday: "short" });

const push = () =>
  routine("r1", "Push", [
    ["Bench Press", "Chest", 4, 8],
    ["Overhead Press", "Shoulders", null, null],
  ]);
const legs = () => routine("r2", "Legs", [["Squat", "Legs", 5, 5]]);

const strip = (page: Page) => page.locator("#plan-week-strip");
const cell = (page: Page, wd: number) => strip(page).locator(`.wd-week-day[data-weekday="${wd}"]`);
const daySheet = (page: Page) => page.locator("#plan-day-sheet");
const picker = (page: Page) => page.locator("#routine-picker-sheet");
const routinesSheet = (page: Page) => page.locator("#routines-sheet");
const editor = (page: Page) => page.locator("#routine-editor-sheet");

async function openRoutines(page: Page) {
  await openTrain(page);
  await page.locator("#train-routines-btn").click();
  await expect(routinesSheet(page)).toBeVisible();
}

test.describe("weekly plan: dashboard and Today", () => {
  test("a planned day shows the dashboard banner, and Start opens the logger with the routine", async ({ page, api, consoleErrors }) => {
    api.routines = [push()];
    api.plan = [planned(TODAY_WD, push())];
    await openApp(page);
    const banner = page.locator("#routine-today-banner");
    await expect(banner).toBeVisible();
    await expect(page.locator("#routine-today-banner-text")).toHaveText("Today is Push · 2 exercises planned");
    await page.locator("#routine-today-banner-btn").click();
    await expect(page.locator("#wd-routine-suggestions")).toBeVisible();
    await expect(page.locator("#wd-routine-suggestions .wd-routine-chip")).toHaveCount(2);
    await expect.poll(() => api.writes.map((w) => w.key)).toEqual(["POST /workouts/sessions"]);
    expect(consoleErrors).toEqual([]);
  });

  test("left open past midnight, the banner follows the new day", async ({ page, api }) => {
    const late = new Date();
    late.setHours(23, 59, 0, 0);
    await page.clock.install({ time: late });
    const tomorrow = (TODAY_WD + 1) % 7;
    api.routines = [push()];
    api.plan = [planned(tomorrow, push())];
    await openApp(page);
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect(page.locator("#routine-today-banner")).toBeHidden();
    await page.clock.runFor(90_000);
    await expect(page.locator("#routine-today-banner")).toBeVisible();
    await expect(page.locator("#routine-today-banner-text")).toHaveText("Today is Push · 2 exercises planned");
  });

  test("the banner is gone after signing out", async ({ page, api }) => {
    api.routines = [push()];
    api.plan = [planned(TODAY_WD, push())];
    await openApp(page);
    await expect(page.locator("#routine-today-banner")).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#logout-btn")).toBeAttached();
    await page.locator("#logout-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(page.locator("#routine-today-banner:not([hidden])")).toHaveCount(0);
  });

  test("an unplanned day has no banner", async ({ page, api }) => {
    api.plan = [planned(OTHER_WD, push())];
    await openApp(page);
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect(page.locator("#routine-today-banner")).toBeHidden();
  });
});

test.describe("weekly plan: week strip", () => {
  test("seven days, Monday first, with today, the plan, rest days and what was trained", async ({ page, api, consoleErrors }) => {
    api.routines = [push(), legs()];
    api.plan = [planned(TODAY_WD, push()), planned(OTHER_WD, legs())];
    api.sessions = [workoutSession("s1", 0, [["Bench Press", "Chest"]])];
    await openTrain(page);
    await expect(strip(page).locator(".wd-week-day")).toHaveCount(7);
    for (let wd = 0; wd < 7; wd++) await expect(cell(page, wd).locator(".wd-week-day-abbr")).toHaveText(shortDay(wd));
    await expect(cell(page, TODAY_WD)).toHaveClass(/wd-week-day-today/);
    await expect(cell(page, TODAY_WD)).toHaveClass(/wd-week-day-selected/);
    await expect(strip(page).locator(".wd-week-day-today")).toHaveCount(1);
    // Today: planned and trained, so the check replaces the dot.
    await expect(cell(page, TODAY_WD).locator(".wd-week-day-label")).toHaveText("Push");
    await expect(cell(page, TODAY_WD)).toHaveClass(/wd-week-day-trained/);
    await expect(cell(page, TODAY_WD).getByRole("img", { name: "trained" })).toBeVisible();
    await expect(cell(page, TODAY_WD).locator(".wd-week-day-dot")).toHaveCount(0);
    // Another planned day, not trained: its dot.
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-label")).toHaveText("Legs");
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-dot")).toHaveCount(1);
    await expect(cell(page, OTHER_WD)).not.toHaveClass(/wd-week-day-trained/);
    // Everything else rests.
    await expect(strip(page).getByRole("img", { name: "Rest day" })).toHaveCount(5);
    expect(consoleErrors).toEqual([]);
  });

  test("a session logged last week does not mark this week", async ({ page, api }) => {
    api.sessions = [workoutSession("old", 7, [["Squat", "Legs"]])];
    await openTrain(page);
    await expect(strip(page).locator(".wd-week-day-trained")).toHaveCount(0);
  });

  test("tapping a day selects it and opens its plan", async ({ page, api }) => {
    api.routines = [push()];
    api.plan = [planned(OTHER_WD, push())];
    await openTrain(page);
    await cell(page, OTHER_WD).click();
    await expect(page.getByRole("dialog", { name: longDay(OTHER_WD) })).toBeVisible();
    await expect(cell(page, OTHER_WD)).toHaveClass(/wd-week-day-selected/);
    await expect(strip(page).locator(".wd-week-day-selected")).toHaveCount(1);
    const rows = daySheet(page).locator(".plan-day-exercise-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveText("Bench Press4×8");
    // No scheme without both targets.
    await expect(rows.nth(1).locator(".plan-day-exercise-scheme")).toHaveCount(0);
    await expect(daySheet(page).locator("#plan-day-change-btn")).toHaveText("Change routine");
    await expect(daySheet(page).locator("#plan-day-clear-btn")).toHaveText("Clear day");
    // The weekday reads as a title, in every language.
    await expect(daySheet(page).locator("h2")).toHaveCSS("text-transform", "capitalize");
    await daySheet(page).getByRole("button", { name: "Close" }).click();
    await expect(daySheet(page)).toBeHidden();
  });

  test("the Today card follows a plan change without leaving the tab", async ({ page, api }) => {
    api.routines = [push()];
    await openTrain(page);
    await expect(page.locator("#train-today-title")).toHaveText("Free session");
    await cell(page, TODAY_WD).click();
    await daySheet(page).locator("#plan-day-assign-btn").click();
    await picker(page).getByRole("button", { name: /Push/ }).click();
    await expect(page.locator("#train-today-title")).toHaveText("Push");
    await expect(page.locator("#train-today-primary")).toHaveText("Start Push");
  });
});

test.describe("weekly plan: assigning and clearing", () => {
  test("an empty day assigns through the picker", async ({ page, api, consoleErrors }) => {
    api.routines = [push(), legs()];
    await openTrain(page);
    await cell(page, OTHER_WD).click();
    await expect(daySheet(page).locator(".plan-day-empty")).toHaveText("No routine planned for this day.");
    await daySheet(page).locator("#plan-day-assign-btn").click();
    await expect(page.getByRole("dialog", { name: "Assign a routine" })).toBeVisible();
    const options = picker(page).locator(".wd-exercise-result");
    await expect(options).toHaveCount(2);
    await expect(options.nth(0)).toHaveText("Push2 exercises");
    await options.nth(1).click();
    await expect(picker(page)).toBeHidden();
    await expect(page.locator("#toast-message")).toHaveText("Legs scheduled.");
    expect(api.writes).toEqual([{ key: "PUT /routines/weekly-plan/:weekday", body: { weekday: OTHER_WD, routine_id: "r2" } }]);
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-label")).toHaveText("Legs");
    await expect(daySheet(page).locator(".plan-day-exercise-row")).toHaveText(["Squat5×5"]);
    // The picker refreshed the routines behind what it showed at once.
    expect(api.calls.filter((c) => c === "GET /routines")).toHaveLength(1);
    expect(consoleErrors).toEqual([]);
  });

  test("a failed assignment says so and leaves the picker open", async ({ page, api }) => {
    api.routines = [push()];
    api.failing.add(`PUT /routines/weekly-plan/${OTHER_WD}`);
    await openTrain(page);
    await cell(page, OTHER_WD).click();
    await daySheet(page).locator("#plan-day-assign-btn").click();
    await picker(page).locator(".wd-exercise-result").click();
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(picker(page)).toBeVisible();
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-rest")).toHaveCount(1);
  });

  test("no routines yet: the picker says so and offers a new one", async ({ page, api: _api }) => {
    await openTrain(page);
    await cell(page, OTHER_WD).click();
    await daySheet(page).locator("#plan-day-assign-btn").click();
    await expect(picker(page).locator(".empty-state")).toHaveText("No routines yet — build one below.");
    await expect(picker(page).locator("#routine-picker-new-btn")).toHaveText("+ New routine");
  });

  test("clear: gone at once, undo brings it back, and nothing is sent", async ({ page, api }) => {
    api.routines = [push()];
    api.plan = [planned(OTHER_WD, push())];
    await openTrain(page);
    await cell(page, OTHER_WD).click();
    await daySheet(page).locator("#plan-day-clear-btn").click();
    await expect(daySheet(page).locator(".plan-day-empty")).toBeVisible();
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-rest")).toHaveCount(1);
    await expect(page.locator("#toast-message")).toHaveText("Day cleared.");
    await page.locator("#toast-action").click();
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-label")).toHaveText("Push");
    await expect(daySheet(page).locator(".plan-day-exercise-row")).toHaveCount(2);
    expect(api.writes).toEqual([]);
  });

  test("clear without undo reaches the server once the undo window passes", async ({ page, api }) => {
    api.routines = [push()];
    api.plan = [planned(OTHER_WD, push())];
    await openTrain(page);
    await cell(page, OTHER_WD).click();
    await daySheet(page).locator("#plan-day-clear-btn").click();
    await expect.poll(() => api.writes, { timeout: 10000 }).toEqual([{ key: "DELETE /routines/weekly-plan/:weekday", body: { weekday: OTHER_WD } }]);
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-rest")).toHaveCount(1);
  });
});

test.describe("weekly plan: routines", () => {
  test("My routines lists them, and an empty list says so", async ({ page, api, consoleErrors }) => {
    await openRoutines(page);
    await expect(page.getByRole("dialog", { name: "My routines" })).toBeVisible();
    await expect(routinesSheet(page).locator("#plan-routines-empty")).toBeVisible();
    await routinesSheet(page).getByRole("button", { name: "Close" }).click();
    api.routines = [push(), legs()];
    await page.locator("#train-routines-btn").click();
    await expect(routinesSheet(page).locator(".plan-routine-row")).toHaveCount(2);
    await expect(routinesSheet(page).locator("#plan-routines-empty")).toBeHidden();
    await expect(routinesSheet(page).locator(".plan-routine-row").nth(0)).toContainText("Push2 exercises");
    expect(consoleErrors).toEqual([]);
  });

  test("building a routine: name, search, targets, remove, save", async ({ page, api }) => {
    api.exercises = [
      { id: 1, name: "Bench Press", category: "Chest", equipment: [], muscles: [] },
      { id: 2, name: "Barbell Row", category: "Back", equipment: [], muscles: [] },
    ];
    await openRoutines(page);
    await routinesSheet(page).locator("#plan-new-routine-btn").click();
    await expect(page.getByRole("dialog", { name: "New routine" })).toBeVisible();
    await expect(editor(page).locator("#routine-editor-name")).toBeFocused();
    await expect(editor(page).locator("#routine-editor-exercises-empty")).toBeVisible();
    await editor(page).locator("#routine-editor-name").fill("  Upper  ");
    const search = editor(page).locator("#routine-exercise-search-input");
    await search.fill("be");
    await editor(page).locator(".wd-exercise-result", { hasText: "Bench Press" }).click();
    await expect(search).toHaveValue("");
    await search.fill("ro");
    await editor(page).locator(".wd-exercise-result", { hasText: "Barbell Row" }).click();
    // A custom exercise through Enter and its muscle-group step.
    await search.fill("Face Pull");
    await search.press("Enter");
    await editor(page).locator(".wd-muscle-chip", { hasText: "Shoulders" }).click();
    const rows = editor(page).locator(".routine-exercise-row");
    await expect(rows).toHaveCount(3);
    await expect(editor(page).locator("#routine-editor-exercises-empty")).toBeHidden();
    await expect(rows.nth(0).locator("input").nth(0)).toHaveValue("3");
    await rows.nth(0).getByRole("spinbutton", { name: "Sets" }).fill("5");
    await rows.nth(0).getByRole("spinbutton", { name: "Reps" }).fill("");
    await rows.nth(1).getByRole("button", { name: "Remove Barbell Row" }).click();
    await expect(rows).toHaveCount(2);
    await editor(page).getByRole("button", { name: "Save routine" }).click();
    await expect(editor(page)).toBeHidden();
    await expect(page.locator("#toast-message")).toHaveText("Routine saved.");
    expect(api.writes).toEqual([
      {
        key: "POST /routines",
        body: {
          name: "Upper",
          exercises: [
            { exercise_name: "Bench Press", category: "Chest", target_sets: 5, target_reps: 10 },
            { exercise_name: "Face Pull", category: "Shoulders", target_sets: 3, target_reps: 10 },
          ],
        },
      },
    ]);
    await expect(routinesSheet(page).locator(".plan-routine-row")).toHaveCount(1);
    await expect(routinesSheet(page).locator(".plan-routine-row-name")).toHaveText("Upper");
    // Created from My routines: scheduled nowhere.
    await expect(strip(page).locator(".wd-week-day-rest")).toHaveCount(7);
  });

  test("a routine needs a name, and a double tap saves once", async ({ page, api }) => {
    await openRoutines(page);
    await routinesSheet(page).locator("#plan-new-routine-btn").click();
    await editor(page).getByRole("button", { name: "Save routine" }).click();
    await expect(editor(page)).toBeVisible();
    await editor(page).locator("#routine-editor-name").fill("   ");
    await editor(page).getByRole("button", { name: "Save routine" }).click();
    await expect(editor(page)).toBeVisible();
    await editor(page).locator("#routine-editor-name").fill("Pull");
    await editor(page).getByRole("button", { name: "Save routine" }).dblclick();
    await expect(editor(page)).toBeHidden();
    expect(api.writes.map((w) => w.key)).toEqual(["POST /routines"]);
  });

  test("editing renames the routine everywhere it is scheduled", async ({ page, api }) => {
    api.routines = [push()];
    api.plan = [planned(OTHER_WD, push())];
    await openRoutines(page);
    await routinesSheet(page).getByRole("button", { name: "Edit Push" }).click();
    await expect(page.getByRole("dialog", { name: "Edit routine" })).toBeVisible();
    await expect(editor(page).locator("#routine-editor-name")).toHaveValue("Push");
    const rows = editor(page).locator(".routine-exercise-row");
    await expect(rows).toHaveCount(2);
    // A missing target shows the default, and that is what gets saved.
    await expect(rows.nth(1).getByRole("spinbutton", { name: "Sets" })).toHaveValue("3");
    await editor(page).locator("#routine-editor-name").fill("Push A");
    await editor(page).getByRole("button", { name: "Save routine" }).click();
    await expect(editor(page)).toBeHidden();
    expect(api.writes).toEqual([
      {
        key: "PATCH /routines/:id",
        body: {
          routine: "r1",
          name: "Push A",
          exercises: [
            { exercise_name: "Bench Press", category: "Chest", target_sets: 4, target_reps: 8 },
            { exercise_name: "Overhead Press", category: "Shoulders", target_sets: 3, target_reps: 10 },
          ],
        },
      },
    ]);
    await expect(routinesSheet(page).locator(".plan-routine-row-name")).toHaveText("Push A");
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-label")).toHaveText("Push A");
  });

  test("an unsaved edit is gone the next time the editor opens", async ({ page, api }) => {
    api.routines = [push()];
    await openRoutines(page);
    await routinesSheet(page).getByRole("button", { name: "Edit Push" }).click();
    await editor(page).locator("#routine-editor-name").fill("Draft");
    await editor(page).getByRole("button", { name: "Remove Bench Press" }).click();
    await page.keyboard.press("Escape");
    await expect(editor(page)).toBeHidden();
    await routinesSheet(page).getByRole("button", { name: "Edit Push" }).click();
    await expect(editor(page).locator("#routine-editor-name")).toHaveValue("Push");
    await expect(editor(page).locator(".routine-exercise-row")).toHaveCount(2);
    expect(api.writes).toEqual([]);
  });

  test("deleting a routine also clears its days, and undo brings both back", async ({ page, api }) => {
    api.routines = [push(), legs()];
    api.plan = [planned(OTHER_WD, push())];
    await openRoutines(page);
    await routinesSheet(page).getByRole("button", { name: "Delete Push" }).click();
    await expect(routinesSheet(page).locator(".plan-routine-row")).toHaveCount(1);
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-rest")).toHaveCount(1);
    await expect(page.locator("#toast-message")).toHaveText("Routine deleted.");
    await page.locator("#toast-action").click();
    await expect(routinesSheet(page).locator(".plan-routine-row")).toHaveCount(2);
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-label")).toHaveText("Push");
    expect(api.writes).toEqual([]);
  });

  test("deleting without undo reaches the server once the undo window passes", async ({ page, api }) => {
    api.routines = [push()];
    await openRoutines(page);
    await routinesSheet(page).getByRole("button", { name: "Delete Push" }).click();
    await expect.poll(() => api.writes, { timeout: 10000 }).toEqual([{ key: "DELETE /routines/:id", body: { routine: "r1" } }]);
  });

  test("a new routine from the picker is scheduled on that day as soon as it is saved", async ({ page, api }) => {
    await openTrain(page);
    await cell(page, OTHER_WD).click();
    await daySheet(page).locator("#plan-day-assign-btn").click();
    await picker(page).locator("#routine-picker-new-btn").click();
    await expect(picker(page)).toBeHidden();
    await editor(page).locator("#routine-editor-name").fill("Arms");
    await editor(page).getByRole("button", { name: "Save routine" }).click();
    await expect(page.locator("#toast-message")).toHaveText("Arms scheduled.");
    expect(api.writes.map((w) => w.key)).toEqual(["POST /routines", "PUT /routines/weekly-plan/:weekday"]);
    expect(api.writes[1]?.body).toEqual({ weekday: OTHER_WD, routine_id: "r-new-1" });
    await expect(cell(page, OTHER_WD).locator(".wd-week-day-label")).toHaveText("Arms");
  });

  test("a picker closed without a choice does not schedule a later routine", async ({ page, api }) => {
    await openTrain(page);
    await cell(page, OTHER_WD).click();
    await daySheet(page).locator("#plan-day-assign-btn").click();
    await page.keyboard.press("Escape");
    await expect(picker(page)).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(daySheet(page)).toBeHidden();
    await page.locator("#train-routines-btn").click();
    await routinesSheet(page).locator("#plan-new-routine-btn").click();
    await editor(page).locator("#routine-editor-name").fill("Core");
    await editor(page).getByRole("button", { name: "Save routine" }).click();
    await expect(editor(page)).toBeHidden();
    expect(api.writes.map((w) => w.key)).toEqual(["POST /routines"]);
  });
});

test.describe("weekly plan in Romanian", () => {
  test.use({ lang: "ro" });
  test("weekdays, the banner and the sheets follow the language", async ({ page, api }) => {
    api.routines = [push()];
    api.plan = [planned(TODAY_WD, push())];
    await openApp(page);
    await expect(page.locator("#routine-today-banner-text")).toHaveText("Azi este Push · 2 exerciții planificate");
    await page.locator('.nav-btn[data-view="train"]').click();
    await expect(cell(page, 0).locator(".wd-week-day-abbr")).toHaveText(shortDay(0, "ro-RO"));
    await expect(strip(page).getByRole("img", { name: "Zi de repaus" })).toHaveCount(6);
    await cell(page, OTHER_WD).click();
    await expect(page.getByRole("dialog", { name: longDay(OTHER_WD, "ro-RO") })).toBeVisible();
    await expect(daySheet(page).locator("#plan-day-assign-btn")).toHaveText("Asignează o rutină");
    await daySheet(page).getByRole("button", { name: "Închide" }).click();
    await page.locator("#train-routines-btn").click();
    await expect(page.getByRole("dialog", { name: "Rutinele mele" })).toBeVisible();
    await expect(routinesSheet(page).locator(".plan-routine-row-count")).toHaveText("2 exerciții");
    await routinesSheet(page).getByRole("button", { name: "Editează Push" }).click();
    await expect(page.getByRole("dialog", { name: "Editează rutina" })).toBeVisible();
    await expect(editor(page).getByRole("button", { name: "Salvează rutina" })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// The session logger (Phase 3.2e)
// ---------------------------------------------------------------------------
const logger = (page: Page) => page.locator("#workout-session-view");
const searchInput = (page: Page) => page.locator("#wd-exercise-search-input");
const results = (page: Page) => page.locator("#wd-exercise-search-results");
const rail = (page: Page) => page.locator("#ws-rail");
const setRows = (page: Page) => page.locator("#wd-set-list .wd-set-row");
const searchRequests = (api: MockApi) => api.requests.filter((r) => r.startsWith("GET /discover/exercises/search"));
const setWrites = (api: MockApi) => api.writes.filter((w) => w.key === "POST /workouts/sessions/:id/sets").map((w) => w.body);

const catalog = (names: [string, string][]) => names.map(([name, category], i) => ({ id: i + 1, name, category, equipment: [], muscles: [] }));
const EIGHT = catalog([
  ["Bench Press", "Chest"],
  ["Incline Bench Press", "Chest"],
  ["Barbell Row", "Back"],
  ["Back Squat", "Legs"],
  ["Barbell Curl", "Arms"],
  ["Bent Over Row", "Back"],
  ["Box Jump", "Legs"],
  ["Bulgarian Split Squat", "Legs"],
]);

/** A session `daysAgo`, started `minutes` before it ended, or still running. */
function timedSession(id: string, daysAgo: number, sets: [string, string | null, number?, number?][], { minutes = 45, running = false } = {}) {
  const s = workoutSession(
    id,
    daysAgo,
    sets.map(([name, cat]) => [name, cat]),
  );
  const end = new Date(s.started_at);
  s.started_at = new Date(end.getTime() - minutes * 60000).toISOString();
  s.ended_at = running ? null : end.toISOString();
  s.sets.forEach((set, i) => {
    const [, , weight, reps] = sets[i] ?? [];
    if (weight !== undefined) set.weight_kg = weight;
    if (reps !== undefined) set.reps = reps;
  });
  return s;
}

/** Train tab → Start workout: a new free session today. */
async function startFree(page: Page) {
  await openTrain(page);
  await page.locator("#train-today-primary").click();
  await expect(logger(page)).toBeVisible();
}

/** Picks `name` from the search, typing `query` first. */
async function pickExercise(page: Page, query: string, name: string) {
  await searchInput(page).fill(query);
  await results(page).locator(".wd-exercise-result", { hasText: new RegExp(`^${name}`) }).first().click();
  await expect(page.locator("#wd-current-exercise-name")).toHaveText(name);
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

test.describe("session logger: opening and closing", () => {
  test("a new session opens on the search, with an empty rail, and holds the page", async ({ page, api, consoleErrors }) => {
    await startFree(page);
    await expect(page.locator("#wd-active-session-title")).toHaveText("Workout");
    // The mock stamps a new session with the suite's start time.
    await expect(page.locator("#ws-elapsed")).toHaveText(/^\d+:\d\d$/);
    await expect(page.locator("#wd-summary-volume")).toHaveText("0 kg");
    await expect(page.locator("#wd-summary-calories")).toHaveText("—");
    await expect(page.locator("#wd-summary-duration")).toHaveText("—");
    await expect(page.locator(".wd-summary-basis")).toHaveText("Net of resting — what the training cost on top of just being alive.");
    await expect(searchInput(page)).toBeFocused();
    await expect(page.locator("#wd-routine-suggestions")).toBeHidden();
    await expect(page.locator("#wd-current-exercise-panel")).toBeHidden();
    await expect(page.locator("#ws-entry")).toBeHidden();
    await expect(page.locator("#wd-rest-timer")).toBeHidden();
    await expect(rail(page).locator(".ws-rail-chip")).toHaveCount(1);
    await expect(rail(page).getByRole("button", { name: "Add an exercise" })).toBeVisible();
    await expect(page.locator("#app")).toHaveClass(/no-scroll/);
    expect(api.writes.map((w) => w.key)).toEqual(["POST /workouts/sessions"]);
    expect(consoleErrors).toEqual([]);
  });

  test("a running session's clock ticks; a finished one shows its totals and stays still", async ({ page, api }) => {
    api.sessions = [timedSession("run", 0, [], { minutes: 2, running: true })];
    await openTrain(page);
    await page.locator("#train-today-primary").click();
    const clock = page.locator("#ws-elapsed");
    await expect(clock).toHaveText(/^2:0\d$/);
    const first = await clock.textContent();
    await expect(clock).not.toHaveText(first ?? "");
    await page.locator("#ws-close-btn").click();

    api.sessions = [timedSession("done", 1, [["Bench Press", "Chest"], ["Bench Press", "Chest"]], { minutes: 45 })];
    await page.reload();
    await expect(page.locator("#view-train")).toBeVisible();
    await page.locator('#train-recent-list .log-item[data-id="done"]').click();
    await expect(clock).toHaveText("45:00");
    await expect(page.locator("#wd-summary-volume")).toHaveText("960 kg");
    await expect(page.locator("#wd-summary-calories")).toHaveText("200 kcal");
    await expect(page.locator("#wd-summary-duration")).toHaveText("45 min");
    const chip = rail(page).locator(".ws-rail-chip", { hasText: "Bench Press" });
    await expect(chip).toHaveClass(/ws-rail-chip-done/);
    await expect(chip.locator(".ws-rail-chip-count")).toHaveText("2");
    await page.waitForTimeout(1200);
    await expect(clock).toHaveText("45:00");
  });

  test("Close and system Back both close it and release the page", async ({ page, api: _api }) => {
    await startFree(page);
    await page.locator("#ws-close-btn").click();
    await expect(logger(page)).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    await page.locator("#train-today-primary").click();
    await expect(logger(page)).toBeVisible();
    await page.goBack();
    await expect(logger(page)).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    await expect(page.locator("#view-train")).toBeVisible();
  });

  test("deleting the session closes it, and undo brings it back with nothing sent", async ({ page, api }) => {
    api.sessions = [timedSession("s1", 0, [["Squat", "Legs"]], { running: true })];
    await openTrain(page);
    await page.locator('#train-recent-list .log-item[data-id="s1"]').click();
    await page.locator("#wd-delete-session-btn").click();
    await expect(logger(page)).toBeHidden();
    await expect(page.locator('#train-recent-list .log-item[data-id="s1"]')).toHaveCount(0);
    await page.locator("#toast-action").click();
    await expect(page.locator('#train-recent-list .log-item[data-id="s1"]')).toBeVisible();
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });
});

test.describe("session logger: exercise search", () => {
  test("waits for a pause, never sends one letter, shows six results, and offers what was typed first", async ({ page, api }) => {
    api.exercises = EIGHT;
    await startFree(page);
    await searchInput(page).pressSequentially("b");
    await page.waitForTimeout(700);
    expect(searchRequests(api)).toEqual([]);
    await searchInput(page).pressSequentially("ar", { delay: 50 });
    const buttons = results(page).locator(".wd-exercise-result");
    await expect(buttons).toHaveCount(7);
    // One request for the whole burst of typing.
    expect(searchRequests(api)).toEqual(["GET /discover/exercises/search?q=bar"]);
    await expect(buttons.first()).toHaveText('Create custom exercise: "bar"');
    await expect(buttons.first()).toHaveClass(/wd-exercise-result-custom/);
    await expect(buttons.nth(1).locator(".wd-exercise-result-name")).toHaveText("Bench Press");
    await expect(buttons.nth(1).locator(".wd-exercise-result-meta")).toHaveText("Chest");
    await expect(results(page).locator(".wd-exercise-search-hint")).toHaveText("+2 more — keep typing to narrow");
    // An exact match is not offered again as a custom exercise.
    await searchInput(page).fill("bench press");
    await expect(results(page).locator(".wd-exercise-result-custom")).toHaveCount(0);
  });

  test("a failed search still offers the typed name, and nothing typed shows nothing", async ({ page, api }) => {
    api.failing.add("GET /discover/exercises/search");
    await startFree(page);
    await searchInput(page).fill("Sled Push");
    await expect(results(page).locator(".wd-exercise-result")).toHaveCount(1);
    await expect(results(page).locator(".wd-exercise-result-custom")).toBeVisible();
    api.failing.clear();
    api.exercises = [];
    await searchInput(page).fill("");
    await expect(results(page).locator(".empty-state")).toHaveText("No exercises found.");
  });

  test("Enter goes to the muscle group, Back restores the results without a request, a group sets the category", async ({ page, api }) => {
    api.exercises = EIGHT;
    await startFree(page);
    await searchInput(page).fill("Face Pull");
    await expect(results(page).locator(".wd-exercise-result-custom")).toBeVisible();
    const before = searchRequests(api).length;
    await searchInput(page).press("Enter");
    const step = results(page).locator(".wd-custom-exercise-confirm");
    await expect(step).toBeVisible();
    await expect(step.locator(".wd-custom-exercise-name")).toHaveText("Face Pull");
    await expect(step.locator(".wd-muscle-chip")).toHaveText(["Chest", "Back", "Legs", "Shoulders", "Arms", "Core"]);
    await step.getByRole("button", { name: "Back to search" }).click();
    await expect(results(page).locator(".wd-exercise-result")).toHaveCount(7);
    await expect(searchInput(page)).toBeFocused();
    await page.waitForTimeout(600);
    expect(searchRequests(api)).toHaveLength(before);
    await results(page).locator(".wd-exercise-result-custom").click();
    await step.locator(".wd-muscle-chip", { hasText: "Shoulders" }).click();
    await expect(page.locator("#wd-current-exercise-name")).toHaveText("Face Pull");
    await page.locator("#wd-set-weight").fill("20");
    await page.locator("#wd-set-reps").fill("15");
    await page.getByRole("button", { name: "+ Add set" }).click();
    await expect.poll(() => setWrites(api)).toEqual([
      { session: "s-new-1", exercise_name: "Face Pull", category: "Shoulders", reps: 15, weight_kg: 20, rpe: null },
    ]);
  });

  test("Skip makes a custom exercise with no muscle group", async ({ page, api }) => {
    await startFree(page);
    await searchInput(page).fill("Farmer Carry");
    await searchInput(page).press("Enter");
    await page.getByRole("button", { name: "Skip — no muscle group" }).click();
    await page.locator("#wd-set-weight").fill("0");
    await page.locator("#wd-set-reps").fill("1");
    await page.getByRole("button", { name: "+ Add set" }).click();
    await expect.poll(() => setWrites(api)).toEqual([
      { session: "s-new-1", exercise_name: "Farmer Carry", category: null, reps: 1, weight_kg: 0, rpe: null },
    ]);
  });
});

test.describe("session logger: logging sets", () => {
  test("last time as placeholders, steppers adopt it, and a set appears before the server answers", async ({ page, api, consoleErrors }) => {
    api.exercises = EIGHT;
    api.sessions = [timedSession("old", 3, [["Bench Press", "Chest", 60, 8]])];
    await startFree(page);
    await pickExercise(page, "bench", "Bench Press");
    const weight = page.locator("#wd-set-weight");
    const reps = page.locator("#wd-set-reps");
    await expect(weight).toHaveAttribute("placeholder", "60");
    await expect(reps).toHaveAttribute("placeholder", "8");
    await expect(page.locator("#wd-ghost-hint")).toHaveText("Last time: 60 kg × 8");
    await expect(page.locator("#ws-entry")).toBeVisible();

    // The first tap takes last time as it is, the next one steps.
    await page.getByRole("button", { name: "Increase weight" }).click();
    await expect(weight).toHaveValue("60");
    await page.getByRole("button", { name: "Increase weight" }).click();
    await expect(weight).toHaveValue("62.5");
    await page.getByRole("button", { name: "Decrease reps" }).click();
    await expect(reps).toHaveValue("8");
    await page.getByRole("button", { name: "Decrease reps" }).click();
    await expect(reps).toHaveValue("7");
    const rpe8 = page.locator('#wd-rpe-scale [data-rpe="8"]');
    await rpe8.click();
    await expect(rpe8).toHaveAttribute("aria-checked", "true");
    await rpe8.click();
    await expect(rpe8).toHaveAttribute("aria-checked", "false");
    await rpe8.click();

    const release = await holdSets(page);
    await page.getByRole("button", { name: "+ Add set" }).click();
    await expect(setRows(page)).toHaveCount(1);
    await expect(setRows(page).first().locator(".wd-set-row-index")).toHaveText("#1");
    await expect(setRows(page).first().locator(".wd-set-row-detail")).toHaveText("62.5kg × 7");
    await expect(setRows(page).first().locator(".wd-set-row-rpe")).toHaveText("RPE 8");
    await expect(page.locator("#wd-rest-timer")).toBeVisible();
    await expect(page.locator("#wd-rest-timer-time")).toHaveText(/^1:(30|29)$/);
    await expect(page.locator("#wd-summary-volume")).toHaveText("438 kg");
    await expect(rail(page).locator(".ws-rail-chip-active .ws-rail-chip-count")).toHaveText("1");
    // Weight and reps stay for the next straight set; only the RPE clears.
    await expect(weight).toHaveValue("62.5");
    await expect(reps).toHaveValue("7");
    await expect(page.locator('#wd-rpe-scale [aria-checked="true"]')).toHaveCount(0);
    await expect(page.locator("#wd-ghost-hint")).toHaveText("Last time: 62.5 kg × 7");
    expect(setWrites(api)).toEqual([]);

    release();
    await expect.poll(() => setWrites(api)).toEqual([{ session: "s-new-2", exercise_name: "Bench Press", category: "Chest", reps: 7, weight_kg: 62.5, rpe: 8 }]);
    await expect(page.locator("#wd-summary-calories")).toHaveText("200 kcal");
    await expect(setRows(page)).toHaveCount(1);
    expect(consoleErrors).toEqual([]);
  });

  test("two quick sets both stay on screen while the first answer lands", async ({ page, api }) => {
    await startFree(page);
    await searchInput(page).fill("Dips");
    await searchInput(page).press("Enter");
    await page.locator(".wd-muscle-chip", { hasText: "Chest" }).click();
    await page.locator("#wd-set-weight").fill("0");
    await page.locator("#wd-set-reps").fill("10");
    const release = await holdSets(page);
    const add = page.getByRole("button", { name: "+ Add set" });
    await add.click();
    await add.click();
    await expect(setRows(page).locator(".wd-set-row-index")).toHaveText(["#1", "#2"]);
    await expect(setRows(page).first().locator(".wd-set-row-detail")).toHaveText("10");
    // The first answer was built before the second set reached the server,
    // and the second row must not vanish when it lands.
    release();
    await expect.poll(() => setWrites(api).length).toBe(1);
    await expect(page.locator("#wd-summary-calories")).toHaveText("200 kcal");
    await expect(setRows(page)).toHaveCount(2);
    release();
    await expect.poll(() => setWrites(api).length).toBe(2);
    await expect(setRows(page).locator(".wd-set-row-index")).toHaveText(["#1", "#2"]);
  });

  test("a rejected set is taken back out and says why", async ({ page, api }) => {
    await startFree(page);
    api.failing.add("POST /workouts/sessions/s-new-1/sets");
    await searchInput(page).fill("Dips");
    await searchInput(page).press("Enter");
    await page.getByRole("button", { name: "Skip — no muscle group" }).click();
    await page.locator("#wd-set-weight").fill("0");
    await page.locator("#wd-set-reps").fill("10");
    await page.getByRole("button", { name: "+ Add set" }).click();
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(setRows(page)).toHaveCount(0);
    await expect(page.locator("#wd-summary-volume")).toHaveText("0 kg");
  });

  test("offline, the set stays and is queued; deleting it sends nothing", async ({ page, api }) => {
    await startFree(page);
    await searchInput(page).fill("Dips");
    await searchInput(page).press("Enter");
    await page.getByRole("button", { name: "Skip — no muscle group" }).click();
    api.down = true;
    await page.locator("#wd-set-weight").fill("0");
    await page.locator("#wd-set-reps").fill("12");
    await page.getByRole("button", { name: "+ Add set" }).click();
    await expect(page.locator("#toast-message")).toHaveText("You're offline — this will sync automatically once you're back online");
    await expect(setRows(page)).toHaveCount(1);
    await setRows(page).first().getByRole("button", { name: "Delete set" }).click();
    await expect(setRows(page)).toHaveCount(0);
    await expect(page.locator("#toast-message")).toHaveText("Set removed.");
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });

  test("deleting a saved set waits for the server", async ({ page, api }) => {
    api.sessions = [timedSession("s1", 0, [["Squat", "Legs", 100, 5], ["Squat", "Legs", 100, 5]], { running: true })];
    await openTrain(page);
    await page.locator('#train-recent-list .log-item[data-id="s1"]').click();
    await rail(page).locator(".ws-rail-chip", { hasText: "Squat" }).click();
    await expect(setRows(page)).toHaveCount(2);
    await setRows(page).nth(1).getByRole("button", { name: "Delete set" }).click();
    await expect(page.locator("#toast-message")).toHaveText("Set removed.");
    await expect(setRows(page)).toHaveCount(1);
    expect(api.writes.filter((w) => w.key === "DELETE /workouts/sets/:id").map((w) => w.body)).toEqual([{ set: "s1-set-2" }]);
    await expect(page.locator("#wd-summary-volume")).toHaveText("500 kg");
  });

  test("the rest timer: +15, −15, Skip, and it ends by itself at zero", async ({ page, api: _api }) => {
    await startFree(page);
    await searchInput(page).fill("Dips");
    await searchInput(page).press("Enter");
    await page.getByRole("button", { name: "Skip — no muscle group" }).click();
    await page.locator("#wd-set-weight").fill("0");
    await page.locator("#wd-set-reps").fill("10");
    const add = page.getByRole("button", { name: "+ Add set" });
    const timer = page.locator("#wd-rest-timer");
    const time = page.locator("#wd-rest-timer-time");
    await add.click();
    await expect(timer).toBeVisible();
    await page.getByRole("button", { name: "Add 15 seconds" }).click();
    await expect(time).toHaveText(/^1:4[45]$/);
    await page.getByRole("button", { name: "Subtract 15 seconds" }).click();
    await expect(time).toHaveText(/^1:(29|30)$/);
    await page.locator("#wd-rest-timer-skip").click();
    await expect(timer).toBeHidden();
    await add.click();
    await expect(timer).toBeVisible();
    for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "Subtract 15 seconds" }).click();
    await expect(timer).toBeHidden();
  });
});

test.describe("session logger: moving between exercises", () => {
  test("the rail switches exercises with fresh fields; + opens a fresh search", async ({ page, api }) => {
    api.exercises = EIGHT;
    await startFree(page);
    await pickExercise(page, "bench", "Bench Press");
    await page.locator("#wd-set-weight").fill("60");
    await page.locator("#wd-set-reps").fill("8");
    await page.locator('#wd-rpe-scale [data-rpe="7"]').click();
    await page.getByRole("button", { name: "+ Add set" }).click();
    await expect(setRows(page)).toHaveCount(1);

    await rail(page).getByRole("button", { name: "Add an exercise" }).click();
    await expect(page.locator("#wd-exercise-picker")).toBeVisible();
    await expect(page.locator("#ws-entry")).toBeHidden();
    await expect(searchInput(page)).toHaveValue("");
    await expect(searchInput(page)).toBeFocused();
    await expect(results(page).locator("*")).toHaveCount(0);
    await pickExercise(page, "row", "Barbell Row");
    await expect(page.locator("#wd-set-weight")).toHaveValue("");
    await expect(page.locator("#wd-set-weight")).toHaveAttribute("placeholder", "");
    await expect(page.locator("#wd-ghost-hint")).toBeHidden();
    await expect(setRows(page)).toHaveCount(0);
    await expect(rail(page).getByRole("tab")).toHaveText(["Bench Press1", "Barbell Row"]);
    await expect(rail(page).getByRole("tab", { name: "Barbell Row" })).toHaveAttribute("aria-selected", "true");

    await page.locator("#wd-set-weight").fill("50");
    await rail(page).getByRole("tab", { name: /Bench Press/ }).click();
    await expect(page.locator("#wd-current-exercise-name")).toHaveText("Bench Press");
    await expect(page.locator("#wd-set-weight")).toHaveValue("");
    await expect(page.locator("#wd-set-weight")).toHaveAttribute("placeholder", "60");
    await expect(setRows(page)).toHaveCount(1);
    // An exercise left before its first set is not part of the session.
    await expect(rail(page).getByRole("tab")).toHaveText(["Bench Press1"]);
  });

  test("a routine's exercises are chips with their scheme, ticked once logged, and on the rail", async ({ page, api }) => {
    api.routines = [push()];
    api.plan = [planned(TODAY_WD, push())];
    await openApp(page);
    await page.locator("#routine-today-banner-btn").click();
    const chips = page.locator("#wd-routine-suggestions .wd-routine-chip");
    await expect(chips).toHaveText(["Bench Press · 4×8", "Overhead Press"]);
    await expect(rail(page).getByRole("tab")).toHaveText(["Bench Press", "Overhead Press"]);
    await chips.first().click();
    await expect(page.locator("#wd-current-exercise-name")).toHaveText("Bench Press");
    await page.locator("#wd-set-weight").fill("60");
    await page.locator("#wd-set-reps").fill("8");
    await page.getByRole("button", { name: "+ Add set" }).click();
    await rail(page).getByRole("button", { name: "Add an exercise" }).click();
    await expect(chips.first()).toHaveClass(/wd-routine-chip-done/);
    await expect(chips.first().locator(".wd-routine-chip-check")).toHaveCount(1);
    await expect(chips.nth(1)).not.toHaveClass(/wd-routine-chip-done/);
  });
});

test.describe("session logger: records and finishing", () => {
  test("the 1RM card: hidden for a new exercise, the best estimate and its trend otherwise, and a PR shines", async ({ page, api }) => {
    api.exercises = EIGHT;
    api.sessions = [timedSession("a", 6, [["Bench Press", "Chest", 60, 8]]), timedSession("b", 3, [["Bench Press", "Chest", 70, 5]])];
    await startFree(page);
    await pickExercise(page, "bench", "Bench Press");
    const card = page.locator("#wd-onerm-card");
    await expect(card).toBeVisible();
    await expect(page.locator("#wd-onerm-value")).toHaveText("81.7 kg");
    await expect(page.locator("#wd-onerm-chart")).toBeVisible();
    await expect(page.locator("#wd-onerm-chart .chart-line")).toHaveCount(1);

    await page.locator("#wd-set-weight").fill("80");
    await page.locator("#wd-set-reps").fill("5");
    await page.getByRole("button", { name: "+ Add set" }).click();
    await expect(page.locator("#toast-message")).toHaveText("New PR — 93.3 kg!");
    await expect(page.locator("#wd-onerm-pr-badge")).toHaveClass(/wd-onerm-pr-shine/);
    await expect(page.locator("#wd-onerm-value")).toHaveText("93.3 kg");

    // A first-ever exercise has no record to beat: no card, no PR.
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { toasts: string[] }).toasts = seen;
      const node = document.getElementById("toast-message");
      if (node) new MutationObserver(() => seen.push(node.textContent ?? "")).observe(node, { childList: true, characterData: true, subtree: true });
    });
    await rail(page).getByRole("button", { name: "Add an exercise" }).click();
    await pickExercise(page, "curl", "Barbell Curl");
    await expect(card).toBeHidden();
    await page.locator("#wd-set-weight").fill("30");
    await page.locator("#wd-set-reps").fill("10");
    await page.getByRole("button", { name: "+ Add set" }).click();
    await expect(card).toBeVisible();
    await expect(page.locator("#wd-onerm-value")).toHaveText("40 kg");
    await expect(page.locator("#wd-onerm-chart")).toBeHidden();
    await expect.poll(() => setWrites(api).length).toBe(2);
    expect(await page.evaluate(() => (window as unknown as { toasts: string[] }).toasts.filter((m) => m.includes("PR")))).toEqual([]);
  });

  test("Finish: one request however often it is tapped, the routine is celebrated, and the logger closes", async ({ page, api }) => {
    api.routines = [push()];
    api.plan = [planned(TODAY_WD, push())];
    await openApp(page);
    await page.locator("#routine-today-banner-btn").click();
    for (const name of ["Bench Press", "Overhead Press"]) {
      await rail(page).getByRole("tab", { name }).click();
      await page.locator("#wd-set-weight").fill("40");
      await page.locator("#wd-set-reps").fill("8");
      await page.getByRole("button", { name: "+ Add set" }).click();
    }
    await expect.poll(() => setWrites(api).length).toBe(2);
    await page.locator("#wd-finish-session-btn").dblclick();
    await expect(logger(page)).toBeHidden();
    await expect(page.locator("#toast-message")).toHaveText("Routine complete. Every exercise you planned, done.");
    expect(api.writes.filter((w) => w.key === "PATCH /workouts/sessions/:id").map((w) => w.body)).toEqual([{ session: "s-new-1", finish: true }]);
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
  });

  test("an ordinary finish says so, and a failed one keeps the logger open", async ({ page, api }) => {
    await startFree(page);
    api.failing.add("PATCH /workouts/sessions/s-new-1");
    await page.locator("#wd-finish-session-btn").click();
    await expect(page.locator("#toast-message")).toHaveText("Something broke on our side");
    await expect(logger(page)).toBeVisible();
    api.failing.clear();
    await page.locator("#wd-finish-session-btn").click();
    await expect(page.locator("#toast-message")).toHaveText("Workout finished.");
    await expect(logger(page)).toBeHidden();
  });

  test("Log from Discover's exercise library opens today's session on that exercise", async ({ page, api }) => {
    api.exercises = EIGHT;
    await openApp(page);
    await page.locator('.nav-btn[data-view="discover"]').click();
    await page.locator("#discover-type-tabs button", { hasText: "Workouts" }).click();
    await page.locator("#discover-exercises-grid").getByText("Back Squat", { exact: true }).click();
    await page.locator("#exercise-detail-log-btn").click();
    await expect(logger(page)).toBeVisible();
    await expect(page.locator("#wd-current-exercise-name")).toHaveText("Back Squat");
    await expect(rail(page).getByRole("tab", { name: "Back Squat" })).toHaveAttribute("aria-selected", "true");
    await page.locator("#wd-set-weight").fill("100");
    await page.locator("#wd-set-reps").fill("5");
    await page.getByRole("button", { name: "+ Add set" }).click();
    await expect.poll(() => setWrites(api)).toEqual([{ session: "s-new-1", exercise_name: "Back Squat", category: "Legs", reps: 5, weight_kg: 100, rpe: null }]);
  });
});

test.describe("session logger in Romanian", () => {
  test.use({ lang: "ro" });
  test("copy, labels and the search follow the language", async ({ page, api }) => {
    api.exercises = catalog([["Bench Press", "Chest"]]);
    await startFree(page);
    await expect(page.locator("#wd-active-session-title")).toHaveText("Antrenament");
    await expect(page.getByRole("button", { name: "Închide antrenamentul" })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Exerciții" })).toBeVisible();
    await expect(page.locator("#wd-finish-session-btn")).toHaveText("Termină antrenamentul");
    // The catalog is English: the query is translated before it leaves.
    await searchInput(page).fill("împins culcat");
    await expect(results(page).locator(".wd-exercise-result").nth(1)).toBeVisible();
    expect(searchRequests(api)).toEqual(["GET /discover/exercises/search?q=bench+press"]);
    await results(page).locator(".wd-exercise-result").nth(1).click();
    await expect(page.locator("#wd-current-exercise-name")).toHaveText("Împins culcat (bench press)");
    await expect(page.getByText("Greutate (kg)")).toBeVisible();
    await expect(page.getByRole("button", { name: "+ Adaugă set" })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Phase 3.2f: the tab itself (TrainTab.tsx), the Progress card
// (now src/progress/DetailSheet.tsx's TrainingBlock), and the sessions in the per-account query cache.
// ---------------------------------------------------------------------------
const longToday = (locale: string) => new Date().toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });

/** The ironlog-db object store the sessions used to be cached in. */
const legacySessionsCopy = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("ironlog-db");
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("workoutSessions")) return resolve(0);
          const req = db.transaction("workoutSessions").objectStore("workoutSessions").count();
          req.onsuccess = () => resolve(req.result);
        };
        open.onerror = () => resolve(-1);
      }),
  );

test.describe("Train tab: the Today card", () => {
  test("a rest day invites a session, offers cardio, and does not offer the free session twice", async ({ page, api, consoleErrors }) => {
    await openTrain(page);
    await expect(page.locator("#train-today-eyebrow")).toHaveText(longToday("en-US"));
    await expect(page.locator("#train-today-badge")).toBeHidden();
    await expect(page.locator("#train-today-title")).toHaveText("Free session");
    await expect(page.locator("#train-today-sub")).toHaveText("Nothing planned for today — start whenever you're ready.");
    await expect(page.locator("#train-today-exercises")).toBeHidden();
    await expect(page.locator("#train-today-stats")).toBeHidden();
    await expect(page.locator("#train-today-secondary")).toBeHidden();
    await expect(page.locator("#train-today-cardio")).toBeVisible();
    await page.locator("#train-today-primary").click();
    await expect(logger(page)).toBeVisible();
    expect(api.writes.filter((w) => w.key === "POST /workouts/sessions")).toHaveLength(1);
    expect(consoleErrors).toEqual([]);
  });

  test("a planned day names the routine, previews four exercises, and still allows an off-plan session", async ({ page, api }) => {
    const big = routine("r9", "Upper", [
      ["Bench Press", "Chest", 4, 8],
      ["Barbell Row", "Back", 4, 8],
      ["Overhead Press", "Shoulders", 3, 10],
      ["Barbell Curl", "Arms", 3, 12],
      ["Tricep Pushdown", "Arms", 3, 12],
      ["Plank", "Core", null, null],
    ]);
    api.routines = [big];
    api.plan = [planned(TODAY_WD, big)];
    await openTrain(page);
    await expect(page.locator("#train-today-title")).toHaveText("Upper");
    await expect(page.locator("#train-today-sub")).toHaveText("6 exercises planned");
    await expect(page.locator("#train-today-exercises .train-today-chip")).toHaveText(["Bench Press", "Barbell Row", "Overhead Press", "Barbell Curl", "+2 more"]);
    await expect(page.locator("#train-today-primary")).toHaveText("Start Upper");
    await expect(page.locator("#train-today-secondary")).toBeVisible();
    await page.locator("#train-today-secondary").click();
    await expect(logger(page)).toBeVisible();
    // The free session starts on the search, not on the routine's chips.
    await expect(page.locator("#wd-routine-suggestions")).toBeHidden();
  });

  test("in progress: the badge and totals, Continue opens it, and a logged set moves them at once", async ({ page, api }) => {
    const run = timedSession("run", 0, [["Bench Press", "Chest", 60, 8]], { minutes: 10, running: true });
    run.calories_burned = 0;
    api.sessions = [run];
    await openTrain(page);
    await expect(page.locator("#train-today-badge")).toHaveText("In progress");
    await expect(page.locator("#train-today-badge")).toHaveAttribute("data-tone", "progress");
    await expect(page.locator("#train-today-title")).toHaveText("Session in progress");
    await expect(page.locator("#train-today-volume")).toHaveText("480 kg");
    await expect(page.locator("#train-today-sets")).toHaveText("1");
    await expect(page.locator("#train-today-calories")).toHaveText("—");
    await expect(page.locator("#train-today-secondary")).toBeHidden();
    await expect(page.locator("#train-today-primary")).toHaveText("Continue session");
    await page.locator("#train-today-primary").click();
    await expect(logger(page)).toBeVisible();
    await rail(page).getByRole("tab", { name: "Bench Press" }).click();
    await page.locator("#wd-set-weight").fill("100");
    await page.locator("#wd-set-reps").fill("5");
    await page.getByRole("button", { name: "+ Add set" }).click();
    await page.locator("#ws-close-btn").click();
    // Optimistic: the card already counts the set the server has not answered.
    await expect(page.locator("#train-today-sets")).toHaveText("2");
    await expect(page.locator("#train-today-volume")).toHaveText("980 kg");
  });

  test("done: the badge and totals, and another session can still be started", async ({ page, api }) => {
    api.sessions = [{ ...timedSession("done", 0, [["Squat", "Legs", 100, 5]], { minutes: 40 }), name: "Leg day" }];
    await openTrain(page);
    await expect(page.locator("#train-today-badge")).toHaveText("Done");
    await expect(page.locator("#train-today-badge")).toHaveAttribute("data-tone", "done");
    await expect(page.locator("#train-today-title")).toHaveText("Leg day");
    await expect(page.locator("#train-today-sub")).toHaveText("Nice work. Logged and counted.");
    await expect(page.locator("#train-today-volume")).toHaveText("500 kg");
    await expect(page.locator("#train-today-calories")).toHaveText("200 kcal");
    await expect(page.locator("#train-today-primary")).toHaveText("Start another session");
    await page.locator("#train-today-primary").click();
    // Today already has a session, so "another" opens it rather than making
    // a second one (startOrOpenSession's rule, unchanged).
    await expect(logger(page)).toBeVisible();
    expect(api.writes.filter((w) => w.key === "POST /workouts/sessions")).toHaveLength(0);
  });
});

test.describe("Train tab: recent sessions and the header", () => {
  test("newest first, six at most, each with its date, sets and burn; a tap opens it", async ({ page, api }) => {
    api.sessions = Array.from({ length: 8 }, (_, i) => ({
      ...workoutSession(`r${i}`, i + 1, [["Squat", "Legs"]]),
      ...(i === 0 ? { name: "Heavy legs" } : i === 1 ? { calories_burned: 0 } : {}),
    }));
    // Sorted on the way out, whatever order the rows arrive in.
    api.sessions.reverse();
    await openTrain(page);
    const rows = page.locator("#train-recent-list .log-item");
    await expect(rows).toHaveCount(6);
    expect(await rows.evaluateAll((li) => li.map((n) => (n as HTMLElement).dataset.id))).toEqual(["r0", "r1", "r2", "r3", "r4", "r5"]);
    const date = (daysAgo: number) =>
      new Date(Date.now() - daysAgo * 86400000).toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" });
    await expect(rows.nth(0).locator(".log-item-name")).toHaveText("Heavy legs");
    await expect(rows.nth(0).locator(".log-item-meta")).toHaveText(`${date(1)} · 1 sets · 200 kcal`);
    await expect(rows.nth(0).locator(".log-item-cal")).toHaveText("200 kcal");
    await expect(rows.nth(1).locator(".log-item-name")).toHaveText("Workout");
    await expect(rows.nth(1).locator(".log-item-meta")).toHaveText(`${date(2)} · 1 sets`);
    await expect(rows.nth(1).locator(".log-item-cal")).toHaveText("");
    await expect(page.locator("#train-recent-empty")).toHaveCount(0);
    await rows.nth(2).click();
    await expect(logger(page)).toBeVisible();
    await expect(rail(page).getByRole("tab", { name: "Squat" })).toBeVisible();
  });

  test("no sessions shows the empty line; Calendar opens the diary on today", async ({ page, api: _api }) => {
    await openTrain(page);
    await expect(page.locator("#train-recent-empty")).toHaveText("No sessions logged yet — your first one starts above.");
    await expect(page.locator("#train-recent-list .log-item")).toHaveCount(0);
    await page.locator("#train-history-btn").click();
    await expect(page.locator("#workout-diary-view")).toBeVisible();
    const selected = page.locator(".wd-calendar-day.wd-selected");
    await expect(selected).toHaveText(String(new Date().getDate()));
    // Another day picked and the diary closed: Calendar still opens on today.
    await page.locator(".wd-calendar-day:not(.wd-selected):not(.wd-other-month)").first().click();
    await expect(selected).not.toHaveText(String(new Date().getDate()));
    await page.locator("#workout-diary-close-btn").click();
    await page.locator("#train-history-btn").click();
    await expect(selected).toHaveText(String(new Date().getDate()));
  });

  test("the Today card moves to the next day when the tab is opened after midnight", async ({ page, api: _api }) => {
    await page.clock.install({ time: new Date(2026, 11, 3, 23, 58) });
    await openTrain(page);
    await expect(page.locator("#train-today-eyebrow")).toHaveText("Thursday, December 3");
    await page.locator('.nav-btn[data-view="dashboard"]').click();
    await page.clock.fastForward("05:00");
    await page.locator('.nav-btn[data-view="train"]').click();
    await expect(page.locator("#train-today-eyebrow")).toHaveText("Friday, December 4");
  });

  test("a deleted session leaves Recent and the Today card at once, and comes back on undo", async ({ page, api }) => {
    api.sessions = [timedSession("t", 0, [["Bench Press", "Chest"]], { minutes: 30 })];
    await openTrain(page);
    await expect(page.locator("#train-today-badge")).toHaveText("Done");
    await page.locator("#train-history-btn").click();
    await page.locator('#wd-session-list .log-item[data-id="t"] [data-action="delete-session"]').click();
    await page.locator("#workout-diary-close-btn").click();
    await expect(page.locator('#train-recent-list .log-item[data-id="t"]')).toHaveCount(0);
    await expect(page.locator("#train-today-badge")).toBeHidden();
    await page.locator("#toast-action").click();
    await expect(page.locator('#train-recent-list .log-item[data-id="t"]')).toBeVisible();
    await expect(page.locator("#train-today-badge")).toHaveText("Done");
  });
});

test.describe("the Progress tab's training card", () => {
  test("one line of this week, the streak, today's burn and the last exercise; Open Train goes to the tab", async ({ page, api }) => {
    api.sessions = [workoutSession("a", 0, [["Bench Press", "Chest"]]), workoutSession("b", 1, [["Squat", "Legs"]]), workoutSession("c", 9, [["Row", "Back"]])];
    await openApp(page);
    await page.locator('.nav-btn[data-view="progress"]').click();
    await page.locator("#bento-tile-training").click();
    const line = page.locator("#workout-diary-card-summary");
    await expect(line).toHaveText("2 this week · 2-day streak · 200 kcal burned today · Last: Bench Press");
    await expect(page.locator("#workout-diary-card-empty")).toBeHidden();
    await page.locator("#workout-diary-open-btn").click();
    await expect(page.locator("#view-train")).toBeVisible();
    await expect(page.locator("#progress-detail-sheet")).toBeHidden();
  });

  test("with no sessions it shows the empty line", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator('.nav-btn[data-view="progress"]').click();
    await page.locator("#bento-tile-training").click();
    await expect(page.locator("#workout-diary-card-empty")).toBeVisible();
    await expect(page.locator("#workout-diary-card-summary")).toBeHidden();
  });
});

test.describe("the sessions in the account's cache", () => {
  test("an offline cold start shows this account's sessions, and the old device-wide copy is gone", async ({ page, api }) => {
    test.setTimeout(60_000);
    api.sessions = [workoutSession("kept", 1, [["Deadlift", "Back"]])];
    await openApp(page);
    // A copy an earlier version wrote into the device-wide store.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open("ironlog-db");
          open.onsuccess = () => {
            const tx = open.result.transaction("workoutSessions", "readwrite");
            tx.objectStore("workoutSessions").put([{ id: "someone-else" }], "latest");
            tx.oncomplete = () => resolve();
          };
        }),
    );
    await page.locator('.nav-btn[data-view="train"]').click();
    await expect(page.locator('#train-recent-list .log-item[data-id="kept"]')).toBeVisible();
    // Written to disk under this account (the throttle is one second).
    await page.waitForTimeout(1500);

    api.down = true;
    await page.reload();
    // The reload comes back on the Train tab (the route is kept).
    await expect(page.locator("#view-train")).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('#train-recent-list .log-item[data-id="kept"]')).toBeVisible({ timeout: 25_000 });
    await expect.poll(() => legacySessionsCopy(page)).toBe(0);
  });

  test("a session started offline survives a reload while still offline", async ({ page, api }) => {
    test.setTimeout(60_000);
    await openTrain(page);
    api.down = true;
    await page.locator("#train-today-primary").click();
    await expect(logger(page)).toBeVisible();
    await page.locator("#ws-close-btn").click();
    await expect(page.locator("#train-today-badge")).toHaveText("In progress");
    await page.waitForTimeout(1500);
    await page.reload();
    // The reload comes back on the Train tab (the route is kept).
    await expect(page.locator("#view-train")).toBeVisible({ timeout: 25_000 });
    await expect(page.locator("#train-today-badge")).toHaveText("In progress", { timeout: 25_000 });

    // Back online: the queued session reaches the server and replaces its
    // local stand-in, not sits beside it.
    api.down = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /workouts/sessions").length).toBe(1);
    await expect(page.locator("#train-recent-list .log-item")).toHaveCount(1);
    await expect(page.locator('#train-recent-list .log-item[data-id^="temp-"]')).toHaveCount(0);
    await expect(page.locator("#train-today-badge")).toHaveText("In progress");
  });

  test("signing out takes the sessions and the open logger with it", async ({ page, api }) => {
    api.sessions = [workoutSession("mine", 1, [["Bench Press", "Chest"]])];
    await openTrain(page);
    await page.locator('#train-recent-list .log-item[data-id="mine"]').click();
    await expect(logger(page)).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(page.locator("#workout-session-view")).toBeHidden();
    // Nothing of this account is left in the mounted tab, in memory or on screen.
    await expect(page.locator("#train-recent-list .log-item")).toHaveCount(0);
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
  });
});

test.describe("Train tab in Romanian", () => {
  test.use({ lang: "ro" });
  test("the Today card, Recent and the header follow the language", async ({ page, api }) => {
    api.sessions = [timedSession("t", 0, [["Bench Press", "Chest"]], { minutes: 30, running: true }), workoutSession("y", 1, [["Squat", "Legs"]])];
    await openTrain(page);
    await expect(page.locator("#view-train h2").first()).toHaveText("Antrenament");
    await expect(page.locator("#train-routines-btn")).toHaveText("Rutine");
    await expect(page.locator("#train-today-eyebrow")).toHaveText(longToday("ro-RO"));
    await expect(page.locator("#train-today-badge")).toHaveText("În curs");
    await expect(page.locator("#train-today-primary")).toHaveText("Continuă antrenamentul");
    await expect(page.locator(".train-today-stat-label")).toHaveText(["Volum", "Serii", "Calorii estimate"]);
    await expect(page.locator('#train-recent-list .log-item[data-id="y"] .log-item-meta')).toContainText("1 serii · 200 kcal");
  });
});
