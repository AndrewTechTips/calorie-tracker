// Settings, ported to React one part at a time (UPGRADE_PLAN.md Phase 3.1),
// end to end on the production build against the mocked API. Each test
// pins a row of that part's parity checklist.
import type { Page } from "@playwright/test";
import { expect, openApp, test } from "./fixtures";

async function openSettingsSection(page: Page, section: "legal" | "danger") {
  await openApp(page);
  await page.locator("#settings-btn").click();
  await expect(page.locator("#settings-sheet")).toBeVisible();
  await page.locator(`#accordion-${section}-btn`).click();
}

const sheet = (page: Page, name: string) => page.getByRole("dialog", { name });

test.describe("legal documents", () => {
  test("open over Settings, start at the top each time, close back to Settings", async ({ page, api: _api, consoleErrors }) => {
    await openSettingsSection(page, "legal");
    await page.locator("#open-terms-btn").click();
    const terms = sheet(page, "Terms of Service");
    await expect(terms).toBeVisible();
    await expect(terms.locator(".legal-doc-updated")).toHaveText(/^Last updated \w+ \d{1,2}, \d{4}$/);
    await expect(terms.locator(".legal-doc-body h3").first()).toBeVisible();
    // Links in the text are real links.
    await expect(terms.locator('.legal-doc-body a[href^="mailto:"]').first()).toBeAttached();

    await terms.locator(".legal-doc-body").evaluate((node) => {
      node.closest(".sheet")?.scrollTo(0, 2000);
    });
    await terms.getByRole("button", { name: "Close" }).click();
    await expect(terms).toBeHidden();
    await expect(page.locator("#settings-sheet")).toBeVisible();

    await page.locator("#open-privacy-btn").click();
    const privacy = sheet(page, "Privacy Policy");
    await expect(privacy).toBeVisible();
    expect(await privacy.evaluate((node) => node.scrollTop)).toBe(0);

    // System Back closes the top sheet only.
    await page.goBack();
    await expect(privacy).toBeHidden();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test("the sign-up consent links open the text without ticking the box", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator("#settings-btn").click();
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await page.locator('.auth-tab[data-tab="signup"]').click();
    // The rest of the form, consent included, unfolds once an email is typed.
    await page.locator("#signup-email").fill("new@example.com");
    const link = page.locator("#signup-consent-terms-link");
    await expect(link).toBeVisible();
    const checkbox = page.locator("#signup-consent-checkbox");
    await expect(checkbox).not.toBeChecked();
    await link.click();
    await expect(sheet(page, "Terms of Service")).toBeVisible();
    await expect(checkbox).not.toBeChecked();
  });
});

test.describe("legal documents in Romanian", () => {
  test.use({ lang: "ro" });

  test("are in Romanian, dated the Romanian way", async ({ page, api: _api }) => {
    await openSettingsSection(page, "legal");
    await page.locator("#open-disclaimers-btn").click();
    const doc = page.getByRole("dialog").last();
    await expect(doc.locator(".legal-doc-updated")).toHaveText(/^Ultima actualizare/);
    await expect(doc.getByRole("button", { name: "Închide" })).toBeVisible();
  });
});

test.describe("reset progress", () => {
  test("cancel sends nothing; confirm resets and reloads", async ({ page, api }) => {
    await openSettingsSection(page, "danger");
    await page.locator("#reset-progress-btn").click();
    const confirm = sheet(page, "Reset your progress?");
    await expect(confirm).toBeVisible();
    await expect(confirm.locator(".status-banner.tone-warning")).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toBeHidden();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    expect(api.calls).not.toContain("POST /account/reset");

    await page.locator("#reset-progress-btn").click();
    const reloaded = page.waitForEvent("framenavigated");
    await confirm.getByRole("button", { name: "Yes, reset my progress" }).click();
    await expect(page.locator("#toast")).toContainText("Your progress has been reset.");
    await reloaded;
    expect(api.writes.filter((w) => w.key === "POST /account/reset")).toEqual([{ key: "POST /account/reset", body: { confirm: true } }]);
  });

  test("a failure says so and lets the user try again", async ({ page, api }) => {
    api.failing.add("POST /account/reset");
    await openSettingsSection(page, "danger");
    await page.locator("#reset-progress-btn").click();
    const button = sheet(page, "Reset your progress?").getByRole("button", { name: "Yes, reset my progress" });
    await button.click();
    await expect(page.locator("#toast")).toContainText("Something broke on our side");
    await expect(button).toBeEnabled();
    await expect(sheet(page, "Reset your progress?")).toBeVisible();
  });
});

test.describe("delete account", () => {
  test("stays locked until the word is typed, then deletes, signs out and reloads", async ({ page, api }) => {
    await openSettingsSection(page, "danger");
    await page.locator("#delete-account-btn").click();
    const confirm = sheet(page, "Delete your account?");
    const input = confirm.getByLabel("Type DELETE to confirm");
    const button = confirm.getByRole("button", { name: "Delete my account forever" });
    await expect(button).toBeDisabled();
    await input.fill("delet");
    await expect(button).toBeDisabled();
    await input.press("Enter");
    expect(api.calls).not.toContain("DELETE /account");
    await input.fill("  delete ");
    await expect(button).toBeEnabled();

    // Closing forgets what was typed.
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await page.locator("#delete-account-btn").click();
    await expect(input).toHaveValue("");
    await expect(button).toBeDisabled();

    await input.fill("DELETE");
    const reloaded = page.waitForEvent("framenavigated");
    await button.click();
    await expect(page.locator("#toast")).toContainText("Your account has been deleted.");
    await reloaded;
    expect(api.writes.filter((w) => w.key === "DELETE /account")).toEqual([{ key: "DELETE /account", body: { confirm: true } }]);
  });

  test("a failure keeps the sheet open with the word still accepted", async ({ page, api }) => {
    api.failing.add("DELETE /account");
    await openSettingsSection(page, "danger");
    await page.locator("#delete-account-btn").click();
    const confirm = sheet(page, "Delete your account?");
    await confirm.getByLabel("Type DELETE to confirm").fill("delete");
    const button = confirm.getByRole("button", { name: "Delete my account forever" });
    await button.click();
    await expect(page.locator("#toast")).toContainText("Something broke on our side");
    await expect(button).toBeEnabled();
  });
});

test.describe("delete account in Romanian", () => {
  test.use({ lang: "ro" });

  test("accepts the word typed without diacritics", async ({ page, api: _api }) => {
    await openSettingsSection(page, "danger");
    await page.locator("#delete-account-btn").click();
    const confirm = sheet(page, "Ștergi contul?");
    const input = confirm.getByLabel("Scrie ȘTERGE pentru a confirma");
    await expect(input).toHaveAttribute("placeholder", "ȘTERGE");
    await input.fill("sterge");
    await expect(confirm.getByRole("button", { name: "Șterge contul definitiv" })).toBeEnabled();
  });
});
