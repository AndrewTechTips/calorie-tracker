// What covers the page is a dialog a screen reader is taken into, that keeps
// the keyboard, and that gives it back (src/components/dialogFocus.ts). And
// what is on a screen still fits when the phone's text is enlarged, which the
// browser does by making the page narrower.
import type { Locator, Page } from "@playwright/test";
import { expect, openApp, planned, routine, test, workoutSession } from "./fixtures";

const focusIn = (dialog: Locator) => dialog.evaluate((node) => node.contains(document.activeElement));

/** Backwards from the start goes round to the end, on from there to the start. */
async function keepsTab(page: Page, dialog: Locator) {
  const seen = new Set<string>();
  for (const key of ["Shift+Tab", "Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    expect(await focusIn(dialog), key).toBe(true);
    seen.add(await page.evaluate(() => document.activeElement?.outerHTML ?? ""));
  }
  expect([...seen].map((x) => x.slice(0, 160))).toHaveLength(2);
}

test("the scan and manual sheets take the focus, keep it, and give it back to the + button", async ({ page, api: _api, consoleErrors }) => {
  await openApp(page);
  for (const [name, title] of [
    [/^Snap a Meal/, "Scan food"],
    [/^Log Manually/, "Manual entry"],
  ] as const) {
    await page.locator("#fab-add").click();
    await page.locator("#add-sheet").getByRole("button", { name }).click();
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog).toBeVisible();
    await expect(page.locator("#add-sheet")).toBeHidden();
    expect(await focusIn(dialog)).toBe(true);
    await keepsTab(page, dialog);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.locator("#fab-add")).toBeFocused();
  }
  expect(consoleErrors).toEqual([]);
});

test("Ollie's sheet does too, and his help panel over it", async ({ page, api: _api }) => {
  // He is not needed in 3D, and drawing him slows every key on a test machine.
  await page.route("**/model-viewer.min.js", (route) => route.abort());
  await openApp(page);
  await page.locator("#status-banner").click();
  const sheet = page.getByRole("dialog", { name: "Ollie", exact: true });
  await expect(sheet).toBeVisible();
  expect(await focusIn(sheet)).toBe(true);
  await expect(page.locator("#ai-coach-chat-input")).toBeVisible();
  await keepsTab(page, sheet);

  await page.locator("#ollie-help-btn").click();
  const help = page.locator(".ollie-help-modal");
  await expect(page.locator("#ollie-help-close")).toBeFocused();
  await keepsTab(page, help);
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(page.locator("#status-banner")).toBeFocused();
});

test("the workout calendar and the session over it: Escape closes the one in front", async ({ page, api }) => {
  api.sessions = [workoutSession("s1", 0, [["Bench Press", "Chest"]])];
  await openApp(page);
  await page.locator('.nav-btn[data-view="train"]').click();
  await page.locator("#train-history-btn").click();
  const calendar = page.locator("#workout-diary-view");
  await expect(calendar).toHaveRole("dialog");
  expect(await focusIn(calendar)).toBe(true);

  // A row is opened from the keyboard by its name.
  await calendar.locator("#wd-session-list .row-open").first().press("Enter");
  const session = page.locator("#workout-session-view");
  await expect(session).toBeVisible();
  expect(await focusIn(session)).toBe(true);
  await keepsTab(page, session);

  await page.keyboard.press("Escape");
  await expect(session).toBeHidden();
  if (await calendar.isVisible()) {
    expect(await focusIn(calendar)).toBe(true);
    await page.keyboard.press("Escape");
  }
  await expect(calendar).toBeHidden();
});

test.describe("text enlarged to 130% on a small phone, in Romanian", () => {
  test.use({ viewport: { width: 277, height: 570 }, lang: "ro" });

  test("names and buttons do not cover each other, and nothing is off the side", async ({ page, api }) => {
    const r = routine("r1", "Ziua de împins: piept și umeri", [["Bench Press", "Chest", 4, 10]]);
    api.routines = [r];
    api.plan = [planned((new Date().getDay() + 6) % 7, r)];
    await openApp(page);
    const fits = async (where: string, heading: Locator) => {
      await expect(heading).toBeVisible();
      const wrong = await heading.evaluate((node) => {
        const boxes = [...node.children].map((child) => child.getBoundingClientRect());
        const [a, b] = boxes;
        const covered = !!a && !!b && a.right > b.left + 0.5 && b.right > a.left + 0.5 && a.bottom > b.top + 0.5 && b.bottom > a.top + 0.5;
        const words = [...node.querySelectorAll("h2, button")].filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > innerWidth);
        return [covered && "covered", ...words.map((el) => el.textContent)].filter(Boolean);
      });
      expect(wrong, where).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), where).toBe(true);
    };
    await page.locator('.nav-btn[data-view="train"]').click();
    await fits("train", page.locator("#train-root > .section-heading"));
    await page.locator("#fab-add").click();
    await page.locator("#add-sheet").getByRole("button", { name: /^Cămara ta/ }).click();
    await fits("pantry", page.locator("#pantry-head-root .section-heading"));
  });
});
