// The app's shell: the bottom bar, the header, the + menu, swiping between
// tabs and pulling to refresh (UPGRADE_PLAN.md Phase 3.8g). Written against
// the old code in js/app.js and js/ui.js first. The gestures are real touches
// (over CDP), because the browser takes part in them: it may decide a drag is
// a scroll, and then it cancels the pointer.
import type { Page } from "@playwright/test";
import { expect, type MockApi, openApp, test } from "./fixtures";
import { food, seed } from "./progressWeek";

const view = (page: Page, name: string) => page.locator(`#view-${name}`);
const tab = (page: Page, name: string) => page.locator(`.nav-btn[data-view="${name}"]`);
const toast = (page: Page) => page.locator("#toast");
const addSheet = (page: Page) => page.locator("#add-sheet");
const VIEWS = ["dashboard", "progress", "discover", "train", "saved"];

async function expectOn(page: Page, name: string) {
  await expect(view(page, name)).toBeVisible();
  for (const other of VIEWS) if (other !== name) await expect(view(page, other)).toBeHidden();
  if (name === "saved") await expect(page.locator(".nav-btn.active")).toHaveCount(0);
  else {
    await expect(page.locator(".nav-btn.active")).toHaveCount(1);
    await expect(tab(page, name)).toHaveClass(/active/);
  }
}
/** The pill is under the middle of that tab's button. */
async function expectPillUnder(page: Page, name: string) {
  await expect
    .poll(() =>
      page.evaluate((v) => {
        const mid = (e: Element | null) => {
          const r = e?.getBoundingClientRect();
          return r ? r.left + r.width / 2 : Number.NaN;
        };
        return Math.abs(mid(document.getElementById("nav-indicator")) - mid(document.querySelector(`.nav-btn[data-view="${v}"]`)));
      }, name),
    )
    .toBeLessThan(1.5);
}

type Point = [number, number];
/** One finger along `points`, one step a frame. Returns before lifting when
 *  `lift` is false. */
async function touch(page: Page, points: Point[], { lift = true, hold = 0 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", touchPoints: { x: number; y: number; id?: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const [first, ...rest] = points;
  if (!first) throw new Error("no points");
  await send("touchStart", [{ x: first[0], y: first[1] }]);
  for (const [x, y] of rest) {
    await send("touchMove", [{ x, y }]);
    await page.waitForTimeout(16);
  }
  if (hold) await page.waitForTimeout(hold);
  if (lift) await send("touchEnd", []);
  return { end: () => send("touchEnd", []), send };
}
const line = (from: Point, to: Point, steps = 12): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]);
const left = (page: Page, y = 300) => touch(page, line([340, y], [60, y + 4]));
const right = (page: Page, y = 300) => touch(page, line([60, y], [340, y + 4]));
async function ready(page: Page) {
  await openApp(page);
  await expect(page.locator("#dashboard-skeleton")).toBeHidden();
  await expect(tab(page, "dashboard")).toBeVisible();
  await page.waitForTimeout(600); // the entrance
}
async function signOut(page: Page) {
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").evaluate((b: HTMLElement) => b.click());
  await expect(page.locator("#auth-screen")).toBeVisible();
}

