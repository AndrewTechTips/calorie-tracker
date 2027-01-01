// Ollie's wardrobe: how it is reached, dressing him, what is locked, and that
// he is dressed everywhere. The 3D model is not loaded here except in one test
// (coachChat.spec.ts says why); what he wears is read from his 2D drawings.
import type { Page } from "@playwright/test";
import { expect, OPENINGS, type MockApi, openApp, test, USER_ID, workoutSession } from "./fixtures";

const panel = (page: Page) => page.locator("#ollie-wardrobe");
const thing = (page: Page, id: string) => page.locator(`.wardrobe-thing[data-thing="${id}"]`);
/** The things of that tab. */
const turnTo = (page: Page, tab: "head" | "body" | "hand") => page.locator(`.wardrobe-tabs button[data-tab="${tab}"]`).click();
const says = (page: Page) => page.locator("#ollie-speech-bubble-text");
const about = (page: Page) => page.locator("#ollie-wardrobe-about");
const hanger = (page: Page) => page.locator("#ollie-wardrobe-btn");
/** What the Ollie of the home screen has on. */
const wearing = (page: Page) =>
  page.locator("#ollie-home use[href^='#wear-']").evaluateAll((uses) => uses.map((use) => use.getAttribute("href")?.slice(6)));
const sent = (api: MockApi) => api.writes.filter((w) => w.key === "PUT /pet/wardrobe").map((w) => w.body);
/** And the presents of the seasons, or these tests would go another way in
 *  winter and in summer: every list sent has them too. */
const has = (api: MockApi, owned: string[], worn = {}) => {
  api.pet = { ...api.pet, owned: [...owned, "santa", "beanie", "duck"], worn };
};
const meals = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `m${i}`, name: `Meal ${i}`, type: "meal", servings: 1, calories: 300, protein: 10, carbs: 30, fats: 5, weight_g: 100, created_at: new Date().toISOString() })) as unknown as MockApi["savedMeals"];

async function openWardrobe(page: Page) {
  await page.locator("#status-banner").click();
  await expect(page.locator("#ai-coach-sheet")).toBeVisible({ timeout: 10_000 });
  // With something new in it, it opens by itself.
  if ((await hanger(page).getAttribute("aria-expanded")) !== "true") await hanger(page).click();
  await expect(panel(page)).toBeVisible();
}

test.beforeEach(async ({ page }, info) => {
  if (!info.title.includes("in 3D")) await page.route("**/ollie-*.glb", (route) => route.abort());
});

test("a thing goes on with a tap and off with another, one in each place, and is still on next time", async ({ page, api }) => {
  has(api, ["flower", "chef", "cape"]);
  await openApp(page);
  await openWardrobe(page);
  await expect(about(page)).toContainText("He has 6 of 18.");
  await expect(page.locator(".ollie-bottom-dock")).toBeHidden();
  await thing(page, "flower").click();
  await expect(thing(page, "flower")).toHaveAttribute("aria-pressed", "true");
  await expect(says(page)).toHaveText("For me? I'm never taking it off.");
  await expect(about(page)).toContainText("First Hello");
  await turnTo(page, "body");
  await thing(page, "cape").click();
  await turnTo(page, "head");
  await thing(page, "chef").click();
  await expect(thing(page, "flower")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => sent(api).at(-1)).toEqual({ owned: ["flower", "chef", "santa", "beanie", "cape", "duck"], worn: { head: "chef", body: "cape" } });
  await thing(page, "chef").click();
  await expect.poll(() => sent(api).at(-1)).toEqual({ owned: ["flower", "chef", "santa", "beanie", "cape", "duck"], worn: { head: null, body: "cape" } });
  await page.locator("#ollie-wardrobe-done").click();
  await expect(panel(page)).toBeHidden();
  await expect(page.locator("#ai-coach-suggestions")).toBeVisible();
  expect(await wearing(page)).toEqual(["cape", "cape-collar"]);
  await page.reload();
  await expect.poll(() => wearing(page)).toEqual(["cape", "cape-collar"]);
});

