// Settings, ported to React one part at a time,
// end to end on the production build against the mocked API. Each test
// pins a row of that part's parity checklist.
import type { Page } from "@playwright/test";
import { expect, fakePush, fixtures, type MockApi, openApp, test } from "./fixtures";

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

    // Nor is there anything to explain about the smart ones.
    await expect(page.locator("#smart-nudge-hint")).toBeHidden();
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

  test("mended right after opening: nothing says afterwards that they are blocked", async ({ page, api }) => {
    api.notificationPrefs = { ...PUSH_ON, device_count: 0 };
    await fakePush(page, "granted");
    await page.clock.install();
    await openNotifications(page);
    await page.locator("#push-device-notice").getByRole("button", { name: "Turn on here" }).click();
    const toast = page.locator("#toast");
    await expect(toast).toContainText("Notifications are on for this device again.");
    // When the news from opening was due.
    for (let i = 0; i < 20; i++) {
      await page.clock.runFor(200);
      expect(await toast.textContent()).not.toContain("can't reach you");
    }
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
    await expect(tick).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("ironlog_ring_pace_enabled"))).toBe("0");
    await page.reload();
    await page.locator("#settings-btn").click();
    await page.locator("#accordion-app-btn").click();
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(tick).toHaveCount(1);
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
  test("the report opens in the app, in the chosen language, and is kept once however often it is saved", async ({ page, api, consoleErrors }) => {
    api.logs = [{ id: "l1", food_name: "Omletă", weight_g: 200, calories: 420, protein: 27, carbs: 8, fats: 30, source: "ai", log_date: api.day.date, logged_at: new Date().toISOString() }] as never;
    await openYourData(page);
    await expect(page.locator("#pdf-archive-count-badge")).toHaveCount(0);
    await expect(page.locator(".export-lang-tabs .pill-tab.active")).toHaveText("English");
    await page.locator('.export-lang-tabs [data-type="ro"]').click();
    await page.locator('.export-range-tabs [data-type="30"]').click();
    let go = () => {};
    api.holding.set("GET /logs", new Promise<void>((resolve) => (go = resolve)));
    await page.locator("#export-btn").click();
    await expect(page.locator("#export-btn")).toBeDisabled();
    go();
    const report = sheet(page, "Raport pe 30 de zile");
    await expect(report).toBeVisible();
    await expect(report).toContainText("Mese notate în 1 zi.");
    // Meals are kept for a week, whatever was asked for.
    for (const path of ["GET /logs?days=7", "GET /water/history?days=7", "GET /weight?days=91"]) expect(api.requests).toContain(path);
    // Looking keeps nothing.
    await expect(page.locator("#pdf-archive-count-badge")).toHaveCount(0);

    let download = page.waitForEvent("download");
    await report.getByRole("button", { name: "Save PDF" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^iron-log-\d{4}-\d\d-\d\d\.pdf$/);
    await expect(page.getByText("Report saved")).toBeVisible();
    download = page.waitForEvent("download");
    await report.getByRole("button", { name: "Save PDF" }).click();
    await download;
    // Back closes the report, and only the report.
    await page.goBack();
    await expect(report).toBeHidden();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    await expect(page.locator("#export-btn")).toBeEnabled();
    await expect(page.locator("#export-btn")).toBeFocused();
    await expect(page.locator("#pdf-archive-count-badge")).toHaveText("1");

    await page.locator("#open-pdf-archive-btn").click();
    const archive = sheet(page, "PDF Archive");
    await expect(archive).toBeVisible();
    await expect(archive.locator("#pdf-archive-usage-hint")).toHaveText(/^1 of 20 reports saved · \d+ KB used on this device$/);
    const row = archive.locator("#pdf-archive-list .log-item");
    await expect(row).toHaveCount(1);
    await expect(row.locator(".log-item-name")).toHaveText(file.suggestedFilename());
    await expect(row.locator(".log-item-meta")).toContainText("30 days");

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
    // Past the undo window (6 s, src/components/toast.ts) the report is gone from storage too:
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
    api.failing.add("GET /logs");
    await openYourData(page);
    await page.locator("#export-btn").click();
    await expect(page.getByText("Something broke on our side")).toBeVisible();
    await expect(page.locator("#export-btn")).toBeEnabled();
    await page.locator("#open-pdf-archive-btn").click();
    await expect(sheet(page, "PDF Archive").locator("#pdf-archive-empty")).toBeVisible();
  });

  // Once a library failed to load, export stayed broken until the app was
  // reopened, and the message was the library's address.
  test("a report whose parts could not load works once back online", async ({ page, api: _api }) => {
    await openYourData(page);
    const screen = /\/assets\/mount-.*\.js/;
    await page.route(screen, (route) => route.abort());
    await page.locator("#export-btn").click();
    await expect(page.locator("#toast")).toContainText("Could not reach the server. Check your connection and try again.");
    await page.unroute(screen);
    const pdf = /\/assets\/pdf-.*\.js/;
    await page.route(pdf, (route) => route.abort());
    await page.locator("#export-btn").click();
    await page.locator("#report-save").click();
    await expect(page.locator("#toast")).toContainText("Could not make the report");
    await page.unroute(pdf);
    const download = page.waitForEvent("download");
    await page.locator("#report-save").click();
    await download;
  });

  test("the phone's share sheet gets the PDF itself", async ({ page, api: _api }) => {
    await page.addInitScript(() => {
      navigator.canShare = () => true;
      navigator.share = async (data) => {
        (window as unknown as { sent: string[] }).sent = (data?.files ?? []).map((f) => `${f.type} ${f.size > 5000}`);
      };
    });
    await openYourData(page);
    await page.locator("#export-btn").click();
    await page.locator("#report-share").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { sent?: string[] }).sent)).toEqual(["application/pdf true"]);
    await page.keyboard.press("Escape");
    await expect(page.locator("#report-view")).toBeHidden();
    await expect(page.locator("#pdf-archive-count-badge")).toHaveText("1");
  });

  test("a report is never shown to whoever signs in next", async ({ page, api }) => {
    await openYourData(page);
    const signOut = () => page.locator("#logout-btn").evaluate((button: HTMLElement) => button.click());
    let go = () => {};
    api.holding.set("GET /logs", new Promise<void>((resolve) => (go = resolve)));
    await page.locator("#export-btn").click();
    await expect.poll(() => api.requests).toContain("GET /logs?days=7");
    await signOut();
    await expect(page.locator("#auth-screen")).toBeVisible();
    go();
    await page.waitForTimeout(1000);
    await expect(page.locator("#report-view:visible")).toHaveCount(0);
  });

  test("an open report closes with the account", async ({ page, api: _api }) => {
    await openYourData(page);
    await page.locator("#export-btn").click();
    await expect(page.locator("#report-view")).toBeVisible();
    await page.locator("#logout-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(page.locator("#report-view")).toBeHidden();
    await expect(page.locator("#report-view .report")).toHaveCount(0);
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

async function openTargets(page: Page) {
  await openApp(page);
  await page.locator("#settings-btn").click();
  await page.locator("#accordion-targets-btn").click();
  await expect(page.locator("#target-calories")).toBeVisible();
}

const targetWrites = (api: MockApi) => api.writes.filter((w) => w.key === "PUT /targets");

test.describe("daily targets", () => {
  test("show the saved targets, today's target on the header and the goal", async ({ page, api, consoleErrors }) => {
    api.targets = { ...api.targets, effective_daily_calories: 1950 };
    await openTargets(page);
    // The header shows today's target ("Trim tomorrow" included), the form the saved goal.
    await expect(page.locator("#accordion-targets-stat")).toHaveText("1,950 kcal");
    await expect(page.locator("#target-calories")).toHaveValue("2200");
    await expect(page.locator("#target-protein")).toHaveValue("150");
    await expect(page.locator("#target-carbs")).toHaveValue("240");
    await expect(page.locator("#target-fats")).toHaveValue("70");
    await expect(page.locator("#target-fiber")).toHaveValue("30");
    await expect(page.locator("#target-water")).toHaveValue("2500");
    await expect(page.locator("#settings-goal-summary-value")).toHaveText("Maintain");
    await expect(page.locator("#target-auto-balance-toggle")).toBeChecked();
    expect(consoleErrors).toEqual([]);
  });

  test("auto-balance recomputes calories from the macros, and remembers being off", async ({ page, api: _api }) => {
    await openTargets(page);
    await page.locator("#target-protein").fill("160");
    // 160*4 + 240*4 + 70*9
    await expect(page.locator("#target-calories")).toHaveValue("2230");

    await page.locator("#target-auto-balance-toggle").uncheck();
    await page.locator("#target-fats").fill("80");
    await expect(page.locator("#target-calories")).toHaveValue("2230");
    // Calories stay editable by hand.
    await page.locator("#target-calories").fill("2400");
    await expect(page.locator("#target-calories")).toHaveValue("2400");

    // Turning it back on balances at once.
    await page.locator("#target-auto-balance-toggle").check();
    await expect(page.locator("#target-calories")).toHaveValue("2320");
    await page.locator("#target-auto-balance-toggle").uncheck();

    await page.locator('#settings-sheet [data-close="settings-sheet"]').first().click();
    await page.locator("#settings-btn").click();
    await expect(page.locator("#target-auto-balance-toggle")).not.toBeChecked();
    // Unsaved edits are dropped: each visit starts from what is saved.
    await expect(page.locator("#target-protein")).toHaveValue("150");
    await expect(page.locator("#target-calories")).toHaveValue("2200");
  });

  test("save sends the whole set, keeps the macro lock and updates the app", async ({ page, api, consoleErrors }) => {
    api.targets = { ...api.targets, locked_macro: "protein", age: 31, height_cm: 178, biological_sex: "male" };
    await openTargets(page);
    await page.locator("#target-auto-balance-toggle").uncheck();
    await page.locator("#target-calories").fill("2050");
    await page.locator("#target-water").fill("3000");
    await page.getByRole("button", { name: "Save targets" }).click();
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await expect(page.getByText("Targets updated")).toBeVisible();
    expect(targetWrites(api)).toHaveLength(1);
    expect(targetWrites(api)[0]?.body).toEqual({
      daily_calories: 2050,
      daily_protein: 150,
      daily_carbs: 240,
      daily_fats: 70,
      daily_fiber: 30,
      daily_water_ml: 3000,
      goal_type: "maintain",
      locked_macro: "protein",
      age: 31,
      height_cm: 178,
      biological_sex: "male",
      activity_level: "moderate",
    });
    // The rest of the app picked the new targets up.
    await page.locator("#settings-btn").click();
    await expect(page.locator("#accordion-targets-stat")).toHaveText("2,050 kcal");
    await page.locator("#accordion-targets-btn").click();
    await expect(page.locator("#target-calories")).toHaveValue("2050");
    expect(consoleErrors).toEqual([]);
  });

  test("a failed save says so and keeps the draft", async ({ page, api }) => {
    api.failing.add("PUT /targets");
    await openTargets(page);
    await page.locator("#target-water").fill("3100");
    const save = page.locator('#settings-form button[type="submit"]');
    await save.click();
    await expect(page.getByText("Something broke on our side")).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(save).toHaveText("Save targets");
    await expect(page.locator("#settings-sheet")).toBeVisible();
    await expect(page.locator("#target-water")).toHaveValue("3100");
  });

  test("an out-of-range value is pulled into range, on screen and in what is saved", async ({ page, api }) => {
    await openTargets(page);
    await page.locator("#target-auto-balance-toggle").uncheck();
    // An empty field never leaves the device.
    await page.locator("#target-fiber").fill("");
    await page.getByRole("button", { name: "Save targets" }).click();
    await page.waitForTimeout(300);
    expect(targetWrites(api)).toHaveLength(0);
    await page.locator("#target-fiber").fill("30");
    // Below the floor: corrected when the field is left (src/lib/numberInputs.ts).
    await page.locator("#target-calories").fill("0");
    // Above the ceiling: refused while typing.
    await page.locator("#target-water").fill("25000");
    await expect(page.locator("#target-water")).toHaveValue("20000");
    await expect(page.locator("#target-calories")).toHaveValue("1");
    await page.getByRole("button", { name: "Save targets" }).click();
    await expect(page.getByText("Targets updated")).toBeVisible();
    expect(targetWrites(api)[0]?.body).toMatchObject({ daily_calories: 1, daily_water_ml: 20000 });
  });
});

test.describe("target calculator", () => {
  test("previews live, fills the form, and the goal and biometrics are saved with it", async ({ page, api, consoleErrors }) => {
    await openTargets(page);
    await page.locator("#open-calculator-btn").click();
    const calculator = sheet(page, "Calculate my targets");
    await expect(calculator).toBeVisible();
    await expect(calculator.locator("#calc-apply-btn")).toBeDisabled();
    await expect(calculator.locator("#calculator-preview")).toBeHidden();
    await expect(calculator.locator("#calc-activity")).toHaveValue("moderate");

    await calculator.locator("#calc-weight").fill("80");
    await calculator.locator("#calc-height").fill("180");
    await expect(calculator.locator("#calc-apply-btn")).toBeDisabled();
    await calculator.locator("#calc-age").fill("30");
    await expect(calculator.locator("#calculator-preview")).toBeVisible();
    await expect(calculator.locator("#calc-apply-btn")).toBeEnabled();
    const maintain = await calculator.locator("#calc-preview-calories").textContent();

    // The goal lives here; Settings reflects it at once.
    await calculator.locator('#goal-type-tabs [data-type="cut"]').click();
    await expect(calculator.locator('#goal-type-tabs [data-type="cut"]')).toHaveAttribute("aria-pressed", "true");
    await expect(calculator.locator('#goal-type-tabs [data-type="cut"]')).toHaveAttribute("title", "Cut (lose fat)");
    await expect(page.locator("#settings-goal-summary-value")).toHaveText("Cut");
    await expect(calculator.locator("#calc-preview-calories")).not.toHaveText(maintain ?? "");
    await expect.poll(() => thumbCoversActive(page, "goal-type-tabs")).toBe("ok");

    await calculator.locator("#calc-sex").selectOption("female");
    await calculator.locator("#calc-activity").selectOption("active");
    const calories = Number((await calculator.locator("#calc-preview-calories").textContent())?.replace(/\D/g, ""));
    const grams = async (id: string) => Number((await calculator.locator(id).textContent())?.replace(/\D/g, ""));
    const protein = await grams("#calc-preview-protein");
    const carbs = await grams("#calc-preview-carbs");
    const fats = await grams("#calc-preview-fats");

    await calculator.getByRole("button", { name: "Use these targets" }).click();
    await expect(calculator).toBeHidden();
    await expect(page.getByText("Targets filled in — review and save when ready")).toBeVisible();
    // Filled in, not saved.
    expect(targetWrites(api)).toHaveLength(0);
    await expect(page.locator("#target-calories")).toHaveValue(String(calories));
    await expect(page.locator("#target-protein")).toHaveValue(String(protein));
    await expect(page.locator("#target-carbs")).toHaveValue(String(carbs));
    await expect(page.locator("#target-fats")).toHaveValue(String(fats));

    await page.getByRole("button", { name: "Save targets" }).click();
    await expect(page.getByText("Targets updated")).toBeVisible();
    expect(targetWrites(api)[0]?.body).toMatchObject({
      daily_calories: calories,
      daily_protein: protein,
      daily_carbs: carbs,
      daily_fats: fats,
      goal_type: "cut",
      age: 30,
      height_cm: 180,
      biological_sex: "female",
      activity_level: "active",
      locked_macro: null,
    });
    expect(consoleErrors).toEqual([]);
  });

  test("starts from the saved profile and goal, and Cancel keeps the form as it was", async ({ page, api }) => {
    api.targets = { ...api.targets, goal_type: "bulk", age: 41, height_cm: 165, biological_sex: "female", activity_level: "light" };
    await openTargets(page);
    await expect(page.locator("#settings-goal-summary-value")).toHaveText("Bulk");
    await page.locator("#open-calculator-btn").click();
    const calculator = sheet(page, "Calculate my targets");
    await expect(calculator.locator("#calc-height")).toHaveValue("165");
    await expect(calculator.locator("#calc-age")).toHaveValue("41");
    await expect(calculator.locator("#calc-sex")).toHaveValue("female");
    await expect(calculator.locator("#calc-activity")).toHaveValue("light");
    await expect(calculator.locator("#calc-weight")).toHaveValue("");
    await expect(calculator.locator('#goal-type-tabs [data-type="bulk"]')).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => thumbCoversActive(page, "goal-type-tabs")).toBe("ok");
    await calculator.locator("#calc-weight").fill("60");
    await calculator.getByRole("button", { name: "Cancel" }).click();
    await expect(calculator).toBeHidden();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    await expect(page.locator("#target-calories")).toHaveValue("2200");
  });
});

test.describe("daily targets in Romanian", () => {
  test.use({ lang: "ro" });

  test("speak Romanian", async ({ page, api: _api }) => {
    await openTargets(page);
    await expect(page.locator("#accordion-targets-stat")).toHaveText(/^2[.,]?200 kcal$/);
    await expect(page.locator("#settings-goal-summary-value")).toHaveText("Menținere");
    await expect(page.getByRole("button", { name: "Salvează obiectivele" })).toBeVisible();
    await page.locator("#open-calculator-btn").click();
    const calculator = sheet(page, "Calculează-mi obiectivele");
    await expect(calculator).toBeVisible();
    await expect(calculator.locator('#goal-type-tabs [data-type="bulk"]')).toHaveText("Masă");
    await expect.poll(() => thumbCoversActive(page, "goal-type-tabs")).toBe("ok");
  });
});

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function openSettings(page: Page) {
  await openApp(page);
  await page.locator("#settings-btn").click();
  await expect(page.locator("#settings-sheet")).toBeVisible();
}

test.describe("profile card", () => {
  test("shows who you are: name, email, member since, the three stats, the default cover", async ({ page, api, consoleErrors }) => {
    const joined = new Date(Date.now() - 9 * 86400000);
    api.targets = { ...api.targets, email: "test@example.com", created_at: joined.toISOString() };
    await openSettings(page);
    await expect(page.locator("#profile-name-display")).toHaveText("Test User");
    await expect(page.locator("#profile-email-display")).toHaveText("test@example.com");
    await expect(page.locator("#profile-member-since")).toHaveText(
      `Member since ${joined.toLocaleDateString("en-US", { year: "numeric", month: "long" })}`,
    );
    await expect(page.locator("#profile-stat-days-here")).toHaveText("10");
    await expect(page.locator("#profile-stat-streak")).toHaveText("0");
    await expect(page.locator("#profile-stat-days-logged")).toHaveText("3");
    await expect(page.locator("#profile-banner-img")).toHaveAttribute("src", "assets/banners/ember.webp");
    // No photo yet: the generated initials, and nothing to remove.
    await expect(page.locator("#profile-avatar-img")).toHaveAttribute("src", /^data:image\/svg/);
    await expect(page.locator("#profile-avatar-remove-btn")).toBeHidden();
    await expect(page.locator("#account-display-name")).toHaveValue("Test User");
    expect(consoleErrors).toEqual([]);
  });

  test("the streak is the dashboard's own: on-target days counted back from yesterday", async ({ page, api }) => {
    const day = (back: number) => {
      const d = new Date(`${fixtures.day.date}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - back);
      return d.toISOString().slice(0, 10);
    };
    const log = (back: number, calories: number) =>
      ({ ...api.logs[0], id: `s${back}`, food_name: "Meal", weight_g: 500, calories, protein: 0, carbs: 0, fats: 0, fiber: 0, source: "manual", log_date: day(back), logged_at: `${day(back)}T12:00:00Z` }) as (typeof api.logs)[number];
    // Yesterday and the day before on target, three days back far over.
    api.logs = [log(1, 2150), log(2, 2250), log(3, 4000)];
    await openSettings(page);
    await expect(page.locator("#profile-stat-streak")).toHaveText("2");
  });

  test("an unknown join date stays hidden rather than showing a wrong one", async ({ page, api }) => {
    api.targets = { ...api.targets, created_at: "not a date" };
    await openSettings(page);
    await expect(page.locator("#profile-member-since")).toBeHidden();
    await expect(page.locator("#profile-stat-days-here")).toHaveText("—");
  });

  test("the name saves when the field is left, and a failed save puts it back", async ({ page, api }) => {
    await openSettings(page);
    const field = page.locator("#account-display-name");
    await field.fill("Andra");
    await field.press("Enter");
    await expect(page.getByText("Name saved.")).toBeVisible();
    expect(targetWrites(api).at(-1)?.body).toMatchObject({ display_name: "Andra", daily_calories: 2200, goal_type: "maintain" });
    await expect(page.locator("#profile-name-display")).toHaveText("Andra");
    // Leaving it unchanged sends nothing.
    await field.focus();
    await field.blur();
    await page.waitForTimeout(200);
    expect(targetWrites(api)).toHaveLength(1);

    api.failing.add("PUT /targets");
    await field.fill("Someone else");
    await field.blur();
    await expect(page.getByText("Something broke on our side")).toBeVisible();
    await expect(field).toHaveValue("Andra");
    await expect(page.locator("#profile-name-display")).toHaveText("Andra");
  });

  test("a photo applies at once and can be removed; a non-image is refused", async ({ page, api, consoleErrors }) => {
    await openSettings(page);
    await page.locator("#profile-avatar-input").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
    await expect(page.locator("#profile-avatar-error")).toHaveText("Please choose an image file.");
    expect(targetWrites(api)).toHaveLength(0);

    await page.locator("#profile-avatar-input").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByText("Profile photo updated.")).toBeVisible();
    await expect(page.locator("#profile-avatar-error")).toBeHidden();
    const saved = targetWrites(api).at(-1)?.body as { avatar_url: string };
    expect(saved.avatar_url).toMatch(/^data:image\/jpeg;base64,/);
    await expect(page.locator("#profile-avatar-img")).toHaveAttribute("src", saved.avatar_url);
    // The header avatar follows.
    await expect(page.locator("#header-avatar-img")).toHaveAttribute("src", saved.avatar_url);

    await page.locator("#profile-avatar-remove-btn").click();
    await expect(page.getByText("Profile photo removed.")).toBeVisible();
    expect(targetWrites(api).at(-1)?.body).toMatchObject({ avatar_url: "" });
    await expect(page.locator("#profile-avatar-remove-btn")).toBeHidden();
    await expect(page.locator("#profile-avatar-img")).toHaveAttribute("src", /^data:image\/svg/);
    expect(consoleErrors).toEqual([]);
  });

  test("covers: a burst of taps sends only the last choice; a failure goes back to the saved one", async ({ page, api }) => {
    await openSettings(page);
    const chip = page.locator("#profile-banner-edit-btn");
    await expect(page.locator("#profile-banner-picker")).toHaveCount(0);
    await chip.click();
    await expect(chip).toHaveAttribute("aria-expanded", "true");
    const tile = (name: string) => page.getByRole("radio", { name });
    await expect(tile("Ember")).toHaveAttribute("aria-checked", "true");

    // Both taps in one go: two separate clicks can land further apart than the
    // pause that makes them a burst when the computer is busy.
    await page.evaluate(() => {
      for (const name of ["Aurora", "Iron"]) document.querySelector<HTMLElement>(`#profile-banner-picker [role="radio"][aria-label="${name}"]`)?.click();
    });
    // Shown at once, saved once.
    await expect(page.locator("#profile-banner-img")).toHaveAttribute("src", "assets/banners/iron.webp");
    await expect(tile("Iron")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("Cover updated.")).toBeVisible();
    expect(targetWrites(api).map((w) => (w.body as { profile_banner?: string }).profile_banner)).toEqual(["preset:iron"]);

    api.failing.add("PUT /targets");
    await tile("Aurora").click();
    await expect(page.locator("#profile-banner-error")).toHaveText("Something broke on our side");
    await expect(page.locator("#profile-banner-img")).toHaveAttribute("src", "assets/banners/iron.webp");
    await expect(tile("Iron")).toHaveAttribute("aria-checked", "true");

    // Its own photo, via the upload tile.
    api.failing.clear();
    // A real photo-sized image: the cover is a 3:1 crop of it.
    const photo = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 120;
      canvas.height = 80;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#3a7";
        ctx.fillRect(0, 0, 120, 80);
      }
      return canvas.toDataURL("image/png").split(",")[1] ?? "";
    });
    await page.locator("#profile-banner-input").setInputFiles({ name: "c.png", mimeType: "image/png", buffer: Buffer.from(photo, "base64") });
    await expect(page.locator(".profile-banner-tile-upload")).toHaveClass(/has-photo/);
    await expect(page.locator(".profile-banner-tile-upload")).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => (targetWrites(api).at(-1)?.body as { profile_banner?: string }).profile_banner).toMatch(/^data:image\/jpeg;base64,/);

    // Closing Settings closes the picker for next time.
    await page.locator('#settings-sheet [data-close="settings-sheet"]').first().click();
    await page.locator("#settings-btn").click();
    await expect(page.locator("#profile-banner-picker")).toHaveCount(0);
    await expect(chip).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("settings sheet", () => {
  test("every visit starts at the top, every section collapsed and out of reach", async ({ page, api: _api, consoleErrors }) => {
    await openSettings(page);
    const sections = page.locator("#settings-sheet .settings-accordion[id]");
    await expect(sections).toHaveCount(7);
    expect(await sections.evaluateAll((els) => els.map((e) => e.id))).toEqual([
      "accordion-preferences",
      "accordion-app",
      "accordion-ai-limits",
      "accordion-data",
      "accordion-targets",
      "accordion-legal",
      "accordion-danger",
    ]);
    // Collapsed panels are inert: "Delete account" cannot be reached unseen.
    await expect(page.locator("#accordion-danger-panel")).toHaveAttribute("inert", "");
    await page.locator("#accordion-danger-btn").click();
    await expect(page.locator("#accordion-danger-btn")).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#accordion-danger")).toHaveClass(/expanded/);
    await expect(page.locator("#accordion-danger-panel")).not.toHaveAttribute("inert");
    await page.locator("#accordion-targets-btn").click();
    await expect(page.locator("#delete-account-btn")).toBeVisible();
    await page.locator("#settings-sheet > .sheet").evaluate((node) => node.scrollTo(0, 5000));

    await page.locator('#settings-sheet [data-close="settings-sheet"]').first().click();
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await page.locator("#settings-btn").click();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    expect(await page.locator("#settings-sheet > .sheet").evaluate((node) => node.scrollTop)).toBe(0);
    await expect(page.locator("#settings-sheet .settings-accordion.expanded")).toHaveCount(0);
    await expect(page.locator("#accordion-danger-panel")).toHaveAttribute("inert", "");
    // A second tap on a header collapses it again.
    await page.locator("#accordion-app-btn").click();
    await page.locator("#accordion-app-btn").click();
    await expect(page.locator("#accordion-app-btn")).toHaveAttribute("aria-expanded", "false");
    expect(consoleErrors).toEqual([]);
  });

  test("is a labelled dialog that Escape closes", async ({ page, api: _api }) => {
    await openSettings(page);
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings-sheet")).toBeHidden();
  });
});

test.describe("profile card and settings in Romanian", () => {
  test.use({ lang: "ro" });

  test("speak Romanian", async ({ page, api }) => {
    api.targets = { ...api.targets, display_name: null };
    await openSettings(page);
    await expect(page.getByRole("dialog", { name: "Setări" })).toBeVisible();
    await expect(page.locator("#profile-name-display")).toHaveText("Adaugă-ți numele");
    await expect(page.locator("#accordion-danger .danger-eyebrow-badge")).toBeVisible();
    await page.locator("#profile-banner-edit-btn").click();
    await expect(page.getByRole("radio", { name: "Jar" })).toHaveAttribute("aria-checked", "true");
  });
});
