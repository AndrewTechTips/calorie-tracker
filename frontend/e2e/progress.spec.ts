// The Progress tab: the Weight detail sheet's weight and body-measurement halves, the
// add/edit measurement sheet, and the tab forgetting an account at sign-out.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test } from "./fixtures";

type Schemas = components["schemas"];

const day = (n: number, hour = 7) => `2026-11-${String(n).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00Z`;
const weight = (id: string, kg: number, n: number): Schemas["WeightLogResponse"] => ({ id, weight_kg: kg, logged_at: day(n) });
const measurement = (id: string, name: string, value: number, n: number, unit = "cm"): Schemas["MeasurementResponse"] => ({
  id,
  name,
  value,
  unit,
  logged_at: day(n, 8),
  created_at: day(n, 8),
});

const detail = (page: Page) => page.locator("#progress-detail-sheet");
const weightList = (page: Page) => page.locator("#weight-list");
const measurementList = (page: Page) => page.locator("#measurement-list");
const measurementSheet = (page: Page) => page.locator("#measurement-sheet");
const toast = (page: Page) => page.locator("#toast");

async function openProgress(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator("#view-progress")).toBeVisible();
  await expect(page.locator("#progress-skeleton")).toBeHidden();
}

async function openWeightSheet(page: Page) {
  await openProgress(page);
  await page.locator("#bento-tile-weight").click();
  await expect(detail(page)).toBeVisible();
  await expect(page.locator("#progress-detail-title")).toHaveText("Body weight");
}