test("what is locked can be tried on, says how it is earned, and comes off with the wardrobe", async ({ page, api }) => {
  has(api, ["flower"], { head: "flower" });
  api.savedMeals = meals(3);
  await openApp(page);
  await openWardrobe(page);
  await expect(thing(page, "chef")).toHaveAccessibleName("Chef's hat, not his yet");
  await thing(page, "chef").click();
  await expect(says(page)).toHaveText("Just trying it on. Does it suit me?");
  await expect(about(page)).toContainText("3 / 5");
  await expect(thing(page, "chef")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#ollie-wardrobe-done").click();
  expect(await wearing(page)).toEqual(["flower"]);
  await hanger(page).click();
  await expect(thing(page, "flower")).toHaveAttribute("aria-pressed", "true");
  await expect(thing(page, "chef")).toHaveAttribute("aria-pressed", "false");
  expect(sent(api)).toEqual([]);
});

test("a badge brings him something: he says so on the home screen, and a tap opens the wardrobe at it", async ({ page, api }) => {
  has(api, ["flower"]);
  api.savedMeals = meals(5);
  api.sessions = [workoutSession("a", 1, [["Bench Press", "Chest"]])];
  await openApp(page);
  await expect(page.locator(".oh-gift")).toBeVisible();
  await expect(page.locator("#ollie-aside")).toHaveText("I got 2 presents! Tap me to open them.", { timeout: 10_000 });
  await expect.poll(() => sent(api).at(-1)).toMatchObject({ owned: ["flower", "chef", "santa", "beanie", "duck", "dumbbell"] });
  await page.locator("#status-banner").click();
  await expect(panel(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".is-wrapped")).toHaveCount(1);
  await expect(about(page)).toHaveText("Presents for Ollie! Tap them to open them.");
  await expect(thing(page, "chef")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".wardrobe-tabs button", { has: page.getByRole("img", { name: "something new" }) })).toHaveText(["Head", "Hand"]);
  // What is in it is not told, until it is opened: then he has it on.
  await expect(thing(page, "chef")).toHaveAccessibleName("A present: open it");
  await thing(page, "chef").click();
  await expect(thing(page, "chef")).toHaveAccessibleName("Chef's hat");
  await expect(thing(page, "chef")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".is-wrapped")).toHaveCount(0);
  await expect.poll(() => sent(api).at(-1)).toMatchObject({ worn: { head: "chef" } });
  await turnTo(page, "hand");
  await expect(thing(page, "dumbbell")).toHaveClass(/is-wrapped/);
  await page.locator(".ollie-3d-close").click();
  // Seen: no longer news, here or after a reload.
  await expect(page.locator(".oh-gift")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#ollie-home")).toBeVisible();
  await expect(page.locator(".oh-gift")).toHaveCount(0);
  // The one left closed waits in its box.
  await openWardrobe(page);
  await turnTo(page, "hand");
  await expect(thing(page, "dumbbell")).toHaveClass(/is-wrapped/);
});

test("the back button leaves the wardrobe first, then Ollie", async ({ page, api: _api }) => {
  await openApp(page);
  await openWardrobe(page);
  await page.goBack();
  await expect(panel(page)).toBeHidden();
  await expect(page.locator("#ai-coach-sheet")).toBeVisible();
  await page.waitForTimeout(1100);
  await page.goBack();
  await expect(page.locator("#ai-coach-sheet")).toBeHidden();
});

test("closed with Ollie, it is his questions again the next time", async ({ page, api: _api }) => {
  await openApp(page);
  await openWardrobe(page);
  await page.locator(".ollie-3d-close").click();
  await page.locator("#status-banner").click();
  await expect(page.locator("#ai-coach-suggestions")).toBeVisible();
  await expect(panel(page)).toBeHidden();
});

