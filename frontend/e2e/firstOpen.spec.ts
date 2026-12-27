// The first open: nothing goes ahead of the home screen,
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
// The words of the language in use do come first; no others.
const OTHER_SCREENS = /\/assets\/(progress|discover|pantry|coachSheet|words-(?!en-)|mountLog|mountTools|ollie-)|jsdelivr/;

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
  for (const later of [/\/assets\/mountLog/, /\/assets\/progress-/, /\/assets\/discover-/, /\/assets\/coachSheet/, /ollie-.{8}\.glb/]) {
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
  for (const needed of [/^client-/, /^mountShell-/, /^JournalList-/, /^auth-/, /^inter-latin-.*woff2/, /^spacegrotesk-latin-.*woff2/, /^jetbrainsmono-latin-.*woff2/]) {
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
    expect(asked.filter((url) => /\.glb|model-viewer/.test(url))).toEqual([]);
    await page.locator("#status-banner").click();
    await expect.poll(() => asked.some((url) => /model-viewer/.test(url))).toBe(true);
  });
}

// ---------------------------------------------------------------------------
// The other screens' styles: css/screens.css, after the home screen
// ---------------------------------------------------------------------------
const SCREENS = /\/assets\/screens-[\w-]+\.css/;

/** Every property of everything on the page now, kept on the page; the second
 *  call says what is no longer the same. */
const looks = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    for (const a of document.getAnimations()) {
      try {
        a.finish();
      } catch {
        a.cancel(); // endless
      }
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const w = window as unknown as { __looks?: Map<Element, string> };
    // (An entrance that has played gives its class back; that is no change of looks.)
    const names = [...getComputedStyle(document.body)].filter((n) => !n.startsWith("animation")).sort();
    const now = new Map<Element, string>();
    for (const el of document.querySelectorAll("body, body *")) {
      if (!el.getClientRects().length) continue;
      const parts = el instanceof SVGElement ? [undefined] : [undefined, "::before", "::after"];
      now.set(el, parts.map((part) => { const cs = getComputedStyle(el, part); return names.map((n) => `${n}:${cs.getPropertyValue(n)}`).join("\n"); }).join("\n"));
    }
    const before = w.__looks;
    w.__looks = now;
    const changed: string[] = [];
    for (const [el, was] of before ?? []) {
      const is = now.get(el)?.split("\n");
      const i = is ? was.split("\n").findIndex((v, n) => v !== is[n]) : -1;
      if (is && i >= 0) changed.push(`${el.tagName}#${el.id}.${el.getAttribute("class")}: ${was.split("\n")[i]} -> ${is[i]}`);
    }
    return { count: now.size, changed };
  });

for (const theme of ["dark", "light", "amoled"]) {
  test.describe(`${theme}: the home screen`, () => {
    test.use({ contextOptions: { reducedMotion: "reduce" } });
    test("is complete without the other screens' styles, and nothing on it moves when they arrive", async ({ page, api }) => {
      await page.addInitScript((t) => localStorage.setItem("ironlog_theme", t), theme);
      api.logs = [food("Oatmeal", 0, 400, 15, 60, 9, 8), food("Chicken and rice", 0, 600, 50, 60, 12, 4)];
      let release = () => {};
      const held = new Promise<void>((r) => (release = r));
      let asked = false;
      await page.route(SCREENS, async (route) => {
        asked = true;
        await held;
        await route.fallback();
      });
      await openApp(page);
      await expect(page.locator("#journal-root li").first()).toBeVisible();
      await page.locator("#fab-add").click();
      await expect(page.locator("#opt-manual")).toBeVisible();
      await page.mouse.move(0, 0); // the menu slides up under it, and what it is over changes colour
      await expect.poll(() => asked).toBe(true);
      await page.waitForTimeout(600);
      expect((await looks(page)).count).toBeGreaterThan(200);
      release();
      await expect.poll(() => page.evaluate(() => [...document.styleSheets].filter((s) => s.href?.includes("/screens-")).length)).toBe(1);
      await page.waitForTimeout(300);
      expect((await looks(page)).changed).toEqual([]);
    });
  });
}

test("the other screens' styles come after the home screen's and before the onboarding's", async ({ page, api }) => {
  api.targets.onboarding_completed_at = null;
  api.targets.days_logged = 0;
  await page.goto("/");
  await expect(page.locator(".ob")).toBeVisible();
  const sheets = () => page.evaluate(() => [...document.styleSheets].map((s) => (s.href ?? "").split("/").pop() ?? "").filter((n) => n.endsWith(".css")));
  const names = await sheets();
  expect(names.findIndex((n) => n.startsWith("screens-"))).toBe(1);
  expect(names.filter((n) => n.startsWith("screens-"))).toHaveLength(1);
});

test("a screen whose styles did not download says so, and opens on the next tap", async ({ page, api: _api }) => {
  let fail = true;
  await page.route(SCREENS, (route) => (fail ? route.abort() : route.fallback()));
  await openApp(page);
  await page.locator("#settings-btn").click();
  await expect(page.locator("#toast")).toContainText("Could not open this");
  await expect(page.locator("#settings-sheet")).toBeHidden();
  fail = false;
  await page.locator("#settings-btn").click();
  await expect(page.locator("#settings-sheet")).toBeVisible();
  expect(await page.evaluate(() => [...document.styleSheets].filter((s) => s.href?.includes("/screens-")).length)).toBe(1);
});