test.describe("Progress → Weight: the weight half", () => {
  test("no weigh-ins: the empty state, no stat, no chart, no legend, no toggle", async ({ page, api: _api }) => {
    await openWeightSheet(page);
    await expect(page.locator("#weight-empty")).toBeVisible();
    await expect(page.locator("#weight-empty")).toContainText("No weigh-ins yet.");
    await expect(page.locator("#weight-current-stat")).toBeHidden();
    await expect(page.locator("#weight-trend-chart")).toHaveAttribute("hidden", "");
    await expect(page.locator("#weight-chart-legend")).toBeHidden();
    await expect(page.locator("#weight-list-toggle")).toBeHidden();
    await expect(page.locator("#weight-input")).toHaveAttribute("placeholder", "e.g. 78.5");
  });

  test("one weigh-in: the number alone, still no chart", async ({ page, api }) => {
    api.weights = [weight("a", 80, 1)];
    await openWeightSheet(page);
    await expect(page.locator("#weight-current-value")).toHaveText("80 kg");
    await expect(page.locator("#weight-current-delta")).toHaveText("");
    await expect(page.locator("#weight-current-delta")).toHaveClass("weight-current-delta mono");
    await expect(page.locator("#weight-trend-rate")).toBeHidden();
    await expect(page.locator("#weight-verdict")).toHaveAttribute("hidden", "");
    await expect(page.locator("#weight-trend-rate")).toHaveAttribute("hidden", "");
    await expect(page.locator("#weight-trend-chart")).toHaveAttribute("hidden", "");
    await expect(page.locator("#weight-empty")).toBeHidden();
    await expect(weightList(page).locator(".log-item")).toHaveCount(1);
  });

  test("two: the change since the last one and the chart with its legend", async ({ page, api }) => {
    api.weights = [weight("b", 80.4, 2), weight("a", 80, 1)];
    await openWeightSheet(page);
    await expect(page.locator("#weight-current-delta")).toHaveText("+0.4 kg vs last");
    await expect(page.locator("#weight-current-delta")).toHaveClass(/trend-up/);
    await expect(page.locator("#weight-trend-rate")).toBeHidden();
    await expect(page.locator("#weight-trend-chart")).not.toHaveAttribute("hidden");
    await expect(page.locator("#weight-trend-chart path.chart-line-raw")).toHaveCount(1);
    await expect(page.locator("#weight-trend-chart path.chart-line-smoothed")).toHaveCount(1);
    // Drawn while the sheet was still closed (no width to measure), then
    // measured again once it opened: the drawing spans the real width.
    await expect
      .poll(() =>
        page.locator("#weight-trend-chart").evaluate((svg) => {
          const box = Number((svg.getAttribute("viewBox") || "").split(" ")[2]);
          return box === Math.round(svg.getBoundingClientRect().width);
        }),
      )
      .toBe(true);
    expect(await page.locator("#weight-trend-chart").evaluate((svg) => Math.round(svg.getBoundingClientRect().width))).not.toBe(320);
    await expect(page.locator("#weight-chart-legend")).toBeVisible();
    await expect(page.locator("#weight-chart-legend")).toContainText("Raw weigh-ins");
    await expect(page.locator("#weight-chart-legend")).toContainText("Smoothed trend");
  });

  test("an unchanged weigh-in reads as no change", async ({ page, api }) => {
    api.weights = [weight("b", 80, 2), weight("a", 80, 1)];
    await openWeightSheet(page);
    await expect(page.locator("#weight-current-delta")).toHaveText("no change");
    await expect(page.locator("#weight-current-delta")).toHaveClass("weight-current-delta mono");
  });

  test("three or more: the weekly rate and the plain-word verdict", async ({ page, api }) => {
    api.weights = [weight("c", 79, 3), weight("b", 79.5, 2), weight("a", 80, 1)];
    await openWeightSheet(page);
    await expect(page.locator("#weight-current-value")).toHaveText("79 kg");
    await expect(page.locator("#weight-current-delta")).toHaveText("-0.5 kg vs last");
    await expect(page.locator("#weight-current-delta")).toHaveClass(/trend-down/);
    await expect(page.locator("#weight-trend-rate")).toBeVisible();
    await expect(page.locator("#weight-trend-rate")).toHaveText("-3.5 kg/wk avg");
    await expect(page.locator("#weight-trend-rate")).toHaveClass(/trend-down/);
    await expect(page.locator("#weight-verdict")).toBeVisible();
    await expect(page.locator("#weight-verdict")).toHaveAttribute("data-kind", "down");
    await expect(page.locator("#weight-verdict")).toHaveText(/^Trending down, about [\d.]+ kg\/week$/);
    // The history, newest first, with each day's date.
    await expect(weightList(page).locator(".log-item .log-item-name")).toHaveText(["79 kg", "79.5 kg", "80 kg"]);
    await expect(weightList(page).locator(".log-item").first().locator(".log-item-meta")).toHaveText("Nov 3");
    await expect(weightList(page).locator(".log-item").first()).toHaveAttribute("data-id", "c");
    // Three rows fit the collapsed list: no toggle.
    await expect(page.locator("#weight-list-toggle")).toBeHidden();
  });

  test("the verdict's rate comes from the smoothed line, read oldest first", async ({ page, api }) => {
    // Flat, then falling: the smoothed line lags, so it reads 1.1 kg/week
    // (read newest first it would be 2.3).
    api.weights = [78, 79, 80, 80, 80].map((kg, i) => weight(`v${i}`, kg, 5 - i));
    await openWeightSheet(page);
    await expect(page.locator("#weight-verdict")).toHaveText("Trending down, about 1.1 kg/week");
  });

  test("a steady trend says so", async ({ page, api }) => {
    api.weights = [weight("c", 80, 3), weight("b", 80, 2), weight("a", 80, 1)];
    await openWeightSheet(page);
    await expect(page.locator("#weight-verdict")).toHaveText("Holding steady — this is maintenance");
    await expect(page.locator("#weight-verdict")).toHaveAttribute("data-kind", "steady");
  });

  test("a long history collapses to three rows behind Show more, and expands", async ({ page, api }) => {
    api.weights = [5, 4, 3, 2, 1].map((n) => weight(`w${n}`, 80 - n / 10, n));
    await openWeightSheet(page);
    const toggle = page.locator("#weight-list-toggle");
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveText("Show 2 more");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(weightList(page)).toHaveClass(/collapsible/);
    await expect(weightList(page).locator(".log-item").nth(4)).not.toBeInViewport();
    await toggle.click();
    await expect(toggle).toHaveText("Show less");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(weightList(page)).toHaveClass(/expanded/);
  });

  test("folded, a long history lays out only the three rows it shows", async ({ page, api }) => {
    api.weights = Array.from({ length: 20 }, (_, i) => weight(`w${20 - i}`, 80 - i / 10, 20 - i));
    await openWeightSheet(page);
    const toggle = page.locator("#weight-list-toggle");
    const laidOut = () => weightList(page).evaluate((list) => [...list.querySelectorAll(".log-item")].filter((row) => (row as HTMLElement).offsetHeight > 0).length);
    await expect(toggle).toHaveText("Show 17 more");
    await expect(weightList(page).locator(".log-item")).toHaveCount(20);
    expect(await laidOut()).toBe(3);

    await toggle.click();
    expect(await laidOut()).toBe(20);
    await expect(weightList(page).locator(".log-item").nth(19)).toBeAttached();
    await page.waitForTimeout(700); // unfolded
    expect(await laidOut()).toBe(20);

    // Folding: they are there until they have slid out of sight.
    await toggle.click();
    expect(await laidOut()).toBe(20);
    await expect.poll(laidOut).toBe(3);
    await expect(toggle).toHaveText("Show 17 more");

    // Two quick taps: it ends as the last one left it, with nothing stuck.
    await toggle.click();
    await toggle.click();
    await expect.poll(laidOut).toBe(3);
    await toggle.click();
    await expect.poll(laidOut).toBe(20);

    // One more weigh-in, folded: still three, and the newest is the first.
    await toggle.click();
    await expect.poll(laidOut).toBe(3);
    await page.locator("#weight-input").fill("77.7");
    await page.locator("#weight-form button[type=submit]").click();
    await expect(weightList(page).locator(".log-item")).toHaveCount(21);
    expect(await laidOut()).toBe(3);
    await expect(weightList(page).locator(".log-item").first()).toContainText("77.7 kg");
  });

  test("logging a weigh-in posts it, clears the field, and the history reloads with it", async ({ page, api }) => {
    api.weights = [weight("a", 80, 1)];
    await openWeightSheet(page);
    await page.locator("#weight-input").fill("79.2");
    await page.locator("#weight-form button[type=submit]").click();
    await expect(toast(page)).toContainText("Weight logged!");
    expect(api.writes.filter((w) => w.key === "POST /weight").map((w) => w.body)).toEqual([{ weight_kg: 79.2 }]);
    await expect(page.locator("#weight-input")).toHaveValue("");
    await expect(page.locator("#weight-current-value")).toHaveText("79.2 kg");
    await expect(weightList(page).locator(".log-item")).toHaveCount(2);
    await expect(page.locator("#weight-trend-chart")).not.toHaveAttribute("hidden");
    // The bento tile behind the sheet follows too.
    await expect(page.locator("#bento-weight-value")).toHaveText("79.2 kg");
  });

  test("two taps in one frame log one weigh-in", async ({ page, api }) => {
    await openWeightSheet(page);
    await page.locator("#weight-input").fill("81");
    await page.locator("#weight-form button[type=submit]").evaluate((b: HTMLButtonElement) => {
      b.click();
      b.click();
    });
    await expect(toast(page)).toContainText("Weight logged!");
    expect(api.writes.filter((w) => w.key === "POST /weight")).toHaveLength(1);
  });

  test("a weight that is not above zero is not sent, even past the browser's own checks", async ({ page, api }) => {
    await openWeightSheet(page);
    await page.locator("#weight-form").evaluate((f: HTMLFormElement) => {
      f.noValidate = true;
    });
    for (const value of ["0", "-4", ""]) {
      await page.locator("#weight-input").fill(value);
      await page.locator("#weight-form").evaluate((f: HTMLFormElement) => f.requestSubmit());
    }
    await page.waitForTimeout(200);
    expect(api.writes.filter((w) => w.key === "POST /weight")).toHaveLength(0);
  });

  test("a failed weigh-in says why, keeps what was typed, and the button works again", async ({ page, api }) => {
    api.failing.add("POST /weight");
    await openWeightSheet(page);
    await page.locator("#weight-input").fill("79");
    await page.locator("#weight-form button[type=submit]").click();
    await expect(toast(page)).toContainText("Something broke on our side");
    await expect(page.locator("#weight-input")).toHaveValue("79");
    await expect(page.locator("#weight-form button[type=submit]")).toBeEnabled();
    await expect(page.locator("#weight-empty")).toBeVisible();
  });

  test("deleting a weigh-in removes it at once; Undo puts it back and nothing is deleted", async ({ page, api }) => {
    api.weights = [weight("b", 80.4, 2), weight("a", 80, 1)];
    await openWeightSheet(page);
    await weightList(page).locator('.log-item[data-id="b"] [data-action="delete-weight"]').click();
    await expect(weightList(page).locator(".log-item")).toHaveCount(1);
    await expect(page.locator("#weight-current-value")).toHaveText("80 kg");
    await expect(page.locator("#weight-trend-chart")).toHaveAttribute("hidden", "");
    await expect(page.locator("#weight-chart-legend")).toBeHidden();
    await expect(toast(page)).toContainText("Removed");
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(weightList(page).locator(".log-item")).toHaveCount(2);
    await expect(page.locator("#weight-current-value")).toHaveText("80.4 kg");
    await page.waitForTimeout(6500);
    expect(api.writes.filter((w) => w.key === "DELETE /weight/:id")).toHaveLength(0);
  });

  test("without Undo the delete reaches the server once the window passes", async ({ page, api }) => {
    api.weights = [weight("b", 80.4, 2), weight("a", 80, 1)];
    await openWeightSheet(page);
    await weightList(page).locator('.log-item[data-id="a"] [data-action="delete-weight"]').click();
    await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /weight/:id").map((w) => w.body), { timeout: 9000 }).toEqual([
      { weight: "a" },
    ]);
    await expect(weightList(page).locator(".log-item")).toHaveCount(1);
  });

  test("a delete the server refuses comes back, with the reason", async ({ page, api }) => {
    api.weights = [weight("b", 80.4, 2), weight("a", 80, 1)];
    api.failing.add("DELETE /weight/a");
    await openWeightSheet(page);
    await weightList(page).locator('.log-item[data-id="a"] [data-action="delete-weight"]').click();
    await expect(weightList(page).locator(".log-item")).toHaveCount(1);
    await expect(toast(page)).toContainText("Something broke on our side", { timeout: 9000 });
    await expect(weightList(page).locator(".log-item")).toHaveCount(2);
  });

  test("reopening the sheet does not rebuild or re-animate the rows", async ({ page, api }) => {
    api.weights = [weight("b", 80.4, 2), weight("a", 80, 1)];
    await openWeightSheet(page);
    await weightList(page).locator('.log-item[data-id="a"]').evaluate((li) => {
      (li as HTMLElement & { _marker?: boolean })._marker = true;
    });
    await expect(weightList(page).locator(".log-item.is-inserted")).toHaveCount(0);
    await detail(page).locator(".progress-detail-close").click();
    await expect(detail(page)).toBeHidden();
    await page.locator("#bento-tile-weight").click();
    await expect(detail(page)).toBeVisible();
    expect(
      await weightList(page)
        .locator('.log-item[data-id="a"]')
        .evaluate((li) => (li as HTMLElement & { _marker?: boolean })._marker === true),
    ).toBe(true);
    await expect(weightList(page).locator(".log-item.is-inserted")).toHaveCount(0);
  });

  test("a new weigh-in plays the entrance; the rows already there do not", async ({ page, api }) => {
    api.weights = [weight("a", 80, 1)];
    await openWeightSheet(page);
    await expect(weightList(page).locator(".log-item.is-inserted")).toHaveCount(0);
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __inserted: string[] }).__inserted = seen;
      new MutationObserver((records) => {
        for (const r of records) {
          for (const n of [r.target, ...r.addedNodes]) {
            if (n instanceof HTMLElement && n.classList.contains("is-inserted")) seen.push(n.dataset.id ?? "");
          }
        }
      }).observe(document.getElementById("weight-list") as HTMLElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    });
    await page.locator("#weight-input").fill("79");
    await page.locator("#weight-form button[type=submit]").click();
    const fresh = weightList(page).locator('.log-item[data-id="w-new-1"]');
    await expect(fresh).toHaveCount(1);
    // Set on insert, cleared by its own animationend.
    await expect(fresh).not.toHaveClass(/is-inserted/);
    await expect(weightList(page).locator('.log-item[data-id="a"]')).not.toHaveClass(/is-inserted/);
    const inserted = await page.evaluate(() => [...new Set((window as unknown as { __inserted: string[] }).__inserted)]);
    expect(inserted).toEqual(["w-new-1"]);
  });
});

