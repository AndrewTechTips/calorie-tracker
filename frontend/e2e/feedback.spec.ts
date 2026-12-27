// "Tell us what's wrong", from Settings (src/settings/FeedbackSheet.tsx).
import type { Page } from "@playwright/test";
import { expect, openApp, test } from "./fixtures";

async function openFeedback(page: Page) {
  await openApp(page);
  await page.locator("#settings-btn").click();
  await page.locator("#open-feedback-btn").click();
  await expect(page.locator("#feedback-sheet")).toBeVisible();
}

test("a message is sent with where it came from, and the sheet starts empty again", async ({ page, api, consoleErrors }) => {
  await openFeedback(page);
  const sheet = page.getByRole("dialog", { name: "What's on your mind?" });
  const send = sheet.getByRole("button", { name: "Send" });
  await expect(send).toBeDisabled();
  await sheet.getByRole("textbox").fill("   ");
  await expect(send).toBeDisabled();

  await sheet.getByRole("button", { name: "Idea" }).click();
  await sheet.getByRole("textbox", { name: "What would you like the app to do?" }).fill("  A darker theme\nplease ");
  await send.click();
  await expect(page.locator("#toast")).toContainText("Got it");
  await expect(sheet).toBeHidden();
  await expect(page.locator("#settings-sheet")).toBeVisible();
  const [sent] = api.writes.filter((w) => w.key === "POST /feedback");
  expect(sent?.body).toMatchObject({ kind: "idea", message: "A darker theme\nplease", screen: "dashboard", language: "en" });
  expect(sent?.body).toMatchObject({ browser: expect.stringContaining("Mozilla"), build: expect.stringMatching(/\.js$/) });

  await page.locator("#open-feedback-btn").click();
  await expect(sheet.getByRole("textbox")).toHaveValue("");
  expect(consoleErrors).toEqual([]);
});

test("what was written stays when it cannot be sent, with an address to write to", async ({ page, api }) => {
  api.failWith.set("POST /feedback", { status: 500, detail: "No luck", code: "server_error" });
  await openFeedback(page);
  const sheet = page.getByRole("dialog", { name: "What's on your mind?" });
  await sheet.getByRole("textbox").fill("The water button is stuck");
  await sheet.getByRole("button", { name: "Send" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Your message is still here");
  await expect(sheet.getByRole("alert").getByRole("link")).toHaveAttribute("href", /^mailto:/);

  // Closed and opened again: still there.
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  await page.locator("#open-feedback-btn").click();
  await expect(sheet.getByRole("textbox")).toHaveValue("The water button is stuck");
  await expect(sheet.getByRole("alert")).toHaveCount(0);

  api.failWith.clear();
  await sheet.getByRole("button", { name: "Send" }).click();
  await expect(sheet).toBeHidden();
  expect(api.writes.filter((w) => w.key === "POST /feedback")).toHaveLength(1);
});

test("nothing is left of it for the next person on this phone", async ({ page, api: _api }) => {
  await openFeedback(page);
  await page.locator("#feedback-sheet textarea").fill("Mine");
  await page.locator("#feedback-sheet .sheet-close").click();
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect(page.locator("#feedback-sheet textarea")).toHaveValue("");
});
