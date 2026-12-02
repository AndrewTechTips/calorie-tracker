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

async function openAppSection(page: Page) {
  await openApp(page);
  await page.locator("#settings-btn").click();
  await page.locator("#accordion-app-btn").click();
  await expect(page.locator("#ring-pace-toggle")).toBeVisible();
}

test.describe("app section", () => {
  test("the ring's pace tick turns off and on, at once and for good", async ({ page, api: _api, consoleErrors }) => {
    await openAppSection(page);
    const tick = page.locator("#ring-pace-marker");
    const toggle = page.locator("#ring-pace-toggle");
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await expect(tick).toHaveAttribute("hidden", "");
    expect(await page.evaluate(() => localStorage.getItem("ironlog_ring_pace_enabled"))).toBe("0");
    await page.reload();
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-app-btn").click();
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(tick).not.toHaveAttribute("hidden", "");
    expect(consoleErrors).toEqual([]);
  });

  test("install is offered only once the browser allows it, and replays its prompt", async ({ page, api: _api }) => {
    await openAppSection(page);
    await expect(page.locator("#install-app-section")).toHaveCount(0);
    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & Record<string, unknown>;
      event.prompt = () => {
        (window as unknown as { prompted: number }).prompted = 1;
        return Promise.resolve();
      };
      event.userChoice = Promise.resolve({ outcome: "accepted" });
      window.dispatchEvent(event);
    });
    const button = page.locator("#install-app-btn");
    await expect(button).toHaveText("Install app");
    await button.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { prompted?: number }).prompted)).toBe(1);
    // The prompt is one-shot, so the offer goes with it.
    await expect(page.locator("#install-app-section")).toHaveCount(0);
  });
});

async function openAiLimits(page: Page) {
  await openApp(page);
  await page.locator("#settings-btn").click();
  await expect(page.locator("#settings-sheet")).toBeVisible();
}

/** One GET /ai-usage row, shaped as the backend sends it. */
function usage(feature: string, used: number, limit: number, monthly?: [used: number, limit: number]) {
  return {
    feature,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    ...(monthly ? { monthly_used: monthly[0], monthly_limit: monthly[1], monthly_remaining: Math.max(0, monthly[1] - monthly[0]) } : {}),
  };
}

const USAGE = {
  features: [
    usage("suggest_meals", 0, 8),
    usage("weekly_recap", 1, 2, [8, 8]),
    usage("scan", 8, 8),
    usage("scan_describe", 7, 8),
    usage("coach_chat", 2, 10),
    usage("log_correction", 0, 5),
  ],
};

test.describe("AI limits", () => {
  test("loads on the first expand only, in a fixed order, with what is left", async ({ page, api, consoleErrors }) => {
    api.aiUsage = USAGE;
    await openAiLimits(page);
    expect(api.calls).not.toContain("GET /ai-usage");
    await page.locator("#accordion-ai-limits-btn").click();
    const rows = page.locator("#ai-usage-list .ai-usage-row");
    await expect(rows).toHaveCount(6);
    await expect(rows.locator(".ai-usage-row-name")).toHaveText([
      "AI Meal Scan",
      "Describe a Meal",
      "Food Corrections",
      "Coach Chat",
      "Weekly Recap",
      "Meal Suggester",
    ]);
    const scan = rows.nth(0);
    await expect(scan.locator(".ai-usage-row-count")).toHaveText("Used up for today");
    await expect(scan.locator(".ai-usage-row-count")).toHaveClass(/at-capacity/);
    await expect(scan.locator(".quota-bar-fill")).toHaveClass(/danger/);
    await expect(rows.nth(1).locator(".quota-bar-fill")).toHaveClass(/warning/);
    await expect(rows.nth(1).locator(".ai-usage-row-hint")).toBeVisible();
    await expect(rows.nth(3).locator(".ai-usage-row-count")).toHaveText("8 left today");
    await expect(rows.nth(3).locator(".quota-bar-fill")).not.toHaveClass(/warning|danger/);
    await expect(rows.nth(4).locator(".ai-usage-row-count")).toHaveText("1 left today · used up this month");
    await expect(rows.nth(4).locator(".ai-usage-row-count")).toHaveClass(/at-capacity/);

    // Collapsing and expanding again in the same visit does not refetch.
    await page.locator("#accordion-ai-limits-btn").click();
    await page.locator("#accordion-ai-limits-btn").click();
    expect(api.calls.filter((c) => c === "GET /ai-usage")).toHaveLength(1);
    expect(consoleErrors).toEqual([]);
  });

  test("a later visit shows the last numbers at once and refreshes them", async ({ page, api }) => {
    api.aiUsage = USAGE;
    await openAiLimits(page);
    await page.locator("#accordion-ai-limits-btn").click();
    await expect(page.locator("#ai-usage-list .ai-usage-row")).toHaveCount(6);
    await page.locator('#settings-sheet [data-close="settings-sheet"]').first().click();
    await expect(page.locator("#settings-sheet")).toBeHidden();

    api.aiUsage = { features: [usage("scan", 1, 8)] };
    api.failing.add("GET /ai-usage");
    await page.locator("#settings-btn").click();
    const refreshed = page.waitForResponse((response) => response.url().endsWith("/ai-usage"));
    await page.locator("#accordion-ai-limits-btn").click();
    await refreshed;
    // Let the failure land, then: the refresh failed, so the last numbers stay.
    await page.waitForTimeout(250);
    await expect(page.locator("#ai-usage-list .ai-usage-empty")).toHaveCount(0);
    await expect(page.locator("#ai-usage-list .ai-usage-row")).toHaveCount(6);
    expect(api.calls.filter((c) => c === "GET /ai-usage")).toHaveLength(2);

    api.failing.delete("GET /ai-usage");
    await page.locator('#settings-sheet [data-close="settings-sheet"]').first().click();
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-ai-limits-btn").click();
    await expect(page.locator("#ai-usage-list .ai-usage-row")).toHaveCount(1);
    await expect(page.locator("#ai-usage-list .ai-usage-row-count")).toHaveText("7 left today");
  });

  test("a first load that fails says so in place", async ({ page, api }) => {
    api.failing.add("GET /ai-usage");
    await openAiLimits(page);
    await page.locator("#accordion-ai-limits-btn").click();
    await expect(page.locator("#ai-usage-list .ai-usage-empty")).toHaveText("Something broke on our side");
  });
});