test.describe("the bottom bar", () => {
  test("each tab opens its screen alone, with the pill under it", async ({ page, api }) => {
    seed(api);
    await ready(page);
    await expectPillUnder(page, "dashboard");
    for (const name of ["progress", "discover", "train", "dashboard"]) {
      await tab(page, name).click();
      await expectOn(page, name);
      await expectPillUnder(page, name);
      await expect(tab(page, name)).toHaveAttribute("aria-current", "page");
      await expect(page.locator('.nav-btn[aria-current="page"]')).toHaveCount(1);
    }
  });

  test("the notch is drawn around the + button, and again when the window turns", async ({ page, api: _api }) => {
    await ready(page);
    const d = () => page.locator("#nav-edge-path").getAttribute("d");
    const before = await d();
    expect(before).toMatch(/^M [\d.]+ 0 L/);
    const shape = await page.evaluate(() => (document.querySelector(".bottom-nav") as HTMLElement).style.getPropertyValue("--nav-shape"));
    expect(shape).toBe(`path("${before}")`);
    await page.setViewportSize({ width: 360, height: 700 });
    await expect.poll(d).not.toBe(before);
    await expectPillUnder(page, "dashboard");
  });

  test("in Romanian too, switched while open", async ({ page, api: _api }) => {
    await ready(page);
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#settings-sheet").getByRole("button", { name: "Română" }).evaluate((b: HTMLElement) => b.click());
    await expect(tab(page, "progress")).toContainText("Progres");
    await expect(tab(page, "progress")).toHaveAttribute("aria-label", "Progres");
    await expect(page.locator("h1.greeting")).toContainText("Bună");
  });

  for (const lang of ["ro", "en"] as const)
    test.describe(`the names under the icons (${lang})`, () => {
      test.use({ lang });
      const names = lang === "ro" ? ["Acasă", "Progres", "Rețete", "Sală"] : ["Home", "Progress", "Recipes", "Train"];
      /** Each name's own box, its column's, and whether it shows. */
      const measure = (page: Page) =>
        page.locator(".nav-btn").evaluateAll((all) =>
          all.map((button) => {
            const span = button.querySelector("span") as HTMLElement;
            const [name, column, bar, fab] = [span, button, button.parentElement as Element, document.getElementById("fab-add") as Element].map((e) => e.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect, DOMRect];
            return {
              text: span.textContent,
              shown: getComputedStyle(span).opacity === "1",
              whole: span.scrollWidth <= span.clientWidth + 1 && name.left >= column.left && name.right <= column.right && name.top > bar.top && name.bottom < bar.bottom,
              clear: name.right <= fab.left || name.left >= fab.right || name.top >= fab.bottom,
              dots: getComputedStyle(span).textOverflow,
            };
          }),
        );
      const shown = async (page: Page) => {
        const all = await measure(page);
        expect(all.map((n) => n.text)).toEqual(names);
        expect(new Set(all.map((n) => n.shown)).size, "all of them or none").toBe(1);
        for (const n of all) expect(n.dots).toBe("clip");
        if (all[0]?.shown) for (const n of all) expect(n).toMatchObject({ whole: true, clear: true });
        return all[0]?.shown;
      };

      test("whole on every phone, or none of them; never dots", async ({ page, api: _api }) => {
        await ready(page);
        for (const width of [412, 360, 320, 280]) {
          await page.setViewportSize({ width, height: 640 });
          await page.waitForTimeout(200);
          const there = await shown(page);
          // At 280 px, narrower than any ordinary phone, "Progress" has no room.
          // The Romanian names fit by a hair: that is up to how the machine
          // draws its letters, and either is right.
          if (width > 280) expect(there, `${width} px`).toBe(true);
          else if (lang === "en") expect(there, `${width} px`).toBe(false);
          await expectPillUnder(page, "dashboard");
        }
      });

      test("larger text hides them all, and they come back", async ({ page, api: _api }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await ready(page);
        expect(await shown(page)).toBe(true);
        const large = await page.addStyleTag({ content: ".nav-btn span { font-size: 15px !important; line-height: 18px !important; }" });
        await expect.poll(() => shown(page)).toBe(false);
        await expect(tab(page, "progress")).toHaveAccessibleName(names[1] as string);
        await expectPillUnder(page, "dashboard");
        await large.evaluate((style: Element) => style.remove());
        await expect.poll(() => shown(page)).toBe(true);
        await expectPillUnder(page, "dashboard");
      });
    });

  test("a screen still loading does not take over one opened after it", async ({ page, api: _api }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/assets\/words-discover/, async (route) => {
      await held;
      await route.continue();
    });
    await ready(page);
    await tab(page, "discover").click();
    await tab(page, "train").click();
    await expectOn(page, "train");
    release();
    await page.waitForTimeout(700);
    await expectOn(page, "train");
  });

  test("a screen that cannot load says so, and the next tap tries again", async ({ page, api: _api }) => {
    await page.route(/assets\/words-discover/, (route) => route.abort());
    await ready(page);
    await tab(page, "discover").click();
    await expect(toast(page)).toContainText("Could not open this");
    await expectOn(page, "dashboard");
    await page.unroute(/assets\/words-discover/);
    await tab(page, "discover").click();
    await expectOn(page, "discover");
  });

  test("a screen opens at its top, not where the last one was scrolled to", async ({ page, api }) => {
    seed(api);
    await ready(page);
    await tab(page, "progress").click();
    await expect(page.locator("#progress-skeleton")).toBeHidden();
    const scroll = () => page.evaluate(() => document.getElementById("app")?.scrollTop ?? -1);
    await page.evaluate(() => document.getElementById("app")?.scrollTo(0, 300));
    expect(await scroll()).toBeGreaterThan(250);
    await tab(page, "train").click();
    await expectOn(page, "train");
    await expect.poll(scroll).toBe(0);
  });

  test("the tab already open goes back to its top", async ({ page, api }) => {
    seed(api);
    await ready(page);
    await tab(page, "progress").click();
    await expect(page.locator("#progress-skeleton")).toBeHidden();
    await page.evaluate(() => document.getElementById("app")?.scrollTo(0, 300));
    await tab(page, "progress").click();
    await expect.poll(() => page.evaluate(() => document.getElementById("app")?.scrollTop)).toBe(0);
  });
});

