// The dashboard's water card and its sheet.
import type { Page } from "@playwright/test";
import { expect, openApp, type MockApi, test } from "./fixtures";

const capsule = (page: Page) => page.locator("#water-capsule");
const visual = (page: Page) => page.locator("#water-visual");
const current = (page: Page) => page.locator("#water-current");
const toast = (page: Page) => page.locator("#toast");
const sheet = (page: Page) => page.locator("#water-sheet");
const rows = (page: Page) => page.locator("#water-entries-list .log-item");
const posts = (api: MockApi) => api.calls.filter((c) => c === "POST /water").length;
const add = (page: Page) => page.locator("#water-add-btn").click();

async function openWater(page: Page) {
  await page.locator("#water-manage-btn").click();
  await expect(sheet(page)).toBeVisible();
}

/** The glasses already drunk today, [id, ml], newest first. */
function drunk(api: MockApi, ...glasses: [string, number][]) {
  const now = new Date().toISOString();
  api.waterEntries = glasses.map(([id, amount_ml]) => ({ id, amount_ml, log_date: now.slice(0, 10), logged_at: now })) as MockApi["waterEntries"];
}

/** Records every one-shot class the card is given, and for how long it stays. */
async function watchClasses(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __seen: string[] };
    w.__seen = [];
    new MutationObserver((records) => {
      for (const r of records) w.__seen.push(...(r.target as HTMLElement).classList);
    }).observe(document.querySelector(".water-card") as Node, { attributes: true, attributeFilter: ["class"], subtree: true });
  });
}
const seen = (page: Page) => page.evaluate(() => [...new Set((window as unknown as { __seen: string[] }).__seen)]);