test.describe("app section and AI limits in Romanian", () => {
  test.use({ lang: "ro" });

  test("speak Romanian", async ({ page, api }) => {
    api.aiUsage = { features: [usage("weekly_recap", 0, 2, [1, 8])] };
    await openAiLimits(page);
    await page.locator("#accordion-app-btn").click();
    await expect(page.locator("#tips-reset-btn")).toContainText("Arată din nou");
    await page.locator("#accordion-ai-limits-btn").click();
    await expect(page.locator("#ai-usage-list .ai-usage-row-name")).toHaveText("Rezumat săptămânal");
    await expect(page.locator("#ai-usage-list .ai-usage-row-count")).toHaveText("2 rămase azi · 7 rămase luna aceasta");
  });
});

/** The sliding pill sits exactly over the active button. */
async function thumbCoversActive(page: Page, groupId: string) {
  return page.locator(`#${groupId}`).evaluate((group) => {
    const thumb = group.querySelector<HTMLElement>(".pref-toggle-thumb");
    const active = group.querySelector<HTMLElement>(".pref-toggle-btn.active");
    if (!thumb || !active) return "missing";
    const offset = new DOMMatrix(getComputedStyle(thumb).transform).m41;
    return Math.abs(thumb.offsetWidth - active.offsetWidth) <= 1 && Math.abs(offset - active.offsetLeft) <= 1 && active.offsetWidth > 0
      ? "ok"
      : `thumb ${thumb.offsetWidth}@${offset}, active ${active.offsetWidth}@${active.offsetLeft}`;
  });
}

test.describe("preferences", () => {
  test("the collapsed header shows language and theme; the theme applies at once and sticks", async ({ page, api: _api, consoleErrors }) => {
    await openApp(page);
    await page.locator("#settings-btn").click();
    await expect(page.locator("#accordion-preferences-stat")).toHaveText("EN · Dark");
    await page.locator("#accordion-preferences-btn").click();
    await expect(page.locator("#settings-timezone-note")).toHaveText("Detected: Europe/Bucharest");
    const themes = page.locator("#theme-switcher-buttons");
    await expect(themes.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => thumbCoversActive(page, "theme-switcher-buttons")).toBe("ok");
    await expect.poll(() => thumbCoversActive(page, "lang-switcher-buttons")).toBe("ok");

    await themes.getByRole("button", { name: "Light" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f9fafc");
    await expect(page.locator("#accordion-preferences-stat")).toHaveText("EN · Light");
    await expect(themes.getByRole("button", { name: "Light" })).toHaveClass(/active/);
    await expect.poll(() => thumbCoversActive(page, "theme-switcher-buttons")).toBe("ok");

    await themes.getByRole("button", { name: "System" }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
    expect(await page.evaluate(() => localStorage.getItem("ironlog_theme"))).toBe("system");

    await themes.getByRole("button", { name: "AMOLED" }).click();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "amoled");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#000000");
    expect(consoleErrors).toEqual([]);
  });

  test("switching language translates the sheet and re-measures the pills", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-preferences-btn").click();
    await page.locator("#lang-switcher-buttons").getByRole("button", { name: /Română/ }).click();
    await expect(page.locator("#accordion-preferences-stat")).toHaveText("RO · Întunecat");
    await expect(page.locator("#settings-timezone-note")).toHaveText("Detectat: Europe/Bucharest");
    await expect(page.locator("#theme-switcher-buttons").getByRole("button", { name: "Întunecat" })).toHaveClass(/active/);
    await expect.poll(() => thumbCoversActive(page, "lang-switcher-buttons")).toBe("ok");
    await expect.poll(() => thumbCoversActive(page, "theme-switcher-buttons")).toBe("ok");
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("ro");
  });

  test("the sign-in lamp and Settings share one theme", async ({ page, api: _api }) => {
    await openApp(page);
    await page.locator("#settings-btn").click();
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    const lamp = page.locator("#lamp-toggle");
    await expect(lamp).toHaveAttribute("aria-pressed", "false");
    await lamp.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(lamp).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => localStorage.getItem("ironlog_theme"))).toBe("light");
    await lamp.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    // Settings, still mounted from before signing out, follows the choice.
    await expect(page.locator("#theme-switcher-buttons .pref-toggle-btn.active")).toHaveAttribute("data-theme-choice", "dark");
  });
});