test.describe("swiping between tabs", () => {
  test("goes to the neighbour, and back; the ends only give a little", async ({ page, api }) => {
    seed(api);
    await ready(page);
    await right(page); // nothing left of the first
    await page.waitForTimeout(500);
    await expectOn(page, "dashboard");
    for (const name of ["progress", "discover", "train"]) {
      await left(page, 110);
      await expectOn(page, name);
      await expectPillUnder(page, name);
      await page.waitForTimeout(500);
    }
    await left(page, 110);
    await page.waitForTimeout(500);
    await expectOn(page, "train");
    await right(page, 110);
    await expectOn(page, "discover");
    await expect(page).toHaveURL(/#\/discover$/);
    // Nothing of the drag is left behind.
    expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".view")].map((v) => v.getAttribute("style") ?? "").join(""))).toBe("");
    await expect(page.locator(".view-dragging")).toHaveCount(0);
  });

  test("follows the finger, with the next screen beside it", async ({ page, api: _api }) => {
    await ready(page);
    const { end } = await touch(page, line([340, 300], [270, 302]), { lift: false, hold: 60 });
    await expect(view(page, "progress")).toBeVisible();
    const x = await page.evaluate(() => ["dashboard", "progress"].map((v) => document.getElementById(`view-${v}`)?.getBoundingClientRect().left ?? 0));
    expect(x[0]).toBeCloseTo(18 - 70, 0);
    expect((x[1] as number) - (x[0] as number)).toBeGreaterThan(300);
    await end();
    await page.waitForTimeout(600);
    await expectOn(page, "dashboard"); // short and slow: back it goes
    await expectPillUnder(page, "dashboard");
  });

  test("turned back before lifting, it stays", async ({ page, api: _api }) => {
    await ready(page);
    await touch(page, [...line([340, 300], [100, 302]), ...line([100, 302], [335, 302])]);
    await page.waitForTimeout(600);
    await expectOn(page, "dashboard");
  });

  test("a flick is enough", async ({ page, api: _api }) => {
    await ready(page);
    await touch(page, line([320, 300], [200, 300], 2));
    await expectOn(page, "progress");
  });

  test("a scroll is not a swipe", async ({ page, api }) => {
    seed(api);
    await ready(page);
    await touch(page, line([200, 600], [140, 200]));
    await page.waitForTimeout(500);
    await expectOn(page, "dashboard");
  });

  test("a second finger is not part of it", async ({ page, api: _api }) => {
    await ready(page);
    const { send } = await touch(page, line([340, 300], [280, 300]), { lift: false });
    await send("touchStart", [{ x: 280, y: 300, id: 0 }, { x: 60, y: 600, id: 1 }]);
    await send("touchMove", [{ x: 280, y: 300, id: 0 }, { x: 330, y: 600, id: 1 }]);
    await page.waitForTimeout(60);
    const x = await page.evaluate(() => document.getElementById("view-dashboard")?.getBoundingClientRect().left ?? 0);
    expect(x).toBeCloseTo(18 - 60, 0);
    await send("touchEnd", []);
  });

  test("not in the Pantry, nor under a sheet", async ({ page, api }) => {
    api.savedMeals = [1, 2, 3, 4, 5].map((i) => ({ id: `m${i}`, name: `Meal ${i}`, weight_g: 100, calories: 100, protein: 5, carbs: 10, fats: 2, fiber: 1, type: "meal", servings: 1, created_at: "2026-11-01T10:00:00Z" })) as unknown as typeof api.savedMeals;
    await ready(page);
    await page.locator("#fab-add").click();
    await expect(addSheet(page)).toBeVisible();
    await left(page, 80);
    await page.waitForTimeout(500);
    await expect(view(page, "dashboard")).toBeVisible();
    await page.locator("#opt-saved").click();
    await expectOn(page, "saved");
    await expect(page.locator('.pantry-card[data-id="m5"]')).toBeVisible();
    await page.waitForTimeout(500);
    const box = await page.locator('.pantry-card[data-id="m5"]').boundingBox();
    await left(page, (box?.y ?? 0) + 20);
    await page.waitForTimeout(500);
    await expectOn(page, "saved");
  });

  test("a tab tapped as it settles is the one that opens", async ({ page, api: _api }) => {
    await ready(page);
    await left(page);
    await page.waitForTimeout(30);
    await page.evaluate(() => document.querySelector<HTMLElement>('.nav-btn[data-view="train"]')?.click());
    await page.waitForTimeout(800);
    await expectOn(page, "train");
    await expectPillUnder(page, "train");
    expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".view")].map((v) => v.getAttribute("style") ?? "").join(""))).toBe("");
  });

  test("a tab tapped with the finger still down ends it", async ({ page, api: _api }) => {
    await ready(page);
    const { end } = await touch(page, line([340, 300], [200, 300]), { lift: false });
    await page.evaluate(() => document.querySelector<HTMLElement>('.nav-btn[data-view="train"]')?.click());
    await expectOn(page, "train");
    await end();
    await page.waitForTimeout(500);
    await expectOn(page, "train");
    await expect(page.locator(".view-dragging")).toHaveCount(0);
    await right(page, 110); // and the next one works
    await expectOn(page, "discover");
  });

  test("a row that scrolls sideways keeps its drags", async ({ page, api: _api }) => {
    await ready(page);
    await page.evaluate(() => {
      const row = document.createElement("div");
      row.style.cssText = "overflow-x:auto;width:300px;height:80px;position:fixed;top:190px;left:30px;z-index:20";
      const wide = document.createElement("p");
      wide.style.cssText = "width:900px;height:80px";
      row.append(wide);
      document.getElementById("view-dashboard")?.append(row);
    });
    await touch(page, line([300, 300], [60, 302]));
    await page.mouse.move(300, 300);
    await page.mouse.down();
    await page.mouse.move(60, 302, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    await expectOn(page, "dashboard");
  });

  test("nor is a mouse dragged down the page a swipe", async ({ page, api: _api }) => {
    await ready(page);
    await page.mouse.move(260, 300);
    await page.mouse.down();
    await page.mouse.move(190, 400, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    await expectOn(page, "dashboard");
  });

  test("taken over by the system, it goes back", async ({ page, api: _api }) => {
    await ready(page);
    const { send } = await touch(page, line([340, 300], [100, 300]), { lift: false });
    await send("touchCancel", []);
    await page.waitForTimeout(600);
    await expectOn(page, "dashboard");
    await expect(page.locator(".view-dragging")).toHaveCount(0);
    await expectPillUnder(page, "dashboard");
  });

  test("a tap on the open tab ends it, and the pill is back", async ({ page, api: _api }) => {
    await ready(page);
    const { end } = await touch(page, line([340, 300], [200, 300]), { lift: false });
    await page.evaluate(() => document.querySelector<HTMLElement>('.nav-btn[data-view="dashboard"]')?.click());
    await expectOn(page, "dashboard");
    await expectPillUnder(page, "dashboard");
    await end();
  });

  test("over within a frame, it still slides from the finger", async ({ page, api: _api }) => {
    await ready(page);
    const x = await page.evaluate(() => {
      const on = document.elementFromPoint(340, 300) as Element;
      const fire = (type: string, clientX: number) => (type === "pointerdown" ? on : window).dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 9, isPrimary: true, button: 0, clientX, clientY: 300 }));
      fire("pointerdown", 340);
      fire("pointermove", 160);
      fire("pointerup", 160);
      return new DOMMatrix(getComputedStyle(document.getElementById("view-dashboard") as Element).transform).e;
    });
    expect(x).toBeCloseTo(-180, 0);
    await expectOn(page, "progress");
  });

  test("a long page keeps its place while it is dragged", async ({ page, api }) => {
    seed(api);
    await ready(page);
    await tab(page, "progress").click();
    await expect(page.locator("#progress-skeleton")).toBeHidden();
    await page.waitForTimeout(600); // the cross-fade
    await page.evaluate(() => document.getElementById("app")?.scrollTo(0, 200));
    const at = () => page.evaluate(() => document.getElementById("app")?.scrollTop);
    const before = await at();
    const top = await page.evaluate(() => document.getElementById("view-progress")?.getBoundingClientRect().top);
    // Somewhere on the screen that has no sideways drags of its own.
    const free = () =>
      page.evaluate(() => {
        for (let y = 60; y < 640; y += 10) {
          const on = document.elementFromPoint(340, y);
          if (on?.closest("#view-progress") && !on.closest(".milestone-shelf, .past-weeks-list, .analytics-stat-row")) return y;
        }
        return 0;
      });
    const y = await free();
    const { end } = await touch(page, line([340, y], [280, y]), { lift: false, hold: 60 });
    await expect(page.locator("#view-progress")).toHaveClass(/view-dragging/);
    expect(await at()).toBe(before);
    expect(await page.evaluate(() => document.getElementById("view-progress")?.getBoundingClientRect().top)).toBeCloseTo(top as number, 0);
    await end();
    await page.waitForTimeout(500);
    await expectOn(page, "progress");
    // From its very bottom too.
    await page.evaluate(() => document.getElementById("app")?.scrollTo(0, 99_999));
    const bottom = await at();
    const children = () => page.evaluate(() => document.getElementById("app")?.childElementCount);
    const had = await children();
    const low = await free();
    const again = await touch(page, line([340, low], [280, low]), { lift: false, hold: 60 });
    await expect(page.locator("#view-progress")).toHaveClass(/view-dragging/);
    expect(await at()).toBe(bottom);
    await again.end();
    await page.waitForTimeout(500);
    expect(await children()).toBe(had);
  });

  test("with a mouse, it does not also press what it was dragged from", async ({ page, api: _api }) => {
    await ready(page);
    const button = page.locator("#end-day-btn");
    await button.evaluate((b) => b.addEventListener("click", () => document.body.classList.add("pressed")));
    await button.evaluate((b) => b.scrollIntoView({ block: "center" }));
    const box = await button.boundingBox();
    if (!box) throw new Error("no button");
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 6, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 4, y, { steps: 8 }); // far enough to drag, still over the button
    await page.waitForTimeout(300); // no flick
    await page.mouse.up();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.body.classList.contains("pressed"))).toBe(false);
    // A plain press still works.
    await button.click();
    expect(await page.evaluate(() => document.body.classList.contains("pressed"))).toBe(true);
  });

  test("the swiped-to screen's code failing to load does not break the bar", async ({ page, api: _api }) => {
    await page.route(/assets\/words-progress/, (route) => route.abort());
    await ready(page);
    await left(page);
    await page.waitForTimeout(700);
    await expect(toast(page)).toContainText("Could not open this");
    await tab(page, "train").click();
    await expectOn(page, "train");
  });
});