test.describe("Progress → Weight: body measurements", () => {
  const rows = () => [
    measurement("m4", "Waist", 80, 4),
    measurement("m3", "Arm", 35.5, 3),
    measurement("m2", "Waist", 81, 2),
    measurement("m1", "Waist", 82, 1),
  ];

  test("no measurements: the empty state, only All in the filter, no chart", async ({ page, api: _api }) => {
    await openWeightSheet(page);
    await expect(page.locator("#measurement-empty")).toBeVisible();
    await expect(page.locator("#measurement-empty")).toContainText("No measurements logged yet.");
    await expect(page.locator("#measurement-filter option")).toHaveText(["All measurements"]);
    // Its own block, after the forecast, not inside the weight block.
    await expect(page.locator("#progress-measurements-root #measurement-list")).toHaveCount(1);
    await expect(page.locator("#progress-weight-root #measurement-list")).toHaveCount(0);
    await expect(page.locator("#progress-weight-root #weight-list")).toHaveCount(1);
    await expect(page.locator("#measurement-trend-chart")).toHaveAttribute("hidden", "");
  });

  // Chrome draws the whole sheet again on every frame while a <select> in it is
  // drawn, so its words wait for the sheet to stop (components/sheets.ts).
  test("the filter's words wait until the sheet is up, and its box keeps its size", async ({ page, api: _api }) => {
    await openWeightSheet(page);
    const filter = page.locator("#measurement-filter");
    const sheet = page.locator("#progress-detail-sheet > .sheet");
    await expect(sheet).not.toHaveAttribute("data-moving", "");
    await expect(filter).toHaveCSS("content-visibility", "visible");
    const still = await filter.boundingBox();
    await sheet.evaluate((node) => node.setAttribute("data-moving", ""));
    await expect(filter).toHaveCSS("content-visibility", "hidden");
    expect((await filter.boundingBox())?.height).toBe(still?.height);
  });

  test("the history, newest first, with the value, unit, date and time; names sorted in the filter", async ({ page, api }) => {
    api.measurements = rows();
    await openWeightSheet(page);
    const items = measurementList(page).locator(".log-item");
    await expect(items).toHaveCount(4);
    await expect(items.locator(".log-item-name")).toHaveText(["Waist", "Arm", "Waist", "Waist"]);
    await expect(items.first().locator(".log-item-cal")).toHaveText("80cm");
    await expect(items.nth(1).locator(".log-item-cal")).toHaveText("35.5cm");
    await expect(items.first().locator(".log-item-meta")).toHaveText(/^Nov 4, \d{1,2}:00\s?[AP]M$/);
    await expect(page.locator("#measurement-filter option")).toHaveText(["All measurements", "Arm", "Waist"]);
    await expect(page.locator("#measurement-list-toggle")).toHaveText("Show 1 more");
    // All names at once: no line (it would mix them).
    await expect(page.locator("#measurement-trend-chart")).toHaveAttribute("hidden", "");
  });

  test("a name is never read as markup", async ({ page, api }) => {
    api.measurements = [measurement("x", "<img src=x onerror=alert(1)>", 10, 1, "<b>cm</b>")];
    await openWeightSheet(page);
    const item = measurementList(page).locator(".log-item");
    await expect(item.locator(".log-item-name")).toHaveText("<img src=x onerror=alert(1)>");
    await expect(item.locator(".log-item-cal")).toHaveText("10<b>cm</b>");
    await expect(measurementList(page).locator("img, b")).toHaveCount(0);
  });

  test("filtering to one name narrows the list and draws its line; back to All hides it", async ({ page, api }) => {
    api.measurements = rows();
    await openWeightSheet(page);
    await page.locator("#measurement-filter").selectOption("Waist");
    await expect(measurementList(page).locator(".log-item")).toHaveCount(3);
    await expect(page.locator("#measurement-trend-chart")).not.toHaveAttribute("hidden");
    await expect(page.locator("#measurement-trend-chart path.chart-line")).toHaveCount(1);
    await expect(page.locator("#measurement-list-toggle")).toBeHidden();
    // One point is not a line.
    await page.locator("#measurement-filter").selectOption("Arm");
    await expect(measurementList(page).locator(".log-item")).toHaveCount(1);
    await expect(page.locator("#measurement-trend-chart")).toHaveAttribute("hidden", "");
    await page.locator("#measurement-filter").selectOption("");
    await expect(measurementList(page).locator(".log-item")).toHaveCount(4);
    await expect(page.locator("#measurement-trend-chart")).toHaveAttribute("hidden", "");
  });

  test("deleting the last entry of the filtered name falls back to All", async ({ page, api }) => {
    api.measurements = rows();
    await openWeightSheet(page);
    await page.locator("#measurement-filter").selectOption("Arm");
    await measurementList(page).locator('.log-item[data-id="m3"] [data-action="delete-measurement"]').click();
    await expect(page.locator("#measurement-filter")).toHaveValue("");
    await expect(page.locator("#measurement-filter option")).toHaveText(["All measurements", "Waist"]);
    await expect(measurementList(page).locator(".log-item")).toHaveCount(3);
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(measurementList(page).locator(".log-item")).toHaveCount(4);
    await expect(page.locator("#measurement-filter option")).toHaveText(["All measurements", "Arm", "Waist"]);
  });

  test("+ Add opens an empty sheet on now, in centimetres, offering the names already used", async ({ page, api }) => {
    api.measurements = rows();
    await openWeightSheet(page);
    await page.locator("#new-measurement-btn").click();
    const sheet = measurementSheet(page);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("dialog")).toHaveAccessibleName("Add measurement");
    await expect(sheet.locator("#measurement-name")).toHaveValue("");
    await expect(sheet.locator("#measurement-value")).toHaveValue("");
    await expect(sheet.locator("#measurement-unit")).toHaveValue("cm");
    const now = await page.evaluate(() => {
      const d = new Date();
      const p = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    });
    await expect(sheet.locator("#measurement-date")).toHaveValue(now);
    await expect(sheet.locator("#measurement-time")).toHaveValue(/^\d{2}:\d{2}$/);
    await expect(page.locator("#measurement-name-options option")).toHaveCount(2);
    expect(await page.locator("#measurement-name-options option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value))).toEqual([
      "Arm",
      "Waist",
    ]);
  });

  test("saving a new one posts it, closes the sheet, and the list reloads with it", async ({ page, api }) => {
    await openWeightSheet(page);
    await page.locator("#new-measurement-btn").click();
    const sheet = measurementSheet(page);
    await sheet.locator("#measurement-name").fill("  Chest ");
    await sheet.locator("#measurement-value").fill("101.5");
    await sheet.locator("#measurement-unit").fill("");
    await sheet.locator("#measurement-date").fill("2026-11-10");
    await sheet.locator("#measurement-time").fill("09:15");
    await sheet.locator("#measurement-submit-btn").click();
    await expect(toast(page)).toContainText("Measurement logged!");
    await expect(sheet).toBeHidden();
    const expectedAt = await page.evaluate(() => new Date("2026-11-10T09:15").toISOString());
    expect(api.writes.filter((w) => w.key === "POST /measurements").map((w) => w.body)).toEqual([
      { name: "Chest", value: 101.5, unit: "cm", logged_at: expectedAt },
    ]);
    await expect(measurementList(page).locator(".log-item .log-item-name")).toHaveText(["Chest"]);
    await expect(page.locator("#measurement-filter option")).toHaveText(["All measurements", "Chest"]);
  });

  test("editing opens on the entry, sends the change, and says Updated", async ({ page, api }) => {
    api.measurements = rows();
    await openWeightSheet(page);
    await measurementList(page).locator('.log-item[data-id="m3"] [data-action="edit-measurement"]').click();
    const sheet = measurementSheet(page);
    await expect(sheet.getByRole("dialog")).toHaveAccessibleName("Edit measurement");
    await expect(sheet.locator("#measurement-name")).toHaveValue("Arm");
    await expect(sheet.locator("#measurement-value")).toHaveValue("35.5");
    await expect(sheet.locator("#measurement-unit")).toHaveValue("cm");
    const local = await page.evaluate((iso) => {
      const d = new Date(iso);
      const p = (n: number) => String(n).padStart(2, "0");
      return [`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, `${p(d.getHours())}:${p(d.getMinutes())}`];
    }, day(3, 8));
    await expect(sheet.locator("#measurement-date")).toHaveValue(local[0] as string);
    await expect(sheet.locator("#measurement-time")).toHaveValue(local[1] as string);
    await sheet.locator("#measurement-value").fill("36");
    await sheet.locator("#measurement-submit-btn").click();
    await expect(toast(page)).toContainText("Updated!");
    await expect(sheet).toBeHidden();
    const patch = api.writes.filter((w) => w.key === "PATCH /measurements/:id").map((w) => w.body);
    expect(patch).toEqual([{ measurement: "m3", name: "Arm", value: 36, unit: "cm", logged_at: new Date(day(3, 8)).toISOString() }]);
    expect(api.writes.filter((w) => w.key === "POST /measurements")).toHaveLength(0);
    await expect(measurementList(page).locator('.log-item[data-id="m3"] .log-item-cal')).toHaveText("36cm");
  });

  test("an edit after an add starts from the entry, and an add after an edit starts empty", async ({ page, api }) => {
    api.measurements = rows();
    await openWeightSheet(page);
    await page.locator("#new-measurement-btn").click();
    await measurementSheet(page).locator("#measurement-name").fill("Half typed");
    await measurementSheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(measurementSheet(page)).toBeHidden();
    await measurementList(page).locator('.log-item[data-id="m4"] [data-action="edit-measurement"]').click();
    await expect(measurementSheet(page).locator("#measurement-name")).toHaveValue("Waist");
    await page.keyboard.press("Escape");
    await expect(measurementSheet(page)).toBeHidden();
    await page.locator("#new-measurement-btn").click();
    await expect(measurementSheet(page).locator("#measurement-name")).toHaveValue("");
    await expect(measurementSheet(page).getByRole("dialog")).toHaveAccessibleName("Add measurement");
  });

  test("a failed save says why and keeps the sheet open with what was typed", async ({ page, api }) => {
    api.failing.add("POST /measurements");
    await openWeightSheet(page);
    await page.locator("#new-measurement-btn").click();
    const sheet = measurementSheet(page);
    await sheet.locator("#measurement-name").fill("Hips");
    await sheet.locator("#measurement-value").fill("95");
    await sheet.locator("#measurement-submit-btn").click();
    await expect(toast(page)).toContainText("Something broke on our side");
    await expect(sheet).toBeVisible();
    await expect(sheet.locator("#measurement-name")).toHaveValue("Hips");
    await expect(sheet.locator("#measurement-submit-btn")).toBeEnabled();
  });

  test("two taps in one frame save one measurement", async ({ page, api }) => {
    await openWeightSheet(page);
    await page.locator("#new-measurement-btn").click();
    const sheet = measurementSheet(page);
    await sheet.locator("#measurement-name").fill("Hips");
    await sheet.locator("#measurement-value").fill("95");
    await sheet.locator("#measurement-submit-btn").evaluate((b: HTMLButtonElement) => {
      b.click();
      b.click();
    });
    await expect(toast(page)).toContainText("Measurement logged!");
    expect(api.writes.filter((w) => w.key === "POST /measurements")).toHaveLength(1);
  });

  test("an incomplete form is not sent", async ({ page, api }) => {
    await openWeightSheet(page);
    await page.locator("#new-measurement-btn").click();
    const sheet = measurementSheet(page);
    await sheet.locator("#measurement-form").evaluate((f: HTMLFormElement) => {
      f.noValidate = true;
    });
    await sheet.locator("#measurement-name").fill("   ");
    await sheet.locator("#measurement-value").fill("95");
    await sheet.locator("#measurement-form").evaluate((f: HTMLFormElement) => f.requestSubmit());
    await sheet.locator("#measurement-name").fill("Hips");
    await sheet.locator("#measurement-value").fill("0");
    await sheet.locator("#measurement-form").evaluate((f: HTMLFormElement) => f.requestSubmit());
    await page.waitForTimeout(200);
    expect(api.writes.filter((w) => w.key === "POST /measurements")).toHaveLength(0);
    await expect(sheet).toBeVisible();
  });

  test("the system Back button closes the measurement sheet first, then the Weight sheet", async ({ page, api }) => {
    api.measurements = rows();
    await openWeightSheet(page);
    await page.locator("#new-measurement-btn").click();
    await expect(measurementSheet(page)).toBeVisible();
    await page.goBack();
    await expect(measurementSheet(page)).toBeHidden();
    await expect(detail(page)).toBeVisible();
    await page.goBack();
    await expect(detail(page)).toBeHidden();
  });
});

test.describe("Progress → Weight: a language switch", () => {
  test("switching language with the sheet open re-renders both halves in place", async ({ page, api }) => {
    api.weights = [weight("b", 80, 2), weight("a", 80, 1)];
    api.measurements = [measurement("m1", "Waist", 80, 1)];
    await openWeightSheet(page);
    await expect(page.locator("#weight-current-delta")).toHaveText("no change");
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /Română/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await expect(page.locator("#weight-current-delta")).toHaveText("fără schimbare");
    await expect(page.locator("#weight-form button[type=submit]")).toHaveText("Înregistrează greutatea");
    await expect(weightList(page).locator(".log-item").first().locator(".log-item-meta")).toHaveText("2 nov.");
    await expect(page.locator("#measurement-filter option").first()).toHaveText("Toate măsurătorile");
  });
});

test.describe("Progress → Weight in Romanian", () => {
  test.use({ lang: "ro" });
  test("the stat, the form, the measurements and the sheet follow the language", async ({ page, api }) => {
    api.weights = [weight("c", 79, 3), weight("b", 79.5, 2), weight("a", 80, 1)];
    api.measurements = [measurement("m1", "Talie", 80, 1)];
    await openProgress(page);
    await page.locator("#bento-tile-weight").click();
    await expect(page.locator("#progress-detail-title")).toHaveText("Greutate corporală");
    await expect(page.locator("#weight-current-delta")).toHaveText("-0.5 kg față de ultima");
    await expect(page.locator("#weight-trend-rate")).toHaveText("-3.5 kg/săpt medie");
    await expect(page.locator("#weight-verdict")).toHaveText(/^În scădere, cam [\d,.]+ kg\/săptămână$/);
    await expect(page.locator("#weight-form button[type=submit]")).toHaveText("Înregistrează greutatea");
    await expect(page.locator("#weight-input")).toHaveAttribute("placeholder", "ex. 78.5");
    await expect(weightList(page).locator(".log-item").first().locator(".log-item-meta")).toHaveText("3 nov.");
    await expect(page.locator("#measurement-filter option").first()).toHaveText("Toate măsurătorile");
    await expect(page.locator("#new-measurement-btn")).toHaveText("+ Adaugă");
    await page.locator("#new-measurement-btn").click();
    await expect(measurementSheet(page).getByRole("dialog")).toHaveAccessibleName("Adaugă măsurătoare");
    await expect(measurementSheet(page).locator("#measurement-submit-btn")).toHaveText("Salvează măsurătoarea");
    await expect(measurementSheet(page).getByRole("button", { name: "Anulează" })).toBeVisible();
  });
});

test.describe("Progress at sign-out", () => {
  test("the next account does not inherit this one's weigh-ins, measurements or the open sheet", async ({ page, api }) => {
    api.weights = [weight("b", 80.4, 2), weight("a", 80, 1)];
    api.measurements = [measurement("m1", "Waist", 80, 1)];
    await openWeightSheet(page);
    await page.locator("#new-measurement-btn").click();
    await expect(measurementSheet(page)).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(measurementSheet(page)).toBeHidden();
    await expect(detail(page)).toBeHidden();
    // Gone from the page, not just hidden behind the login screen.
    await expect(weightList(page).locator(".log-item")).toHaveCount(0);
    await expect(measurementList(page).locator(".log-item")).toHaveCount(0);
    await expect(page.locator("#weight-current-stat")).toHaveAttribute("hidden", "");
    // The tab is covered again until the next account's first paint.
    await expect(page.locator("#progress-skeleton")).not.toHaveAttribute("hidden");
    await expect(page.locator("#progress-skeleton")).not.toHaveClass(/skeleton-hiding/);
  });
});
