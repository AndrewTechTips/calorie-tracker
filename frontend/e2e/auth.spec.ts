// The sign-in screen: log in, sign up, reset a password, set a new one, the
// way in and the way out, and what it must not leave behind.
import type { Page } from "@playwright/test";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../src/config";
import { expect, type MockApi, openApp, test, USER_ID } from "./fixtures";

const REF = new URL(SUPABASE_URL).hostname.split(".")[0];
const TOKEN_KEY = `sb-${REF}-auth-token`;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "*" };

function userOf(meta: object = {}, provider = "email") {
  const now = new Date().toISOString();
  return { id: USER_ID, aud: "authenticated", role: "authenticated", email: "test@example.com", app_metadata: { provider }, user_metadata: meta, created_at: now };
}
function sessionOf(meta: object = {}, provider = "email") {
  const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600;
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER_ID, aud: "authenticated", role: "authenticated", exp })}.signature`,
    refresh_token: "fake-refresh-token",
    token_type: "bearer",
    expires_in: 24 * 3600,
    expires_at: exp,
    user: userOf(meta, provider),
  };
}

interface Auth {
  calls: { path: string; query: string; body: Record<string, unknown> }[];
  /** Answers per path ("/token"); [status, body]. */
  answers: Record<string, [number, unknown]>;
  holds: Record<string, Promise<void>>;
}

/** Supabase Auth, answered here. */
async function mockAuth(page: Page): Promise<Auth> {
  const auth: Auth = {
    calls: [],
    holds: {},
    answers: { "/token": [200, sessionOf()], "/signup": [200, sessionOf()], "/recover": [200, {}], "/logout": [204, null], "/user": [200, userOf()] },
  };
  await page.route(
    (url) => url.origin === new URL(SUPABASE_URL).origin,
    async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname.replace("/auth/v1", "");
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      let body = {};
      try {
        body = req.postDataJSON() ?? {};
      } catch {
        /* none */
      }
      auth.calls.push({ path, query: url.search, body });
      await auth.holds[path];
      const [status, answer] = auth.answers[path] ?? [404, {}];
      return route.fulfill({ status, contentType: "application/json", headers: CORS, body: answer === null ? "" : JSON.stringify(answer) });
    },
  );
  return auth;
}

/** The first page load of a signed-out phone. */
async function signedOut(page: Page, path = "/", { always = false } = {}) {
  await page.addInitScript(({ key, always }) => {
    try {
      if (!always && sessionStorage.getItem("test-started")) return;
      sessionStorage.setItem("test-started", "1");
      localStorage.removeItem(key);
    } catch {
      /* about:blank */
    }
  }, { key: TOKEN_KEY, always });
  const auth = await mockAuth(page);
  await page.goto(path);
  return auth;
}
async function ready(page: Page) {
  const auth = await signedOut(page);
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect(page.locator("#login-email")).toBeVisible();
  return auth;
}
const email = (page: Page) => page.locator("#login-email");
const password = (page: Page) => page.locator("#login-password");
const fails = (code: string, status = 400): [number, unknown] => [status, { code: status, error_code: code, msg: "English text from the server" }];

async function typeLogin(page: Page, pass = "correct horse") {
  await email(page).fill("ana@example.com");
  await email(page).blur();
  await expect(page.locator("#login-password-wrap")).not.toHaveClass(/is-collapsed/);
  await password(page).fill(pass);
}
async function typeSignup(page: Page) {
  await page.locator('.auth-tab[data-tab="signup"]').click();
  await page.locator("#signup-name").fill("Ana");
  await page.locator("#signup-email").fill("ana@example.com");
  await page.locator("#signup-email").blur();
  await expect(page.locator("#signup-details-wrap")).not.toHaveClass(/is-collapsed/);
  await page.locator("#signup-password").fill("long enough");
  await page.locator("#signup-consent-checkbox").check();
}
const profileWrites = (api: MockApi) => api.writes.filter((w) => w.key === "PUT /targets").map((w) => w.body as Record<string, unknown>);

test.describe("logging in", () => {
  test("a signed-out phone gets the sign-in screen and nothing of the app", async ({ page, api }) => {
    await ready(page);
    await expect(page.locator("#app")).toBeHidden();
    await expect(page.locator("#boot-loader")).toBeHidden();
    await expect(page.locator(".auth-card h1")).toHaveText("Iron Log");
    expect(api.calls.filter((c) => c.startsWith("GET /bootstrap"))).toEqual([]);
  });

  test("the password appears once the email is usable, and stays", async ({ page, api: _api }) => {
    await ready(page);
    await page.waitForTimeout(900); // past the look for a password manager's work
    await expect(page.locator("#login-password-wrap")).toHaveClass(/is-collapsed/);
    await expect(page.locator("#login-password-wrap")).toHaveAttribute("inert", "");
    await email(page).pressSequentially("ana");
    await email(page).blur();
    await expect(page.locator("#login-password-wrap")).toHaveClass(/is-collapsed/);
    await email(page).fill("ana@example.com");
    await expect(page.locator("#login-password-wrap")).not.toHaveClass(/is-collapsed/);
    await expect(password(page)).toHaveAttribute("required", "");
    await email(page).fill("a");
    await email(page).blur();
    await expect(page.locator("#login-password-wrap")).not.toHaveClass(/is-collapsed/);
  });

  test("Enter on the email alone hands over the password field, not an error", async ({ page, api: _api }) => {
    const auth = await ready(page);
    await email(page).fill("ana@example.com");
    await email(page).press("Enter");
    await expect(page.locator("#login-password-wrap")).not.toHaveClass(/is-collapsed/);
    await expect(page.locator("#login-error")).toBeHidden();
    expect(auth.calls.filter((c) => c.path === "/token")).toEqual([]);
  });

  test("the right password opens the app", async ({ page, api: _api }) => {
    const auth = await ready(page);
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect(page.locator("#auth-screen")).toBeHidden();
    const call = auth.calls.find((c) => c.path === "/token");
    expect(call?.body).toMatchObject({ email: "ana@example.com", password: "correct horse" });
  });

  test("no password stays in the page after logging in", async ({ page, api: _api }) => {
    await ready(page);
    await typeLogin(page, "my secret password");
    await page.locator("#login-submit").click();
    await expect(page.locator("#auth-screen")).toBeHidden();
    const typed = () => page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>("input")].map((i) => i.value).filter((v) => v.includes("secret")));
    await expect.poll(typed).toEqual([]);
  });

  test("a wrong password says so in the app's language, and is announced", async ({ page, api: _api }) => {
    const auth = await ready(page);
    auth.answers["/token"] = fails("invalid_credentials");
    await typeLogin(page);
    await page.locator("#login-submit").click();
    const error = page.locator("#login-error");
    await expect(error).toContainText("don't match our records");
    await expect(page.getByRole("alert").filter({ hasText: "don't match" })).toBeVisible();
    await expect(page.locator("#login-submit")).toBeEnabled();
    await expect(page.locator("#auth-ollie")).toHaveAttribute("data-mood", "worried");
    await page.locator('.auth-tab[data-tab="signup"]').click();
    await expect(error).toBeHidden();
  });

  test("an unknown error never shows the server's English", async ({ page, api: _api }) => {
    const auth = await ready(page);
    auth.answers["/token"] = fails("something_new");
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect(page.locator("#login-error")).toHaveText("Something went wrong, try again.");
  });

  test("a second tap while it is asking does not ask twice", async ({ page, api: _api }) => {
    const auth = await ready(page);
    let go = () => {};
    auth.holds["/token"] = new Promise((r) => {
      go = r;
    });
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect(page.locator("#login-submit")).toBeDisabled();
    await password(page).press("Enter");
    go();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    expect(auth.calls.filter((c) => c.path === "/token").length).toBe(1);
  });

  test("a reload with a remembered account never shows the sign-in screen", async ({ page, api: _api }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __seen: boolean };
      new MutationObserver(() => {
        const el = document.getElementById("auth-screen");
        if (el && !el.hidden) w.__seen = true;
      }).observe(document, { subtree: true, childList: true, attributes: true });
    });
    await page.goto("/");
    await expect(page.locator("#view-dashboard")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __seen?: boolean }).__seen)).toBeFalsy();
  });
});

test.describe("staying logged in", () => {
  /** The session kept on the device, as it is some hours later. */
  async function hoursLater(page: Page) {
    await page.addInitScript((key) => {
      try {
        const kept = JSON.parse(localStorage.getItem(key) ?? "null");
        if (!kept || sessionStorage.getItem("aged")) return;
        sessionStorage.setItem("aged", "1");
        localStorage.setItem(key, JSON.stringify({ ...kept, expires_at: Math.floor(Date.now() / 1000) - 60 }));
      } catch {
        /* about:blank */
      }
    }, TOKEN_KEY);
  }

  test("a session that has run out is renewed with its own key, and the app opens", async ({ page, api: _api }) => {
    const auth = await mockAuth(page);
    await hoursLater(page);
    const asked = page.waitForRequest((r) => r.url().includes("/auth/v1/token"));
    await page.goto("/");
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect(page.locator("#auth-screen")).toBeHidden();
    const renewal = auth.calls.filter((c) => c.path === "/token");
    expect(renewal).toMatchObject([{ query: "?grant_type=refresh_token", body: { refresh_token: "fake-refresh-token" } }]);
    // Supabase refuses a request without it.
    expect(await (await asked).headerValue("apikey")).toBe(SUPABASE_ANON_KEY);
    expect(await page.evaluate((key) => Object.keys(JSON.parse(localStorage.getItem(key) ?? "{}")).sort(), TOKEN_KEY)).toEqual(
      ["access_token", "expires_at", "expires_in", "refresh_token", "token_type", "user"],
    );
  });

  test("opened hours later with no connection: the day from last time, not the sign-in screen", async ({ page, api }) => {
    test.setTimeout(60_000);
    const at = new Date().toISOString();
    api.logs = [{ id: "a", food_name: "Toast", calories: 300, protein: 10, carbs: 40, fats: 9, fiber: 3, weight_g: 100, log_date: at.slice(0, 10), logged_at: at, workout_tag: "regular", ingredients: null }] as unknown as MockApi["logs"];
    await openApp(page);
    await expect(page.locator("#log-list")).toContainText("Toast");
    await page.waitForTimeout(1500); // the copy is written once a second

    await hoursLater(page);
    api.down = true;
    // What the phone itself says, until "online" below.
    await page.addInitScript(() => {
      let online = false;
      window.addEventListener("online", () => { online = true; }, { capture: true });
      Object.defineProperty(navigator, "onLine", { get: () => online });
    });
    await page.clock.install();
    await page.reload();
    await page.clock.runFor(1000); // at once, for someone waiting
    await expect(page.locator("#log-list")).toContainText("Toast");
    await expect(page.locator("#auth-screen")).toBeHidden();
    await page.locator("#water-add-btn").click();

    // The library gives up asking after half a minute, and says nobody is
    // signed in. It only could not ask.
    for (let i = 0; i < 12; i++) await page.clock.runFor(5000);
    await expect(page.locator("#log-list")).toContainText("Toast");
    await expect(page.locator("#auth-screen")).toBeHidden();
    expect(api.waterEntries).toEqual([]);

    // Back online, without reopening: the water goes out.
    api.down = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    const sent = async () => {
      await page.clock.runFor(1000);
      return api.waterEntries.length;
    };
    await expect.poll(sent, { timeout: 30_000, intervals: [50] }).toBe(1);
  });

  test("one that Supabase no longer renews leads to the sign-in screen", async ({ page, api: _api }) => {
    const auth = await mockAuth(page);
    auth.answers["/token"] = fails("refresh_token_not_found");
    await hoursLater(page);
    await page.goto("/");
    await expect(page.locator("#login-email")).toBeVisible();
    await expect(page.locator("#app")).toBeHidden();
  });
});

test.describe("a connection that cannot load the sign-in screen", () => {
  test("says so, and Try again works", async ({ page, api: _api }) => {
    await page.route(/mountAuth-.*\.js/, (route) => route.abort());
    await signedOut(page);
    const retry = page.locator("#boot-loader button");
    await expect(retry).toHaveText("Try again");
    await expect(page.locator("#boot-loader")).toContainText("Check your connection");
    await page.unroute(/mountAuth-.*\.js/);
    await retry.click();
    await expect(page.locator("#login-email")).toBeVisible();
    await expect(page.locator("#boot-loader")).toBeHidden();
  });
});

test.describe("signing up", () => {
  test("sends the name, email and password, once the terms are accepted", async ({ page, api: _api }) => {
    const auth = await ready(page);
    await typeSignup(page);
    await page.locator("#signup-consent-checkbox").uncheck();
    await page.locator("#signup-submit").click();
    expect(auth.calls.filter((c) => c.path === "/signup")).toEqual([]);
    await page.locator("#signup-consent-checkbox").check();
    await page.locator("#signup-submit").click();
    await expect(page.locator("#app")).toBeVisible();
    const call = auth.calls.find((c) => c.path === "/signup");
    expect(call?.body).toMatchObject({ email: "ana@example.com", password: "long enough", data: { full_name: "Ana" } });
    expect(decodeURIComponent(call?.query ?? "")).toContain("redirect_to=http://");
  });

  test("the name typed at sign-up becomes the profile's", async ({ page, api }) => {
    api.targets = { ...api.targets, display_name: null };
    const auth = await ready(page);
    auth.answers["/signup"] = [200, sessionOf({ full_name: "Ana" })];
    await typeSignup(page);
    await page.locator("#signup-submit").click();
    await expect.poll(() => profileWrites(api).length).toBeGreaterThan(0);
    const write = profileWrites(api)[0];
    expect(write?.display_name).toBe("Ana");
    // PUT /targets refuses a request without every target in it.
    expect(write).toMatchObject({ daily_calories: 2200, daily_protein: 150, daily_carbs: 240, daily_fats: 70, daily_water_ml: 2500 });
  });

  test("the photo picked at sign-up becomes the profile's", async ({ page, api }) => {
    api.targets = { ...api.targets, display_name: null, avatar_url: null };
    const auth = await ready(page);
    auth.answers["/signup"] = [200, sessionOf({ full_name: "Ana" })];
    await page.locator('.auth-tab[data-tab="signup"]').click();
    const png = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 40;
      c.getContext("2d")?.fillRect(0, 0, 40, 40);
      return c.toDataURL("image/png").split(",")[1] ?? "";
    });
    await page.locator("#avatar-picker-input").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await expect(page.locator("#avatar-picker-img")).toBeVisible();
    await expect(page.locator("#avatar-picker-placeholder")).toBeHidden();
    await typeSignup(page);
    await page.locator("#signup-submit").click();
    await expect.poll(() => String(profileWrites(api)[0]?.avatar_url ?? "")).toContain("data:image/jpeg");
    expect(profileWrites(api)[0]?.daily_calories).toBe(2200);
  });

  test("confirmed by email: the name still arrives at the first log in, once", async ({ page, api }) => {
    api.targets = { ...api.targets, display_name: null };
    const auth = await ready(page);
    auth.answers["/token"] = [200, sessionOf({ full_name: "Ana" })];
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect.poll(() => profileWrites(api)[0]?.display_name).toBe("Ana");
    // Removed in Settings later: it stays removed.
    api.targets = { ...api.targets, display_name: null };
    await page.reload();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(400);
    expect(profileWrites(api).length).toBe(1);
  });

  test("a name already in the profile is left alone", async ({ page, api }) => {
    const auth = await ready(page);
    auth.answers["/token"] = [200, sessionOf({ full_name: "Ana" })];
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.waitForTimeout(400);
    expect(profileWrites(api)).toEqual([]);
  });

  test("an account to confirm by email says so", async ({ page, api: _api }) => {
    const auth = await ready(page);
    auth.answers["/signup"] = [200, userOf()];
    await typeSignup(page);
    await page.locator("#signup-submit").click();
    await expect(page.locator("#signup-error")).toContainText("check your email");
    await expect(page.locator("#signup-submit")).toBeEnabled();
    await expect(page.locator("#app")).toBeHidden();
  });

  test("a taken email says so", async ({ page, api: _api }) => {
    const auth = await ready(page);
    auth.answers["/signup"] = fails("user_already_exists", 422);
    await typeSignup(page);
    await page.locator("#signup-submit").click();
    await expect(page.locator("#signup-error")).toContainText("already exists");
  });

  test("a name longer than a profile can hold cannot be typed", async ({ page, api: _api }) => {
    await ready(page);
    await page.locator('.auth-tab[data-tab="signup"]').click();
    await page.locator("#signup-name").pressSequentially("x".repeat(50), { delay: 0 });
    expect((await page.locator("#signup-name").inputValue()).length).toBe(40);
  });

  test("the terms open from the checkbox without ticking it", async ({ page, api: _api }) => {
    await ready(page);
    await typeSignup(page);
    await page.locator("#signup-consent-checkbox").uncheck();
    await page.locator("#signup-consent-terms-link").click();
    await expect(page.locator(".sheet-overlay:visible")).toBeVisible();
    await expect(page.locator("#signup-consent-checkbox")).not.toBeChecked();
  });

  test("only the face on screen can be reached", async ({ page, api: _api }) => {
    await ready(page);
    const front = page.locator(".auth-face-front");
    const back = page.locator(".auth-face-back");
    await expect(back).toHaveAttribute("inert", "");
    await page.locator('.auth-tab[data-tab="signup"]').click();
    await expect(front).toHaveAttribute("inert", "");
    await expect(back).not.toHaveAttribute("inert", "");
    const h = () => page.evaluate(() => [document.getElementById("auth-flip-viewport")?.style.height, `${document.querySelector(".auth-face-back")?.scrollHeight}px`]);
    await expect.poll(async () => { const [a, b] = await h(); return a === b; }).toBe(true);
  });
});

test.describe("a forgotten password", () => {
  test("asks for a link, without saying whether the account exists", async ({ page, api: _api }) => {
    const auth = await ready(page);
    await email(page).fill("ana@example.com");
    await email(page).blur();
    await page.locator("#forgot-password-link").click();
    await expect(page.locator("#login-submit")).toHaveText("Send reset link");
    await expect(page.locator("#login-password-wrap")).toHaveClass(/is-collapsed/);
    await page.locator("#login-submit").click();
    await expect(page.locator("#login-error")).toContainText("If that email has an account");
    const call = auth.calls.find((c) => c.path === "/recover");
    expect(call?.body).toMatchObject({ email: "ana@example.com" });
    await page.locator('.auth-tab[data-tab="login"]').click();
    await expect(page.locator("#login-password-wrap")).not.toHaveClass(/is-collapsed/);
    await expect(page.locator("#login-submit")).toHaveText("Log in");
  });

  test("the button keeps its name when the language changes", async ({ page, api: _api }) => {
    await ready(page);
    await page.locator("#forgot-password-link").click();
    await page.locator("#auth-lang-switcher").click();
    await expect(page.locator("#login-submit")).toHaveText("Trimite linkul de resetare");
  });

  const hash = () => {
    const s = sessionOf();
    return `/#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=86400&refresh_token=r&token_type=bearer&type=recovery`;
  };

  test("the link asks for the new password, and nothing else", async ({ page, api: _api }) => {
    const auth = await signedOut(page, hash());
    await expect(page.locator("#new-password-form")).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.locator("#new-password-form")).toBeVisible();
    await expect(page.locator("#app")).toBeHidden();
    await expect(page.locator("#google-auth-btn")).toBeHidden();
    await expect(page.locator("#login-email")).toBeHidden();
    await page.locator("#new-password-input").fill("a brand new one");
    await page.locator("#new-password-submit").click();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect(page.locator("#auth-screen")).toBeHidden();
    expect(auth.calls.find((c) => c.body.password)?.body).toMatchObject({ password: "a brand new one" });
    expect(await page.evaluate(() => [...document.querySelectorAll("input")].some((i) => i.value.includes("brand new")))).toBe(false);
  });

  test("coming back to the tab does not skip the new password", async ({ page, api: _api }) => {
    await signedOut(page, hash());
    await expect(page.locator("#new-password-form")).toBeVisible();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(500);
    await expect(page.locator("#new-password-form")).toBeVisible();
    await expect(page.locator("#app")).toBeHidden();
  });

  test("the app's data is not loaded before the new password is set", async ({ page, api }) => {
    await signedOut(page, hash());
    await expect(page.locator("#new-password-form")).toBeVisible();
    await page.waitForTimeout(500);
    expect(api.calls).not.toContain("GET /bootstrap");
  });

  test("a refused new password says why", async ({ page, api: _api }) => {
    const auth = await signedOut(page, hash());
    await expect(page.locator("#new-password-form")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator("#new-password-form")).toBeVisible();
    auth.answers["/user"] = fails("same_password", 422);
    await page.locator("#new-password-input").fill("the old one again");
    await page.locator("#new-password-submit").click();
    await expect(page.locator("#new-password-error")).toContainText("needs to be different");
    await expect(page.locator("#new-password-submit")).toBeEnabled();
  });

  test("an expired link says so", async ({ page, api: _api }) => {
    await signedOut(page, "/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(page.locator("#login-error")).toContainText("expired");
  });
});