test("a badge says what he gets, and once earned dresses him from there", async ({ page, api }) => {
  has(api, ["flower"]);
  await openApp(page);
  await page.locator('.nav-btn[data-view="progress"]').click();
  const open = (key: string) => page.locator(`.milestone-badge[data-key="${key}"]`).evaluate((badge: HTMLElement) => badge.click());
  await expect(page.locator('.milestone-badge[data-key="streak30"]')).toBeAttached({ timeout: 10_000 });
  await open("streak30");
  await expect(page.locator("#milestone-gift")).toHaveText("Ollie gets: Crown");
  await expect(page.locator(".milestone-gift-dress")).toHaveCount(0);
  await page.locator("#milestone-detail-sheet .sheet-close").click();
  await expect(page.locator("#milestone-detail-sheet")).toBeHidden();
  api.savedMeals = meals(5);
  await page.evaluate((id) => localStorage.setItem(`ollieTapCount:${id}`, "1"), USER_ID);
  await page.reload();
  await page.locator('.nav-btn[data-view="progress"]').click();
  await expect(page.locator('.milestone-badge[data-key="mealPrepper"]')).toBeAttached({ timeout: 10_000 });
  await open("mealPrepper");
  await page.locator(".milestone-gift-dress").click();
  await expect(page.locator("#milestone-detail-sheet")).toBeHidden();
  await expect(panel(page)).toBeVisible({ timeout: 10_000 });
});

test("days of water, and five measurements, bring him something too", async ({ page, api }) => {
  has(api, []);
  const today = new Date();
  api.trends = {
    ...api.trends,
    days: Array.from({ length: 7 }, (_, i) => {
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i);
      const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
      return { date, calories: 0, protein: 0, carbs: 0, fats: 0, water_ml: i > 2 ? 2600 : 0, weight_kg: null, adherent: false };
    }),
  } as unknown as MockApi["trends"];
  api.measurements = Array.from({ length: 5 }, (_, i) => ({ id: `w${i}`, name: "Waist", value_cm: 80, logged_at: `2026-12-0${i + 1}`, created_at: "2026-12-05T08:00:00Z" })) as unknown as MockApi["measurements"];
  await openApp(page);
  // Worked out from the Progress tab's data, with nobody opening it.
  await expect.poll(() => sent(api).at(-1), { timeout: 15_000 }).toMatchObject({ owned: ["santa", "beanie", "sunglasses", "glasses", "duck"] });
});

test("a change the server refused is kept, and sent the next time", async ({ page, api }) => {
  has(api, ["flower"]);
  api.failWith.set("PUT /pet/wardrobe", { status: 503, detail: "Later" });
  await openApp(page);
  await openWardrobe(page);
  const refused = page.waitForResponse((answer) => answer.url().endsWith("/pet/wardrobe") && answer.request().method() === "PUT");
  await thing(page, "flower").click();
  await refused;
  api.failWith.delete("PUT /pet/wardrobe");
  await page.reload();
  await expect.poll(() => sent(api)).toEqual([{ owned: ["flower", "santa", "beanie", "duck"], worn: { head: "flower" } }]);
  expect(await wearing(page)).toEqual(["flower"]);
});

test("a server that has nowhere to keep it: he is dressed all the same", async ({ page, api }) => {
  api.pet = { hearts: 4, mood: "happy", max_hearts: 4, owned: null, worn: null };
  api.savedMeals = meals(5);
  await openApp(page);
  await openWardrobe(page);
  await thing(page, "chef").click();
  await page.reload();
  await expect.poll(() => wearing(page)).toEqual(["chef"]);
  expect(sent(api)).toEqual([]);
});

test("signed out, the clothes of the last account are gone", async ({ page, api }) => {
  has(api, ["cape"], { body: "cape" });
  await openApp(page);
  await expect.poll(() => wearing(page)).toEqual(["cape", "cape-collar"]);
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  expect(await wearing(page)).toEqual([]);
});

