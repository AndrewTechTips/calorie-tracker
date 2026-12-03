// The Train tab, ported to React one part at a time (UPGRADE_PLAN.md Phase
// 3.2), end to end on the production build against the mocked API. Each test
// pins a row of that part's parity checklist.
import type { Page } from "@playwright/test";
import { expect, type MockApi, openApp, test, workoutSession } from "./fixtures";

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