test.describe("the water card", () => {
  test("shows today's total against the target, and fills the glass to match", async ({ page, api }) => {
    drunk(api, ["a", 1000], ["b", 250]);
    await openApp(page);
    await expect(current(page)).toHaveText("1,250");
    await expect(page.locator("#water-target")).toHaveText("2,500");
    await expect(page.locator(".water-card .eyebrow")).toHaveText("Water");
    await expect(page.locator("#water-manage-btn")).toHaveText("Other");
    await expect(capsule(page)).toHaveClass("water-capsule has-water");
    await expect(visual(page)).toHaveClass("water-visual");
    expect(await page.locator("#water-liquid").evaluate((e) => (e as HTMLElement).style.height)).toBe("50%");
    // Where the drop lands and how high the waves reach.
    expect(await capsule(page).evaluate((e) => ["--surface-y", "--drop-fall-distance", "--wave-reach"].map((p) => (e as HTMLElement).style.getPropertyValue(p)))).toEqual(["56px", "52px", "12px"]);
  });

  test("empty, the glass has nothing in it; over the target it glows", async ({ page, api }) => {
    await openApp(page);
    await expect(current(page)).toHaveText("0");
    await expect(capsule(page)).not.toHaveClass(/has-water/);
    expect(await page.locator("#water-liquid").evaluate((e) => (e as HTMLElement).style.height)).toBe("0%");
    drunk(api, ["a", 2500]);
    await page.reload();
    await expect(current(page)).toHaveText("2,500");
    await expect(visual(page)).not.toHaveClass(/at-target/);
    expect(await capsule(page).evaluate((e) => (e as HTMLElement).style.getPropertyValue("--drop-fall-distance"))).toBe("4px");
    await add(page);
    await expect(visual(page)).toHaveClass(/at-target/);
  });

  test("+250 counts at once, splashes, says so, and settles", async ({ page, api }) => {
    drunk(api, ["a", 250]);
    let release = () => {};
    api.holding.set(
      "POST /water",
      new Promise((resolve) => {
        release = () => resolve();
      }),
    );
    await openApp(page);
    await expect(current(page)).toHaveText("250");
    await watchClasses(page);
    await add(page);
    await expect(current(page)).toHaveText("500");
    await expect(toast(page)).toContainText("+250 ml logged");
    release();
    await expect.poll(() => posts(api)).toBe(1);
    expect(await seen(page)).toEqual(expect.arrayContaining(["bump", "pulse", "burst", "drop", "disturbed"]));
    expect(await seen(page)).not.toContain("pour");
    // Nothing of it is left on the card, which would keep it animating.
    await expect(page.locator(".water-card").locator(".bump, .pulse, .burst, .drop, .disturbed")).toHaveCount(0);
    await expect(capsule(page)).toHaveClass("water-capsule has-water");
  });

  test("past the target the glass pours over; at 10 litres a day nothing more is logged", async ({ page, api }) => {
    drunk(api, ["a", 9500]);
    await openApp(page);
    await expect(current(page)).toHaveText("9,500");
    await watchClasses(page);
    await add(page);
    await expect(current(page)).toHaveText("9,750");
    expect(await seen(page)).toEqual(expect.arrayContaining(["pour", "disturbed-strong"]));
    await add(page);
    await expect(current(page)).toHaveText("10,000");
    await expect.poll(() => posts(api)).toBe(2);
    await add(page);
    await expect(toast(page)).toContainText("Daily water limit reached (10 L)");
    expect(await seen(page)).toContain("overflow");
    await expect(current(page)).toHaveText("10,000");
    expect(posts(api)).toBe(2);
  });

  test("a refusal takes the glass back: an ended day, the daily limit, or anything else", async ({ page, api }) => {
    await openApp(page);
    api.failWith.set("POST /water", { status: 409, detail: "raw" });
    await add(page);
    await expect(toast(page)).toContainText("Daily water limit reached");
    await expect(current(page)).toHaveText("0");
    api.failWith.set("POST /water", { status: 500, detail: "The tap is broken" });
    await add(page);
    await expect(toast(page)).toContainText("The tap is broken");
    await expect(current(page)).toHaveText("0");
  });

  test("an ended day refuses with its own words", async ({ page, api }) => {
    api.day = { ...api.day, ended: true };
    api.failWith.set("POST /water", { status: 409, detail: "raw" });
    await openApp(page);
    await add(page);
    await expect(toast(page)).toContainText("already closed");
    await expect(current(page)).toHaveText("0");
  });

  test("in Romanian", async ({ page, api }) => {
    drunk(api, ["a", 1250]);
    await openApp(page);
    await page.evaluate(() => localStorage.setItem("ironlog_lang", "ro"));
    await page.addInitScript(() => {
      try {
        localStorage.setItem("ironlog_lang", "ro");
      } catch {
        // about:blank
      }
    });
    await page.reload();
    await expect(page.locator(".water-card .eyebrow")).toHaveText("Apă");
    await expect(page.locator("#water-manage-btn")).toHaveText("Altele");
    await expect(current(page)).toHaveText("1.250");
    await openWater(page);
    await expect(sheet(page).getByRole("heading", { level: 2 }).first()).toHaveText("Apă");
    await expect(rows(page).first()).toContainText("ml");
  });

  for (const lang of ["ro", "en"]) {
    test(`its two buttons share a line on a narrow phone (${lang})`, async ({ page, api }) => {
      drunk(api, ["a", 1250]);
      await page.addInitScript((l) => localStorage.setItem("ironlog_lang", l), lang);
      await openApp(page);
      const tops = () => page.locator(".water-actions-row .btn").evaluateAll((all) => all.map((b) => Math.round(b.getBoundingClientRect().top)));
      for (const width of [412, 393, 375, 360, 344, 320]) {
        await page.setViewportSize({ width, height: 780 });
        expect(new Set(await tops()).size, `${width}px`).toBe(1);
      }
      // 360px with text at 130%: one under the other, as wide as each other.
      await page.setViewportSize({ width: 277, height: 780 });
      const boxes = await page.locator(".water-actions-row .btn").evaluateAll((all) => all.map((b) => Math.round(b.getBoundingClientRect().width)));
      expect(boxes[0]).toBe(boxes[1]);
      expect(await page.locator(".water-figure").evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    });
  }
});

test.describe("the water sheet", () => {
  test("lists today's glasses with their times; empty, it says so", async ({ page, api }) => {
    await openApp(page);
    await openWater(page);
    await expect(sheet(page).getByRole("heading", { name: "Water", exact: true })).toBeVisible();
    await expect(sheet(page)).toContainText("No water logged yet today.");
    await expect(rows(page)).toHaveCount(0);
    await sheet(page).getByRole("button", { name: "Close" }).click();
    await expect(sheet(page)).toBeHidden();
    drunk(api, ["b", 1500], ["a", 250]);
    // Opening it asks the server again.
    await openWater(page);
    await expect(rows(page).locator(".log-item-name")).toHaveText(["1,500 ml", "250 ml"]);
    await expect(rows(page).first().locator(".log-item-meta")).toHaveText(/^\d{1,2}:\d{2}/);
    await expect(sheet(page).getByText("No water logged yet today.")).toBeHidden();
    await expect(current(page)).toHaveText("1,750");
  });

  test("the four quick amounts and a custom one, which must be a real amount", async ({ page, api }) => {
    await openApp(page);
    await openWater(page);
    const quick = page.locator("#water-quick-amounts .quick-amount-btn");
    await expect(quick).toHaveText(["100 ml", "250 ml", "500 ml", "750 ml"]);
    for (let i = 0; i < 4; i++) await quick.nth(i).click();
    await expect(rows(page)).toHaveCount(4);
    await expect(current(page)).toHaveText("1,600");
    const field = page.locator("#water-custom-amount");
    const submit = sheet(page).getByRole("button", { name: "Add", exact: true });
    await expect(field).toHaveAttribute("placeholder", "Custom amount (ml)");
    await expect(field).toHaveAccessibleName("Custom water amount in milliliters");
    await expect(field).toHaveAttribute("inputmode", "numeric");
    await field.fill("330");
    await submit.click();
    await expect(rows(page).first()).toContainText("330 ml");
    await expect(field).toHaveValue("");
    await submit.click();
    await expect(toast(page)).toContainText("Enter an amount greater than 0");
    await expect(rows(page)).toHaveCount(5);
    // Too much for one glass is held to the most one can be.
    await field.fill("9000");
    await submit.click();
    await expect(rows(page).first()).toContainText("5,000 ml");
    await expect.poll(() => posts(api)).toBe(6);
  });

  test("a glass is deleted at once, and for good once its Undo is gone", async ({ page, api }) => {
    drunk(api, ["b", 500], ["a", 250]);
    await openApp(page);
    await openWater(page);
    await rows(page).first().getByRole("button", { name: "Delete" }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(current(page)).toHaveText("250");
    await expect(toast(page)).toContainText("Removed");
    await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /water/:id").map((w) => w.body), { timeout: 9000 }).toEqual([{ entry: "b" }]);
  });

  test("a glass added while the sheet asks for today's list is not lost", async ({ page, api }) => {
    await openApp(page);
    let release = () => {};
    api.holding.set(
      "GET /water/today",
      new Promise((resolve) => {
        release = () => resolve();
      }),
    );
    // Two requests: the one the sheet sends, answered with what the server
    // knew when it was asked.
    api.staleWater = true;
    await openWater(page);
    await page.locator('.quick-amount-btn[data-amount="500"]').click();
    await expect.poll(() => posts(api)).toBe(1);
    await expect(rows(page)).toHaveCount(1);
    release();
    await page.waitForTimeout(500);
    await expect(rows(page)).toHaveCount(1);
    await expect(current(page)).toHaveText("500");
  });

  test("offline, a glass waits its turn and is sent when the connection is back", async ({ page, api }) => {
    await openApp(page);
    await expect(current(page)).toHaveText("0");
    api.down = true;
    await add(page);
    await expect(toast(page)).toContainText(/offline|sync|saved/i);
    await expect(current(page)).toHaveText("250");
    await openWater(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toHaveClass(/log-item-pending/);
    await expect(rows(page).getByRole("img", { name: /sync/i })).toHaveCount(1);
    api.down = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(rows(page).first()).not.toHaveClass(/log-item-pending/);
    await expect.poll(() => api.waterEntries.length).toBe(1);
    await expect(current(page)).toHaveText("250");
  });

  test("one the server will not take after all is taken out of the total too", async ({ page, api }) => {
    await openApp(page);
    api.down = true;
    await add(page);
    await expect(current(page)).toHaveText("250");
    await expect(toast(page)).toContainText(/offline|sync|saved/i);
    api.down = false;
    api.failWith.set("POST /water", { status: 409, detail: "ended" });
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(toast(page)).toHaveClass(/error/);
    await expect(current(page)).toHaveText("0");
  });
});

test("a glass waiting to be sent and then deleted is never sent", async ({ page, api }) => {
  await openApp(page);
  await expect(current(page)).toHaveText("0");
  api.down = true;
  await add(page);
  await openWater(page);
  await expect(rows(page).first()).toHaveClass(/log-item-pending/);
  await rows(page).first().getByRole("button", { name: "Delete" }).click();
  await expect(current(page)).toHaveText("0");
  await page.waitForTimeout(6500);
  await expect(current(page)).toHaveText("0");
  api.down = false;
  const before = posts(api);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForTimeout(1500);
  expect(posts(api)).toBe(before);
  await expect(rows(page)).toHaveCount(0);
});

test("a glass deleted before the server had answered is deleted there too", async ({ page, api }) => {
  let release = () => {};
  api.holding.set(
    "POST /water",
    new Promise((resolve) => {
      release = () => resolve();
    }),
  );
  await openApp(page);
  await openWater(page);
  await page.locator('.quick-amount-btn[data-amount="500"]').click();
  await rows(page).first().getByRole("button", { name: "Delete" }).click();
  await expect(rows(page)).toHaveCount(0);
  release();
  await expect.poll(() => api.writes.filter((w) => w.key === "DELETE /water/:id").length, { timeout: 9000 }).toBe(1);
  await expect(rows(page)).toHaveCount(0);
  await expect(current(page)).toHaveText("0");
});

test("signed out, nothing of it stays", async ({ page, api }) => {
  drunk(api, ["a", 1250]);
  await openApp(page);
  await expect(current(page)).toHaveText("1,250");
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test("a glass added from the reminder shows without a reload", async ({ page, api }) => {
  await openApp(page);
  await expect(page.locator("#water-current")).toHaveText("0");
  api.waterEntries = [{ id: "from-the-reminder", amount_ml: 250, log_date: "2026-01-01", logged_at: new Date().toISOString() }];
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "ironlog:water-added" } })));
  await expect(page.locator("#water-current")).toHaveText("250");
});