for (const [lang, width, height] of [["ro", 412, 915], ["en", 360, 640], ["ro", 320, 568], ["ro", 280, 653], ["ro", 740, 360], ["en", 915, 412], ["ro", 1280, 800]] as const)
  test.describe(`${lang} at ${width}x${height}`, () => {
    test.use({ lang, viewport: { width, height } });
    test("nothing is cut, everything is on the screen and big enough to tap", async ({ page, api }) => {
      has(api, ["flower"]);
      await openApp(page);
      await openWardrobe(page);
      const names = page.locator(".wardrobe-thing");
      const things: { wide: number; w: number; h: number }[] = [];
      const opening = await about(page).evaluate((e) => e.scrollHeight - e.clientHeight);
      expect(opening).toBeLessThanOrEqual(1);
      for (const [tab, count] of [["head", 8], ["body", 6], ["hand", 4]] as const) {
      await turnTo(page, tab);
      await expect(names).toHaveCount(count);
      await expect(page.locator("#ollie-wardrobe-done")).toBeInViewport({ ratio: 1 });
      for (let i = 0; i < count; i++) {
        await names.nth(i).click();
        const fits = await about(page).evaluate((e) => [e.scrollHeight - e.clientHeight, e.getBoundingClientRect().bottom - innerHeight] as const);
        expect(fits[0], `text ${i}`).toBeLessThanOrEqual(1);
        expect(fits[1], `bottom ${i}`).toBeLessThanOrEqual(0);
      }
      things.push(...await names.evaluateAll((all) =>
        all.map((e) => {
          const name = e.querySelector(".wardrobe-name") as HTMLElement;
          return { wide: name.getBoundingClientRect().width - e.clientWidth, w: e.clientWidth, h: e.clientHeight };
        }),
      ));
      }
      for (const { wide, w, h } of things) {
        expect(wide).toBeLessThanOrEqual(0);
        expect(Math.min(w, h)).toBeGreaterThanOrEqual(44);
      }
      const head = await page.locator(".wardrobe-head").evaluate((e) => [e.scrollWidth - e.clientWidth, (e.querySelector("h3") as HTMLElement).offsetHeight] as const);
      expect(head[0]).toBeLessThanOrEqual(0);
      expect(head[1]).toBeLessThan(30);
    });
  });

test("in 3D: he comes dressed, and what he puts on is drawn on him", async ({ page, api }) => {
  test.setTimeout(90_000);
  has(api, ["crown", "cape"], { head: "crown" });
  await openApp(page);
  await openWardrobe(page);
  const model = page.locator("#ollie-3d-model");
  await expect.poll(() => model.evaluate((e) => (e as unknown as { loaded?: boolean }).loaded === true), { timeout: 40_000 }).toBe(true);
  const drawn = () =>
    model.evaluate((e) => {
      const key = Object.getOwnPropertySymbols(e).find((symbol) => symbol.description === "scene") as symbol;
      const on = new Set<string>();
      type Node = { name: string; visible: boolean; scale: { x: number } };
      (e as unknown as Record<symbol, { traverse: (fn: (n: Node) => void) => void }>)[key]?.traverse((n) => {
        const id = /^wear_([a-z]+)/.exec(n.name)?.[1];
        if (id && n.visible && n.scale.x > 0.9) on.add(id);
      });
      return [...on].sort();
    });
  await expect.poll(drawn).toEqual(["crown"]);
  // All of him over the panel as soon as it is open, not at the first tap.
  const feet = () =>
    page.evaluate(() => {
      const stage = document.getElementById("ollie-3d-model") as HTMLElement & { getCameraOrbit(): { radius: number }; getCameraTarget(): { y: number }; getFieldOfView(): number };
      const { height, top } = stage.getBoundingClientRect();
      const scale = height / (2 * Math.tan((stage.getFieldOfView() * Math.PI) / 360) * stage.getCameraOrbit().radius);
      return top + height / 2 + stage.getCameraTarget().y * scale - (document.getElementById("ollie-wardrobe") as HTMLElement).getBoundingClientRect().top;
    });
  await expect.poll(feet, { timeout: 15_000 }).toBeLessThanOrEqual(0);
  await turnTo(page, "body");
  await thing(page, "cape").click();
  await expect.poll(drawn).toEqual(["cape", "crown"]);
  await turnTo(page, "head");
  await thing(page, "crown").click();
  await expect.poll(drawn).toEqual(["cape"]);
});