async function openYourData(page: Page) {
  await openApp(page);
  await page.locator("#settings-btn").click();
  await page.locator("#accordion-data-btn").click();
  await expect(page.locator("#export-btn")).toBeVisible();
}

test.describe("your data", () => {
  test("exports the chosen days in the chosen language, then keeps the report in the archive", async ({ page, api, consoleErrors }) => {
    test.slow(); // the PDF libraries come from the CDN on first use
    await openYourData(page);
    await expect(page.locator("#pdf-archive-count-badge")).toHaveCount(0);
    await expect(page.locator(".export-lang-tabs .pill-tab.active")).toHaveText("English");
    await page.locator('.export-lang-tabs [data-type="ro"]').click();
    await page.locator("#export-range").selectOption("3");
    const download = page.waitForEvent("download");
    await page.locator("#export-btn").click();
    await expect(page.locator("#export-btn")).toBeDisabled();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.pdf$/);
    await expect(page.getByText("Export downloaded")).toBeVisible();
    await expect(page.locator("#export-btn")).toBeEnabled();
    for (const path of ["GET /logs?days=3", "GET /water/history?days=3", "GET /weight?days=3"]) {
      expect(api.requests).toContain(path);
    }
    await expect(page.locator("#pdf-archive-count-badge")).toHaveText("1");

    await page.locator("#open-pdf-archive-btn").click();
    const archive = sheet(page, "PDF Archive");
    await expect(archive).toBeVisible();
    await expect(archive.locator("#pdf-archive-usage-hint")).toHaveText(/^1 of 20 reports saved · \d+ KB used on this device$/);
    const row = archive.locator("#pdf-archive-list .log-item");
    await expect(row).toHaveCount(1);
    await expect(row.locator(".log-item-name")).toHaveText(file.suggestedFilename());
    await expect(row.locator(".log-item-meta")).toContainText("Last 3 days");

    const again = page.waitForEvent("download");
    await row.getByRole("button", { name: "Download" }).click();
    expect((await again).suggestedFilename()).toBe(file.suggestedFilename());

    // Delete, undo, delete for good.
    await row.getByRole("button", { name: "Delete" }).click();
    await expect(row).toHaveCount(0);
    await expect(archive.locator("#pdf-archive-empty")).toBeVisible();
    await expect(page.locator("#pdf-archive-count-badge")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(row).toHaveCount(1);
    await expect(archive.locator("#pdf-archive-usage-hint")).toHaveText(/^1 of 20/);
    await row.getByRole("button", { name: "Delete" }).click();
    await expect(row).toHaveCount(0);
    // Past the undo window (6 s, ui.js) the report is gone from storage too:
    // a fresh open reads storage again.
    await page.waitForTimeout(6000);
    await expect(async () => {
      await archive.getByRole("button", { name: "Close" }).click();
      await expect(archive).toBeHidden();
      await page.locator("#open-pdf-archive-btn").click();
      await expect(archive.locator("#pdf-archive-empty")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 8000 });
    expect(consoleErrors).toEqual([]);
  });

  test("a failed export says so and can be tried again", async ({ page, api }) => {
    test.slow();
    api.failing.add("GET /logs");
    await openYourData(page);
    await page.locator("#export-btn").click();
    await expect(page.getByText("Something broke on our side")).toBeVisible();
    await expect(page.locator("#export-btn")).toBeEnabled();
    await page.locator("#open-pdf-archive-btn").click();
    await expect(sheet(page, "PDF Archive").locator("#pdf-archive-empty")).toBeVisible();
  });

  test("each visit starts the report language from the app's", async ({ page, api: _api }) => {
    await openYourData(page);
    await page.locator('.export-lang-tabs [data-type="ro"]').click();
    await page.locator('#settings-sheet [data-close="settings-sheet"]').first().click();
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-data-btn").click();
    await expect(page.locator(".export-lang-tabs .pill-tab.active")).toHaveText("English");
  });
});