test.describe("pulling to refresh", () => {
  const boots = (api: MockApi) => api.calls.filter((c) => c === "GET /bootstrap").length;
  const spinner = (page: Page) => page.locator(".pull-refresh-spinner");
  const pull = (page: Page, by: number, options = {}) => touch(page, line([200, 130], [204, 130 + by], 16), options);

  test("loads again, with a spinner meanwhile", async ({ page, api }) => {
    await ready(page);
    expect(boots(api)).toBe(1);
    let release = () => {};
    api.holding.set("GET /bootstrap", new Promise((resolve) => {
      release = () => resolve();
    }));
    api.logs = [food("Pear", 0, 90, 1, 20, 0, 3)];
    await pull(page, 260);
    await expect(spinner(page)).toHaveClass(/spinning/);
    expect(boots(api)).toBe(2);
    await pull(page, 260); // once is enough
    await page.waitForTimeout(300);
    expect(boots(api)).toBe(2);
    api.holding.clear();
    release();
    await expect(page.locator("#log-list")).toContainText("Pear");
    await expect(spinner(page)).not.toHaveClass(/spinning/);
    await expect(spinner(page)).toHaveCSS("opacity", "0");
  });

  test("a short pull, a push up, a sideways drag: nothing", async ({ page, api }) => {
    await ready(page);
    await pull(page, 60);
    await touch(page, line([60, 130], [310, 330]));
    await touch(page, [...line([200, 130], [204, 390]), ...line([204, 390], [204, 140])]);
    await page.waitForTimeout(500);
    expect(boots(api)).toBe(1);
    await pull(page, -80); // last: it scrolls the page
    await page.waitForTimeout(500);
    expect(boots(api)).toBe(1);
    await expect(spinner(page)).toHaveCSS("opacity", "0");
  });

  test("not from further down the page, nor on another tab", async ({ page, api }) => {
    seed(api);
    api.logs = [...api.logs, ...Array.from({ length: 9 }, (_, i) => food(`F${i}`, 0, 10, 1, 1, 1, 1))];
    await ready(page);
    await page.evaluate(() => document.getElementById("app")?.scrollTo(0, 200));
    await pull(page, 260);
    await tab(page, "train").click();
    await expectOn(page, "train");
    await page.evaluate(() => document.getElementById("app")?.scrollTo(0, 0));
    await pull(page, 260);
    await page.waitForTimeout(300);
    expect(boots(api)).toBe(1);
  });

  test("not from inside a list that is scrolled down", async ({ page, api }) => {
    await ready(page);
    await page.evaluate(() => {
      const list = document.createElement("div");
      list.id = "inner";
      list.style.cssText = "overflow-y:auto;width:300px;height:200px;position:fixed;top:20px;left:30px;z-index:20";
      const tall = document.createElement("p");
      tall.style.height = "900px";
      list.append(tall);
      document.getElementById("view-dashboard")?.append(list);
      list.scrollTop = 600;
    });
    await pull(page, 260);
    await page.waitForTimeout(300);
    expect(boots(api)).toBe(1);
  });

  test("the server not answering says so, and it can be pulled again", async ({ page, api }) => {
    await ready(page);
    api.down = true;
    await pull(page, 260);
    await expect(toast(page)).toBeVisible();
    await expect(spinner(page)).not.toHaveClass(/spinning/, { timeout: 20_000 });
    api.down = false;
    const before = boots(api);
    await pull(page, 260);
    await expect.poll(() => boots(api)).toBeGreaterThan(before);
  });
});