test.describe("a phone the size of his", () => {
  test.use({ viewport: { width: 384, height: 700 } });
  test("in 3D: what he says of a hat never goes over the hearts, and he stands still", async ({ page, api }) => {
    test.setTimeout(90_000);
    has(api, ["flower", "chef"]);
    await openApp(page);
    await openWardrobe(page);
    const model = page.locator("#ollie-3d-model");
    await expect.poll(() => model.evaluate((e) => (e as unknown as { loaded?: boolean }).loaded === true), { timeout: 40_000 }).toBe(true);
    await expect(page.locator("#ollie-speech-bubble")).toBeHidden();
    await page.waitForTimeout(600);
    const stands = () => model.evaluate((e) => `${e.getAttribute("camera-target") ?? ""} ${(e as unknown as { cameraTarget: string; cameraOrbit: string }).cameraTarget} ${(e as unknown as { cameraOrbit: string }).cameraOrbit}`);
    const before = await stands();
    // Every frame of it: the line used to be up there for a moment only.
    await page.evaluate(() => {
      const all = window as unknown as { closest: number };
      all.closest = 999;
      const look = () => {
        const line = document.getElementById("ollie-speech-bubble");
        const hearts = document.getElementById("ollie-pet-hud");
        if (line?.offsetHeight && hearts) all.closest = Math.min(all.closest, line.getBoundingClientRect().top - hearts.getBoundingClientRect().bottom);
        requestAnimationFrame(look);
      };
      look();
    });
    for (const id of ["chef", "santa", "flower"]) {
      await thing(page, id).click();
      await page.waitForTimeout(700);
      expect(await stands()).toBe(before);
    }
    const closest = await page.evaluate(() => (window as unknown as { closest: number }).closest);
    expect(closest).toBeGreaterThanOrEqual(0);
    expect(closest).toBeLessThan(999);
  });
});

for (const width of [280, 360, 412, 915])
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: width === 915 ? 412 : 780 } });
    test("the bar that pulls the sheet down touches none of the buttons", async ({ page, api }) => {
      has(api, ["chef"]);
      await openApp(page);
      await openWardrobe(page);
      const gap = await page.evaluate(() => {
        const bar = getComputedStyle(document.querySelector("#ai-coach-sheet .sheet-handle") as HTMLElement, "::before");
        const handle = (document.querySelector("#ai-coach-sheet .sheet-handle") as HTMLElement).getBoundingClientRect();
        const lowest = handle.top + Number.parseFloat(bar.top) + Number.parseFloat(bar.height) / 2;
        return (document.getElementById("ollie-wardrobe-btn") as HTMLElement).getBoundingClientRect().top - lowest;
      });
      expect(gap).toBeGreaterThanOrEqual(6);
    });
  });

test("a wardrobe opened at once: his line about the day waits until he is dressed", async ({ page, api }) => {
  has(api, ["flower"]);
  await openApp(page);
  await page.locator("#status-banner").click();
  // While he is still thinking of what to say.
  await page.waitForFunction(() => document.getElementById("ollie-speech-bubble-typing")?.hidden === false);
  await hanger(page).evaluate((button: HTMLElement) => button.click());
  await thing(page, "flower").click();
  await page.waitForTimeout(2500);
  await expect(says(page)).toHaveText("For me? I'm never taking it off.");
  await page.locator(".wardrobe-done").click();
  await expect(says(page)).toHaveText(OPENINGS, { timeout: 10_000 });
});
