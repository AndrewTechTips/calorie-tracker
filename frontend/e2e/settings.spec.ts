// Settings, ported to React one part at a time (UPGRADE_PLAN.md Phase 3.1),
// end to end on the production build against the mocked API. Each test
// pins a row of that part's parity checklist.
import type { Page } from "@playwright/test";
import { expect, fakePush, type MockApi, openApp, test } from "./fixtures";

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

// ---------------------------------------------------------------- notifications

async function openNotifications(page: Page) {
  await openApp(page);
  await page.locator("#settings-btn").click();
  await page.locator("#accordion-app-btn").click();
  await expect(page.locator("#push-master-toggle")).toBeVisible();
}

const prefsWrites = (api: MockApi) => api.writes.filter((w) => w.key === "PUT /notifications/preferences");

const PUSH_ON = {
  push_enabled: true,
  daily_reminder_enabled: true,
  reminder_mode: "fixed",
  daily_reminder_time: "19:00",
  reminder_interval_hours: 4,
  smart_nudges_enabled: true,
  weekly_recap_enabled: true,
  quiet_hours_start: "22:00",
  quiet_hours_end: "08:00",
  language: "en",
  device_count: 1,
} as const;

test.describe("notifications", () => {
  test("turning push on asks, subscribes this device and saves at once", async ({ page, api, consoleErrors }) => {
    await fakePush(page, "granted");
    await openNotifications(page);
    await expect(page.locator("#notification-options")).toBeHidden();
    await page.locator("#push-master-toggle").check();
    await expect(page.locator("#notification-options")).toBeVisible();
    await expect(page.locator("#reminders-save-indicator")).toHaveText("Saved");
    expect(api.writes.filter((w) => w.key === "POST /notifications/subscribe")).toHaveLength(1);
    const saved = prefsWrites(api);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.body).toMatchObject({ push_enabled: true, daily_reminder_enabled: true, daily_reminder_time: "19:00", language: "en" });
    // The flash fades on its own.
    await expect(page.locator("#reminders-save-indicator")).toHaveText("", { timeout: 4000 });
    expect(consoleErrors).toEqual([]);
  });

  test("a refused prompt says why and leaves push off", async ({ page, api }) => {
    await fakePush(page, "denied");
    await openNotifications(page);
    await page.locator("#push-master-toggle").click();
    await expect(page.locator("#toast")).toContainText("Notifications are blocked");
    await expect(page.locator("#push-master-toggle")).not.toBeChecked();
    await expect(page.locator("#notification-options")).toBeHidden();
    expect(prefsWrites(api)).toEqual([]);
  });

  test("changes made together are saved together, with the reminder rows following the mode", async ({ page, api }) => {
    api.notificationPrefs = { ...PUSH_ON };
    await fakePush(page, "granted", { initial: "granted", subscribed: true });
    await openNotifications(page);
    await expect(page.locator("#push-master-toggle")).toBeChecked();
    await expect(page.locator("#reminder-time")).toBeVisible();
    await expect(page.locator("#reminder-interval-select")).toBeHidden();

    await page.locator("#reminder-mode-select").selectOption("interval");
    await expect(page.locator("#reminder-time")).toBeHidden();
    await page.locator("#reminder-interval-select").selectOption("2");
    await page.locator("#smart-nudge-toggle").uncheck();
    await page.locator("#quiet-hours-start").fill("23:30");
    await expect(page.locator("#reminders-save-indicator")).toHaveText("Saved");
    const saved = prefsWrites(api);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.body).toMatchObject({
      reminder_mode: "interval",
      reminder_interval_hours: 2,
      smart_nudges_enabled: false,
      quiet_hours_start: "23:30",
    });

    // Turning the daily reminder off hides its detail group entirely.
    await page.locator("#reminder-toggle").uncheck();
    await expect(page.locator(".reminder-detail-group")).toBeHidden();
  });

  test("a failed save puts everything back and says so", async ({ page, api }) => {
    api.notificationPrefs = { ...PUSH_ON };
    api.failing.add("PUT /notifications/preferences");
    await fakePush(page, "granted", { initial: "granted", subscribed: true });
    await openNotifications(page);
    await page.locator("#weekly-recap-toggle").uncheck();
    await expect(page.locator("#toast")).toContainText("Couldn't save that");
    await expect(page.locator("#weekly-recap-toggle")).toBeChecked();
  });

  test("turning push off removes this device and hides the options", async ({ page, api }) => {
    api.notificationPrefs = { ...PUSH_ON };
    await fakePush(page, "granted", { initial: "granted", subscribed: true });
    await openNotifications(page);
    await page.locator("#push-master-toggle").uncheck();
    await expect(page.locator("#notification-options")).toBeHidden();
    await expect.poll(() => prefsWrites(api).length).toBe(1);
    expect(prefsWrites(api)[0]?.body).toMatchObject({ push_enabled: false });
    expect(api.writes.filter((w) => w.key === "DELETE /notifications/subscribe")).toEqual([
      { key: "DELETE /notifications/subscribe", body: { endpoint: "https://push.example.test/sub-1" } },
    ]);
  });

  test("push on for the account but not reaching this device offers the fix", async ({ page, api }) => {
    api.notificationPrefs = { ...PUSH_ON, device_count: 0 };
    await fakePush(page, "granted");
    await openNotifications(page);
    const notice = page.locator("#push-device-notice");
    await expect(notice).toContainText("can't reach any of your devices");
    await notice.getByRole("button", { name: "Turn on here" }).click();
    await expect(page.locator("#toast")).toContainText("Notifications are on for this device again.");
    await expect(notice).toHaveCount(0);
  });

  test("a browser that blocks them says where to allow them, with no button", async ({ page, api }) => {
    api.notificationPrefs = { ...PUSH_ON };
    await fakePush(page, "denied", { initial: "denied" });
    await openNotifications(page);
    const notice = page.locator("#push-device-notice");
    await expect(notice).toContainText("blocking notifications");
    await expect(notice.getByRole("button")).toHaveCount(0);
  });

  test("sends a test notification", async ({ page, api }) => {
    api.notificationPrefs = { ...PUSH_ON };
    await fakePush(page, "granted", { initial: "granted", subscribed: true });
    await openNotifications(page);
    await page.locator("#test-notification-btn").click();
    await expect(page.locator("#toast")).toContainText("Test notification sent");
    expect(api.calls).toContain("POST /notifications/test");
  });
});

test.describe("notifications in Romanian", () => {
  test.use({ lang: "ro" });

  test("speak Romanian and save the language with each change", async ({ page, api }) => {
    api.notificationPrefs = { ...PUSH_ON, language: "en" };
    await fakePush(page, "granted", { initial: "granted", subscribed: true });
    await openNotifications(page);
    await expect(page.getByText("Notificări push")).toBeVisible();
    await expect(page.locator("#reminder-interval-select option").first()).toHaveText("În fiecare oră");
    await page.locator("#smart-nudge-toggle").uncheck();
    await expect.poll(() => prefsWrites(api).length).toBe(1);
    expect(prefsWrites(api)[0]?.body).toMatchObject({ language: "ro" });
  });
});