test.describe("the header", () => {
  test("greets by name and by the hour, and knows the day", async ({ page, api: _api }) => {
    const at = new Date();
    at.setHours(11, 58, 30, 0);
    await page.clock.install({ time: at });
    await openApp(page);
    await expect(page.locator("h1.greeting")).toHaveText("Morning, Test User");
    await expect(page.locator("#greeting-date")).toHaveText(at.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }));
    await page.clock.runFor(180_000);
    await expect(page.locator("h1.greeting")).toHaveText("Afternoon, Test User");
  });

  test("a new day, with the app left open", async ({ page, api: _api }) => {
    const at = new Date();
    at.setHours(23, 58, 30, 0);
    await page.clock.install({ time: at });
    await openApp(page);
    await page.clock.runFor(180_000);
    const next = new Date(at.getTime() + 180_000);
    await expect(page.locator("#greeting-date")).toHaveText(next.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }));
    await expect(page.locator("h1.greeting")).toHaveText("Morning, Test User");
  });

  test("the buttons open Ollie and settings", async ({ page, api: _api }) => {
    await ready(page);
    await page.locator("#settings-btn").click();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings-sheet")).toBeHidden();
    await page.locator("#status-banner").click();
    await expect(page.locator("#ai-coach-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#ai-coach-sheet")).toBeHidden();
  });

  test("Escape closes adding and scanning too", async ({ page, api: _api }) => {
    await ready(page);
    for (const [option, sheet] of [["#opt-manual", "#manual-sheet"], ["#opt-scan", "#scan-sheet"]] as const) {
      await page.locator("#fab-add").click();
      await page.locator(option).click();
      await expect(page.locator(sheet)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator(sheet)).toBeHidden();
    }
  });

  test("two quick taps on Settings open it once", async ({ page, api: _api }) => {
    await ready(page);
    await page.locator("#settings-btn").dblclick();
    await expect(page.locator("#settings-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#settings-sheet")).toBeHidden();
  });

  test("the picture is the account's, and neither it nor the name outlives the session", async ({ page, api }) => {
    api.targets = { ...api.targets, avatar_url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" };
    await ready(page);
    await expect(page.locator("#header-avatar-img")).toHaveAttribute("src", /^data:image\/gif/);
    await signOut(page);
    expect(await page.evaluate(() => `${document.querySelector("h1.greeting")?.textContent}${document.querySelector("#header-avatar-img")?.getAttribute("src")}`)).not.toMatch(/Test User|image\/gif/);
  });

  test("a fast has a button only while it runs, and that opens it", async ({ page, api: _api }) => {
    await ready(page);
    const button = page.locator(".app-header").getByRole("button", { name: "Intermittent fasting" });
    const fast = page.locator("#fasting-sheet");
    await expect(button).toHaveCount(0);
    await page.locator("#fab-add").click();
    await page.locator("#opt-fast").click();
    await expect(addSheet(page)).toBeHidden();
    await fast.getByRole("button", { name: /start/i }).first().click();
    await page.keyboard.press("Escape");
    await expect(fast).toBeHidden();
    await button.click();
    await expect(fast).toBeVisible();
    await fast.getByRole("button", { name: /end fast/i }).click();
    await page.keyboard.press("Escape");
    await expect(fast).toBeHidden();
    await expect(button).toHaveCount(0);
  });
});