test.describe("Google", () => {
  test("goes to Google, and a press can be repeated after coming back", async ({ page, api: _api }) => {
    await ready(page);
    let asked = "";
    await page.route(/\/auth\/v1\/authorize/, (route) => {
      asked = route.request().url();
      return route.fulfill({ status: 204 });
    });
    await page.locator("#google-auth-btn").click();
    await expect.poll(() => asked).toContain("provider=google");
    // Back from Google's page, out of the browser's back/forward cache.
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(page.locator("#google-auth-btn")).toBeEnabled();
  });

  test("a Google account's name and photo fill an empty profile, once", async ({ page, api }) => {
    api.targets = { ...api.targets, display_name: null, avatar_url: null };
    const auth = await ready(page);
    auth.answers["/token"] = [200, sessionOf({ full_name: "Ana Pop", avatar_url: "https://lh3.googleusercontent.com/a" }, "google")];
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect.poll(() => profileWrites(api)[0]).toMatchObject({ display_name: "Ana Pop", avatar_url: "https://lh3.googleusercontent.com/a", daily_calories: 2200 });
  });
});

test.describe("signing out", () => {
  async function logOut(page: Page) {
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#logout-btn")).toBeVisible();
    await page.locator("#logout-btn").evaluate((button: HTMLElement) => button.click());
  }

  test("shows a fresh sign-in screen", async ({ page, api: _api }) => {
    await ready(page);
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await logOut(page);
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(page.locator("#app")).toBeHidden();
    await expect(email(page)).toHaveValue("");
    await expect(page.locator("#login-password-wrap")).toHaveClass(/is-collapsed/);
    await expect(page.locator("#login-submit")).toBeEnabled();
  });

  test("leaves the account signed in on the person's other devices", async ({ page, api: _api }) => {
    const auth = await ready(page);
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await logOut(page);
    await expect(page.locator("#auth-screen")).toBeVisible();
    // Supabase's own default, "global", ends every session of the account.
    expect(auth.calls.filter((c) => c.path === "/logout").map((c) => c.query)).toEqual(["?scope=local"]);
  });

  test("works with no connection", async ({ page, api: _api }) => {
    await mockAuth(page);
    await page.goto("/");
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#logout-btn")).toBeVisible();
    await page.waitForFunction(() => performance.getEntriesByType("resource").some((r) => r.name.includes("mountAuth")), null, { timeout: 20_000 });
    await page.context().setOffline(true);
    await page.locator("#logout-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#login-email")).toBeVisible({ timeout: 20_000 });
  });

  test("right after logging in, the sign-in screen stays", async ({ page, api: _api }) => {
    await ready(page);
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await page.waitForFunction(() => document.getElementById("auth-screen")?.classList.contains("is-exiting"));
    await page.evaluate(
      (key) => (window as unknown as { __signOut?: () => void }).__signOut?.() ?? new BroadcastChannel(key).postMessage({ event: "SIGNED_OUT", session: null }),
      TOKEN_KEY,
    );
    await expect(page.locator("#app")).toBeHidden();
    await page.waitForTimeout(600);
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(page.locator("#login-email")).toBeVisible();
  });
});

