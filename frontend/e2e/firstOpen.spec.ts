// The first open (UPGRADE_PLAN.md 6.5): nothing goes ahead of the home screen,
// and nothing comes from a server that is not ours to ask.
import type { Page } from "@playwright/test";
import { API_BASE_URL, SUPABASE_URL } from "../src/config";
import { expect, openApp, test } from "./fixtures";
import { food } from "./progressWeek";

const OURS = new Set([new URL(API_BASE_URL).host, new URL(SUPABASE_URL).host, "localhost:4173"]);

/** Every file asked for, in order, and which were before the ring was there. */
async function watch(page: Page) {
  const asked: string[] = [];
  let early = -1;
  page.on("request", (r) => {
    if (r.url().startsWith("http")) asked.push(r.url());
  });
  await page.exposeFunction("__ringIsUp", () => {
    if (early < 0) early = asked.length;
  });
  await page.addInitScript(() => {
    const seen = new MutationObserver(() => {
      if (!document.querySelector("#hero-root .ring-wrap")) return;
      seen.disconnect();
      (window as unknown as { __ringIsUp(): void }).__ringIsUp();
    });
    seen.observe(document, { childList: true, subtree: true });
  });
  return { asked, before: () => asked.slice(0, early < 0 ? 0 : early) };
}
const OTHER_SCREENS = /\/assets\/(progress|discover|pantry|coachSheet|words-|mountLog|mountTools|ollie_model)|jsdelivr/;

test("the ring waits for nothing but its own files; the rest follows by itself", async ({ page, api: _api }) => {
  // Everything takes a while, as on a phone line: the order shows.
  await page.route(/\/assets\//, async (route) => {
    await new Promise((r) => setTimeout(r, 60));
    await route.fallback();
  });
  const { asked, before } = await watch(page);
  await openApp(page);
  await expect(page.locator("#hero-root .ring-wrap")).toBeVisible();
  expect(before().length).toBeGreaterThan(10);
  expect(before().filter((url) => OTHER_SCREENS.test(url))).toEqual([]);
  for (const later of [/\/assets\/mountLog/, /\/assets\/progress-/, /\/assets\/discover-/, /\/assets\/coachSheet/, /ollie_model\.glb/]) {
    await expect.poll(() => asked.some((url) => later.test(url)), { message: String(later), timeout: 15_000 }).toBe(true);
  }
});

test("React, the home screen and the fonts are named in the page itself, and asked for once", async ({ page, api: _api }) => {
  const { asked } = await watch(page);
  await openApp(page);
  const named = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>("head > link[rel=modulepreload], head > link[rel=preload]")].map((l) => l.href),
  );
  const names = named.map((href) => href.split("/").pop() ?? "");
  for (const needed of [/^jsx-runtime-/, /^mountShell-/, /^JournalList-/, /^auth-/, /^inter-latin-.*woff2/, /^spacegrotesk-latin-.*woff2/, /^jetbrainsmono-latin-.*woff2/]) {
    expect(names.some((name) => needed.test(name)), String(needed)).toBe(true);
  }
  await page.waitForTimeout(500);
  const files = asked.filter((url) => url.includes("/assets/"));
  expect(files.filter((url, i) => files.indexOf(url) !== i)).toEqual([]);
});

test("no other server is asked for anything until Ollie's model is", async ({ page, api: _api }) => {
  await page.route(/cdn\.jsdelivr\.net/, (route) => route.abort());
  const { asked } = await watch(page);
  await openApp(page);
  await page.waitForTimeout(4000);
  const strangers = [...new Set(asked.map((url) => new URL(url).host))].filter((host) => !OURS.has(host));
  expect(strangers.filter((host) => host !== "cdn.jsdelivr.net")).toEqual([]);
  expect(asked.filter((url) => url.includes("jsdelivr") && !url.includes("model-viewer"))).toEqual([]);
});

test("Romanian needs one file per font; another alphabet's letters bring theirs", async ({ page, api }) => {
  await page.addInitScript(() => localStorage.setItem("ironlog_lang", "ro"));
  api.logs = [food("Brânză țărănească și șuncă", 0, 200, 10, 5, 12, 0)];
  const { asked } = await watch(page);
  await openApp(page);
  await expect(page.locator("#journal-root")).toContainText("șuncă");
  await page.evaluate(() => document.fonts.ready);
  const fonts = () => asked.filter((url) => url.endsWith(".woff2")).map((url) => (url.split("/").pop() ?? "").replace(/-[\w-]{8}\.woff2$/, "")).sort();
  expect(fonts()).toEqual(["inter-latin", "jetbrainsmono-latin", "spacegrotesk-latin"]);
  // Every Romanian letter is in that file, at every font: one that was not
  // would send the browser for the other.
  await page.locator("#journal-root").evaluate((e) => {
    for (const font of ["Inter", "Space Grotesk", "JetBrains Mono"]) {
      const p = document.createElement("p");
      p.style.fontFamily = `"${font}"`;
      p.textContent = "ăâîșțĂÂÎȘȚ „bună” 1.234 kcal";
      e.append(p);
    }
  });
  await page.waitForTimeout(700);
  expect(fonts()).toEqual(["inter-latin", "jetbrainsmono-latin", "spacegrotesk-latin"]);

  await page.locator("#journal-root").evaluate((e) => {
    const p = document.createElement("p");
    p.textContent = "Kiełbasa";
    e.append(p);
  });
  await expect.poll(fonts).toContain("inter-ext");
});

for (const [line, connection] of [
  ["a slow line", { effectiveType: "3g" }],
  ["a line that saves data", { effectiveType: "4g", saveData: true }],
] as const) {
  test(`on ${line} his model waits until he is asked for`, async ({ page, api: _api }) => {
    await page.addInitScript((c) => Object.defineProperty(navigator, "connection", { value: c, configurable: true }), connection);
    await page.route(/cdn\.jsdelivr\.net/, (route) => route.abort());
    const { asked } = await watch(page);
    await openApp(page);
    await expect.poll(() => asked.some((url) => /coachSheet/.test(url)), { timeout: 10_000 }).toBe(true);
    await page.waitForTimeout(1500);
    expect(asked.filter((url) => /ollie_model|model-viewer/.test(url))).toEqual([]);
    await page.locator("#ai-coach-btn").click();
    await expect.poll(() => asked.some((url) => /model-viewer/.test(url))).toBe(true);
  });
}