test.describe("the + menu", () => {
  test("is a named dialog that Escape closes; each choice goes where it says", async ({ page, api: _api }) => {
    await ready(page);
    const fab = page.locator("#fab-add");
    await fab.click();
    await expect(page.getByRole("dialog", { name: "Add to your day" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(addSheet(page)).toBeHidden();
    for (const [option, sheet] of [["opt-scan", "#scan-sheet"], ["opt-manual", "#manual-sheet"], ["opt-suggest", "#meal-suggester-sheet"], ["opt-fast", "#fasting-sheet"]]) {
      await fab.click();
      await page.locator(`#${option}`).click();
      await expect(page.locator(sheet as string)).toBeVisible();
      await expect(addSheet(page)).toBeHidden();
      await page.goBack();
      await expect(page.locator(sheet as string)).toBeHidden();
    }
    await fab.click();
    await page.locator("#opt-saved").click();
    await expectOn(page, "saved");
  });

  test("two quick taps open it once; back closes it", async ({ page, api: _api }) => {
    await ready(page);
    await page.locator("#fab-add").dblclick({ delay: 10 });
    await expect(addSheet(page)).toBeVisible();
    await page.waitForTimeout(400);
    await page.goBack();
    await expect(addSheet(page)).toBeHidden();
    await expect(page.locator("#fab-add")).not.toHaveClass(/pulse/);
  });

  test("a choice that cannot load says so", async ({ page, api: _api }) => {
    await page.route(/assets\/words-mealSuggester/, (route) => route.abort());
    await ready(page);
    await page.locator("#fab-add").click();
    await page.locator("#opt-suggest").click();
    await expect(toast(page)).toContainText("Could not open this");
  });

  test("a day that is ended takes no more food", async ({ page, api }) => {
    api.day = { ...api.day, ended: true };
    await ready(page);
    for (const option of ["opt-scan", "opt-manual", "opt-suggest"]) {
      await page.locator("#fab-add").click();
      await page.locator(`#${option}`).click();
      await expect(toast(page)).toContainText("Day is ended");
      await expect(addSheet(page)).toBeHidden();
    }
    await expect(page.locator(".sheet-overlay:visible")).toHaveCount(0);
    // A fast is not food.
    await page.locator("#fab-add").click();
    await page.locator("#opt-fast").click();
    await expect(page.locator("#fasting-sheet")).toBeVisible();
  });

  test("signing out right after a tap does not open it over the login", async ({ page, api: _api }) => {
    await ready(page);
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#logout-btn")).toBeVisible();
    await page.evaluate(() => {
      document.getElementById("fab-add")?.click();
      document.getElementById("logout-btn")?.click();
    });
    await expect(page.locator("#auth-screen")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(addSheet(page)).toBeHidden();
  });
});