test.describe("the room", () => {
  test("the cord switches the theme, and the hint goes for good", async ({ page, api: _api }) => {
    await signedOut(page, "/", { always: true });
    const lamp = page.locator("#lamp-toggle");
    await expect(lamp).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#lamp-hint")).toBeVisible();
    await lamp.click();
    await expect(lamp).toHaveAttribute("aria-pressed", "true");
    await expect(lamp).toHaveAttribute("data-lamp-state", "on");
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
    await expect(page.locator("#lamp-hint")).toBeHidden();
    await page.reload();
    await expect(lamp).toHaveAttribute("data-lamp-state", "on");
    await expect(page.locator("#lamp-hint")).toBeHidden();
  });

  test("the flag switches the language, everywhere on the screen", async ({ page, api: _api }) => {
    await ready(page);
    const flag = page.locator("#auth-lang-flag");
    await expect(flag).toHaveText("🇺🇸");
    await page.locator("#auth-lang-switcher").click();
    await expect(flag).toHaveText("🇷🇴");
    await expect(page.locator("#login-submit")).toHaveText("Autentificare");
    await expect(page.locator('label[for="login-email"]')).toHaveText("Email");
    await expect(page.locator("#forgot-password-link")).toHaveText("Ai uitat parola?");
    await page.waitForTimeout(500);
    await page.locator("#auth-lang-switcher").click();
    await expect(flag).toHaveText("🇺🇸");
    await expect(page.locator("#login-submit")).toHaveText("Log in");
  });

  test("Ollie looks away from a password, and answers a poke", async ({ page, api: _api }) => {
    await ready(page);
    await typeLogin(page);
    await password(page).focus();
    const ollie = page.locator("#auth-ollie");
    await expect(ollie).toHaveClass(/is-hiding/);
    await expect(page.locator("#auth-ollie-bubble-text")).toHaveText("Not looking, promise.");
    await password(page).blur();
    await expect(ollie).not.toHaveClass(/is-hiding/);
    await page.locator(".auth-ollie-svg").dispatchEvent("pointerdown");
    await expect(page.locator("#auth-ollie-bubble-text")).toHaveText(/^(Hi!|Hey\. Nice to meet you\.|That tickles, a bit\.)$/);
  });

  test("the greeting does not talk over a password already in use", async ({ page, api: _api }) => {
    await ready(page);
    // The long opening, as on a first visit: the greeting is over a second away.
    await page.evaluate(() => {
      localStorage.removeItem("ironlog_auth_intro_seen");
    });
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#logout-btn")).toBeVisible();
    await page.locator("#logout-btn").evaluate((button: HTMLElement) => button.click());
    const screen = page.locator("#auth-screen");
    await expect(screen).toHaveClass(/has-intro/);
    await expect(screen).not.toHaveClass(/intro-done/);
    // Filled with no tap and no key, as a password manager does it: nothing
    // ends the opening early, so the greeting is still on its way.
    await typeLogin(page);
    await password(page).focus();
    await expect(page.locator("#auth-ollie")).toHaveClass(/is-hiding/);
    await expect(screen).toHaveClass(/intro-done/);
    await expect(page.locator("#auth-ollie-bubble-text")).toHaveText("Not looking, promise.");
  });

  test("the opening plays, and the first touch ends it", async ({ page, api: _api }) => {
    await ready(page);
    const screen = page.locator("#auth-screen");
    await expect(screen).toHaveClass(/has-intro/);
    await expect(screen).toHaveClass(/is-fast/);
    // The long one, as on a first visit, so it is still going when touched.
    await page.evaluate(() => {
      localStorage.removeItem("ironlog_auth_intro_seen");
    });
    await typeLogin(page);
    await page.locator("#login-submit").click();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#logout-btn")).toBeVisible();
    await page.locator("#logout-btn").evaluate((button: HTMLElement) => button.click());
    await expect(screen).toBeVisible();
    await expect(screen).not.toHaveClass(/is-fast|intro-done/);
    // The press itself moves nothing, or the button would leave the finger.
    await screen.dispatchEvent("pointerdown");
    expect(await screen.getAttribute("class")).not.toContain("intro-done");
    await screen.dispatchEvent("click");
    expect(await screen.getAttribute("class")).toContain("intro-done");
  });

  test("the field in use shrinks Ollie out of the way", async ({ page, api: _api }) => {
    await ready(page);
    await email(page).focus();
    await expect(page.locator("#auth-screen")).toHaveAttribute("data-focused", "1");
    await email(page).blur();
    await expect(page.locator("#auth-screen")).not.toHaveAttribute("data-focused", "1");
  });
});

test("a photo shared to a signed-out app is there after signing in, and gone after signing out", async ({ page, api: _api }) => {
  const putPhoto = () =>
    page.evaluate(async () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
      const photo = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
      await (await caches.open("ironlog-shared-v1")).put("/shared-photo", new Response(photo, { headers: { "Content-Type": "image/png" } }));
    });
  await signedOut(page, "/privacy.html", { always: true });
  await putPhoto();
  await page.goto("/index.html?view=shared_photo");
  await typeLogin(page);
  await password(page).press("Enter");
  await expect(page.locator("#scan-sheet img[src^='blob:']").first()).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.locator("#scan-sheet")).toBeHidden();
  await putPhoto();
  await page.locator("#settings-btn").click();
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect.poll(() => page.evaluate(() => caches.has("ironlog-shared-v1"))).toBe(false);
});
