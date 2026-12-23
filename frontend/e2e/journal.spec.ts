// Today's Journal: the cards, their swipe tray, the photo, the empty state.
// Written against the old vanilla list first (Phase 3.8d parity), then kept.
import type { Locator, Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, openApp, test } from "./fixtures";

type Log = components["schemas"]["DailyLogResponse"];
const TODAY = new Date().toISOString().slice(0, 10);
/** Logged today at this hour. */
const log = (id: string, food_name: string, hour: number, over: Partial<Log> = {}) => {
  const at = new Date();
  at.setHours(hour, 5, 0, 0);
  return { id, food_name, calories: 300, weight_g: 100, protein: 11, carbs: 40, fats: 9, fiber: 1, source: "manual", saved_meal_id: null, log_date: TODAY, logged_at: at.toISOString(), workout_tag: "regular", ingredients: null, ...over } as unknown as Log;
};

const list = (page: Page) => page.locator("#log-list");
const card = (page: Page, id: string) => page.locator(`#log-list .journal-card[data-id="${id}"]`);
const content = (page: Page, id: string) => card(page, id).locator(".journal-card-content");
const names = (page: Page) => page.locator("#log-list .journal-card-name");
const dividers = (page: Page) => page.locator("#log-list .journal-divider-label");
const manual = (page: Page) => page.locator("#manual-sheet");
const shift = (l: Locator) => l.evaluate((e) => Math.round(new DOMMatrix(getComputedStyle(e).transform).m41));
/** Entrances and glides done, so a card can be measured and tapped. */
const settled = (page: Page) => expect.poll(() => page.evaluate(() => document.getElementById("log-list")?.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)).toBe(0);

/** A finger drag, as the touch events it sends (a mouse would also click). */
async function swipe(page: Page, id: string, dx: number, { dy = 0, ms = 400, end = "pointerup", target = ".journal-card-content" } = {}) {
  await card(page, id).locator(target).evaluate(
    async (el, { dx, dy, ms, end }) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width * 0.8;
      const y = r.top + r.height / 2;
      const fire = (type: string, cx: number, cy: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, pointerType: "touch", clientX: cx, clientY: cy }));
      fire("pointerdown", x, y);
      fire("pointermove", x + dx / 2, y + dy / 2);
      await new Promise((res) => setTimeout(res, ms));
      fire("pointermove", x + dx, y + dy);
      // A cancelled touch reports no position.
      if (end === "pointercancel") fire(end, 0, 0);
      else fire(end, x + dx, y + dy);
    },
    { dx, dy, ms, end },
  );
  await page.waitForTimeout(280);
}

async function logFood(page: Page, name: string) {
  await page.locator("#fab-add").click();
  await page.locator("#opt-manual").click();
  await manual(page).locator("#manual-name").fill(name);
  await manual(page).locator('.ingredient-input[data-field="weight_g"]').first().fill("100");
  await manual(page).locator('.ingredient-input[data-field="calories"]').first().fill("90");
  await manual(page).locator("#manual-submit-btn").click();
  await expect(manual(page)).toBeHidden();
}

/** A scan photo on this device for these logs, then a reload. */
async function withPhotos(page: Page, ids: string[]) {
  await page.evaluate(async (ids) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("ironlog-db");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const tx = db.transaction("recentScans", "readwrite");
    for (const logId of ids) tx.objectStore("recentScans").add({ logId, thumbnail: new Blob([png], { type: "image/png" }), foodName: logId, calories: 1, createdAt: Date.now() });
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
    });
    db.close();
  }, ids);
  await page.reload();
  await expect(page.locator("#view-dashboard")).toBeVisible();
}

test.describe("the cards", () => {
  test("newest first, under the part of the day, with what is in them", async ({ page, api }) => {
    api.logs = [
      log("m", "Oats", 8, { source: "saved_meal" as Log["source"] }),
      log("e", "Soup", 20, { calories: 1234.4, protein: 10.6, carbs: 0, fats: 3.2, workout_tag: "post_workout" }),
      log("a", "Rice <b>x</b>", 13, { source: "ai" as Log["source"], workout_tag: "pre_workout" }),
      log("y", "Yesterday's", 9, { log_date: "2020-01-01" }),
    ];
    await openApp(page);
    await expect(names(page)).toHaveText(["Soup", "Rice <b>x</b>", "Oats"]);
    await expect(dividers(page)).toHaveText(["Evening", "Afternoon", "Morning"]);
    const soup = card(page, "e");
    await expect(soup.locator(".journal-cal-row")).toHaveText(/1,234\s*calories/);
    await expect(soup.locator(".journal-macro-value")).toHaveText(["11g", "0g", "3g"]);
    await expect(soup.locator(".journal-card-time")).toHaveText(/8:05/);
    await expect(soup.locator(".workout-tag-badge")).toHaveClass(/workout-tag-badge-post_workout/);
    await expect(card(page, "a").locator(".workout-tag-badge")).toHaveClass(/workout-tag-badge-pre_workout/);
    await expect(card(page, "m").locator(".workout-tag-badge")).toHaveCount(0);
    await expect(soup.locator(".journal-card-badge")).toHaveCount(0);
    await expect(card(page, "a").locator(".journal-card-badge")).toHaveCount(1);
    await expect(card(page, "m").locator(".journal-card-badge")).toHaveCount(1);
    await expect(soup.locator(".journal-card-mark svg")).toHaveAttribute("width", "60");
    await expect(page.locator("#log-empty")).toBeHidden();
  });

  test("a tap opens the entry; the tray saves it as a meal", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 9), log("b", "Bread", 10)];
    await openApp(page);
    await settled(page);
    await content(page, "a").click();
    await expect(manual(page)).toBeVisible();
    await expect(manual(page).locator("#manual-name")).toHaveValue("Apple");
    await manual(page).locator('[data-close="manual-sheet"]').first().click();
    await expect(manual(page)).toBeHidden();
    await swipe(page, "b", -120);
    await card(page, "b").getByRole("button", { name: "Save" }).click();
    await expect(page.locator("#save-favorite-choice-sheet")).toBeVisible();
    await page.locator("#save-favorite-as-meal-btn").click();
    await expect.poll(() => api.writes.filter((w) => w.key === "POST /meals").map((w) => (w.body as { name: string }).name)).toEqual(["Bread"]);
  });

  test("a new meal comes in at the top once, and stays the same card when the server answers", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 0), log("b", "Bread", 0)];
    let release = () => {};
    api.holding.set("POST /logs", new Promise((resolve) => {
      release = () => resolve();
    }));
    await openApp(page);
    await settled(page);
    await logFood(page, "Cake");
    const cake = list(page).locator(".journal-card", { hasText: "Cake" });
    await expect(names(page).first()).toHaveText("Cake");
    await expect(cake).toHaveClass(/journal-card-new/);
    await cake.evaluate((e) => {
      (e as unknown as { kept: boolean }).kept = true;
    });
    const apple = card(page, "a");
    await expect(apple).not.toHaveClass(/journal-card-new|is-inserted/);
    release();
    await expect.poll(() => api.logs.length).toBe(3);
    await page.waitForTimeout(700);
    expect(await cake.evaluate((e) => (e as unknown as { kept?: boolean }).kept)).toBe(true);
    await expect(cake).toHaveClass(/journal-card-new/);
    await expect(cake).not.toHaveClass(/is-inserted/);
    // Its own id now: the entry opens and deletes.
    await cake.locator(".journal-card-content").click();
    await expect(manual(page).locator("#manual-name")).toHaveValue("Cake");
  });

  test("the others glide when one comes in between", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 0), log("b", "Bread", 0)];
    await openApp(page);
    await settled(page);
    await page.evaluate(() => {
      const w = window as unknown as { moved: number };
      w.moved = 0;
      const li = document.querySelector('#log-list [data-id="a"]') as HTMLElement;
      const look = () => {
        w.moved = Math.max(w.moved, Math.abs(new DOMMatrix(getComputedStyle(li).transform).m42));
        requestAnimationFrame(look);
      };
      look();
    });
    await logFood(page, "Cake");
    await expect.poll(() => page.evaluate(() => (window as unknown as { moved: number }).moved)).toBeGreaterThan(20);
    await expect.poll(() => card(page, "a").evaluate((e) => getComputedStyle(e).transform)).toBe("none");
  });

  test("waiting for the network, it says so", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 0)];
    await openApp(page);
    await expect(names(page)).toHaveText(["Apple"]);
    api.down = true;
    await logFood(page, "Cake");
    const cake = list(page).locator(".journal-card", { hasText: "Cake" });
    await expect(cake).toHaveClass(/journal-card-pending/);
    await expect(cake.locator(".pending-sync-dot")).toHaveAccessibleName(/.+/);
    await expect(card(page, "a")).not.toHaveClass(/journal-card-pending/);
  });

  test("a long day scrolls inside, fading at the cut end", async ({ page, api }) => {
    api.logs = Array.from({ length: 7 }, (_, i) => log(`l${i}`, `Food ${i}`, 9));
    await openApp(page);
    await expect(list(page)).toHaveClass(/has-more-below/);
    await expect(list(page)).not.toHaveClass(/has-more-above/);
    expect((await list(page).boundingBox())?.height).toBeLessThan(381);
    await list(page).evaluate((e) => e.scrollTo(0, 100));
    await expect(list(page)).toHaveClass(/has-more-above/);
    await expect(list(page)).toHaveClass(/has-more-below/);
    await list(page).evaluate((e) => e.scrollTo(0, 9999));
    await expect(list(page)).not.toHaveClass(/has-more-below/);
  });

  test("a changed meal is brought back into view, every time", async ({ page, api }) => {
    api.logs = Array.from({ length: 7 }, (_, i) => log(`l${i}`, `Food ${i}`, 9));
    await openApp(page);
    await settled(page);
    const at = () => list(page).evaluate((e) => e.scrollTop);
    for (const calories of ["310", "320"]) {
      await list(page).evaluate((e) => e.scrollTo(0, 0));
      await content(page, "l0").click();
      await manual(page).locator('.ingredient-input[data-field="calories"]').first().fill(calories);
      await list(page).evaluate((e) => e.scrollTo(0, 9999));
      expect(await at()).toBeGreaterThan(200);
      await manual(page).locator("#manual-submit-btn").click();
      await expect(content(page, "l0")).toContainText(calories);
      await expect.poll(at).toBeLessThan(60);
      await page.waitForTimeout(600);
    }
  });

  test("one card is all there is: nothing fades", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 9)];
    await openApp(page);
    await expect(names(page)).toHaveText(["Apple"]);
    await expect(list(page)).not.toHaveClass(/has-more/);
  });
});

test.describe("the swipe", () => {
  test.beforeEach(async ({ page, api }) => {
    api.logs = [log("a", "Apple", 9), log("b", "Bread", 10)];
    await openApp(page);
    await settled(page);
  });

  test("part way opens the tray; a tap closes it and opens nothing", async ({ page }) => {
    await swipe(page, "a", -100);
    await expect(card(page, "a")).toHaveClass(/journal-card-revealed/);
    expect(await shift(content(page, "a"))).toBe(-144);
    await content(page, "a").click();
    await expect(card(page, "a")).not.toHaveClass(/journal-card-revealed/);
    await expect.poll(() => shift(content(page, "a"))).toBe(0);
    await expect(manual(page)).toBeHidden();
    await content(page, "a").click();
    await expect(manual(page)).toBeVisible();
  });

  test("one tray at a time", async ({ page }) => {
    await swipe(page, "a", -100);
    await swipe(page, "b", -100);
    await expect(card(page, "a")).not.toHaveClass(/journal-card-revealed/);
    await expect.poll(() => shift(content(page, "a"))).toBe(0);
    await expect(card(page, "b")).toHaveClass(/journal-card-revealed/);
  });

  test("too short goes back; back over an open one closes it", async ({ page }) => {
    await swipe(page, "a", -60);
    expect(await shift(content(page, "a"))).toBe(0);
    await expect(card(page, "a")).not.toHaveClass(/journal-card-revealed/);
    await swipe(page, "a", 120);
    expect(await shift(content(page, "a"))).toBe(0);
    await swipe(page, "a", -100);
    await swipe(page, "a", 30);
    await expect(card(page, "a")).toHaveClass(/journal-card-revealed/);
    expect(await shift(content(page, "a"))).toBe(-144);
    await swipe(page, "a", 100);
    expect(await shift(content(page, "a"))).toBe(0);
    await expect(card(page, "a")).not.toHaveClass(/journal-card-revealed/);
  });

  test("up and down is a scroll, not a swipe", async ({ page }) => {
    await swipe(page, "a", -100, { dy: -160 });
    expect(await shift(content(page, "a"))).toBe(0);
    await expect(card(page, "a")).not.toHaveClass(/journal-card-revealed/);
  });

  test("all the way deletes, and so does a fast flick", async ({ page }) => {
    await swipe(page, "a", -260);
    await expect(card(page, "a")).toHaveCount(0);
    await swipe(page, "b", -120, { ms: 20 });
    await expect(card(page, "b")).toHaveCount(0);
    await expect(page.locator("#log-empty")).toBeVisible();
  });

  test("a touch the system takes away deletes nothing", async ({ page }) => {
    await swipe(page, "a", -40, { end: "pointercancel" });
    await page.waitForTimeout(600);
    await expect(card(page, "a")).toHaveCount(1);
    expect(await shift(content(page, "a"))).toBe(0);
  });

  test("a shaky tap deletes nothing", async ({ page }) => {
    await swipe(page, "a", -9, { ms: 2 });
    await page.waitForTimeout(600);
    await expect(card(page, "a")).toHaveCount(1);
  });

  test("with a mouse too, and the drag is not a click", async ({ page }) => {
    await content(page, "a").scrollIntoViewIfNeeded();
    const box = await content(page, "a").boundingBox();
    if (!box) throw new Error("no card");
    const [x, y] = [box.x + box.width * 0.8, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60, y, { steps: 4 });
    await page.waitForTimeout(400);
    await page.mouse.move(x - 110, y, { steps: 4 });
    await page.mouse.up();
    await expect(card(page, "a")).toHaveClass(/journal-card-revealed/);
    await page.waitForTimeout(300);
    await expect(card(page, "a")).toHaveClass(/journal-card-revealed/);
    await expect(manual(page)).toBeHidden();
  });

  test("it never goes to the right", async ({ page }) => {
    await content(page, "a").scrollIntoViewIfNeeded();
    const box = await content(page, "a").boundingBox();
    if (!box) throw new Error("no card");
    await page.mouse.move(box.x + 100, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 20, { steps: 4 });
    expect(await shift(content(page, "a"))).toBe(0);
    await page.mouse.up();
  });

  test("a meal logged meanwhile leaves the card where it says it is", async ({ page }) => {
    await swipe(page, "a", -100);
    await logFood(page, "Cake");
    await settled(page);
    const open = /revealed/.test((await card(page, "a").getAttribute("class")) ?? "");
    expect(await shift(content(page, "a"))).toBe(open ? -144 : 0);
  });

  test("the tray works from a keyboard", async ({ page }) => {
    await content(page, "a").focus();
    await page.keyboard.press("Enter");
    await expect(manual(page)).toBeVisible();
    await manual(page).locator('[data-close="manual-sheet"]').first().click();
    await expect(manual(page)).toBeHidden();
    await content(page, "a").focus();
    await page.keyboard.press("Shift+Tab");
    await expect(card(page, "a").getByRole("button", { name: "Delete" })).toBeFocused();
    await expect(card(page, "a")).toHaveClass(/journal-card-revealed/);
  });
});

test.describe("deleting", () => {
  test("down to none says so; undo brings it back in its place", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 9)];
    await openApp(page);
    await settled(page);
    await swipe(page, "a", -100);
    await card(page, "a").getByRole("button", { name: "Delete" }).click();
    await expect(page.locator("#log-empty")).toBeVisible();
    await expect(dividers(page)).toHaveCount(0);
    await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
    await expect(names(page)).toHaveText(["Apple"]);
    await expect(dividers(page)).toHaveText(["Morning"]);
    await expect(page.locator("#log-empty")).toBeHidden();
    await settled(page);
    const box = await card(page, "a").boundingBox();
    expect(box?.height).toBeGreaterThan(80);
    expect(api.calls).not.toContain("DELETE /logs/a");
    // And it can be deleted again.
    await swipe(page, "a", -260);
    await expect(card(page, "a")).toHaveCount(0);
  });

  test("two taps, one delete; the divider goes with its last card", async ({ page, api }) => {
    await page.clock.install();
    api.logs = [log("a", "Apple", 9), log("b", "Bread", 14)];
    await openApp(page);
    await expect(dividers(page)).toHaveText(["Afternoon", "Morning"]);
    // Both at once: on a busy computer the card is gone before a second call.
    await card(page, "a").locator('[data-action="swipe-delete"]').evaluate((button: HTMLElement) => {
      button.click();
      button.click();
    });
    await page.clock.runFor(1000);
    await expect(card(page, "a")).toHaveCount(0);
    await expect(dividers(page)).toHaveText(["Afternoon"]);
    await page.clock.runFor(7000);
    await expect.poll(() => api.calls.filter((c) => c === "DELETE /logs/a").length).toBe(1);
    await expect(page.locator("#log-list")).not.toContainText("Apple");
  });

  test("the list closes up in one motion", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 9), log("b", "Bread", 10)];
    await openApp(page);
    await settled(page);
    await page.evaluate(() => {
      const w = window as unknown as { tops: number[]; moved: string[] };
      w.tops = [];
      w.moved = [];
      const going = document.querySelector('#log-list [data-id="b"]') as HTMLElement;
      const li = document.querySelector('#log-list [data-id="a"]') as HTMLElement;
      const ul = document.getElementById("log-list") as HTMLElement;
      going.addEventListener("transitionrun", (e) => e.target === going && w.moved.push(e.propertyName));
      const look = () => {
        w.tops.push(li.getBoundingClientRect().top - ul.getBoundingClientRect().top);
        requestAnimationFrame(look);
      };
      look();
    });
    await card(page, "b").locator('[data-action="swipe-delete"]').dispatchEvent("click");
    await expect(card(page, "b")).toHaveCount(0);
    await page.waitForTimeout(500);
    const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops);
    // The card itself shrinks away, rather than vanishing. Asked of the browser
    // rather than of the frames seen: a slow machine may draw none in between.
    expect(await page.evaluate(() => (window as unknown as { moved: string[] }).moved)).toContain("max-height");
    // Only ever upwards (the last card's collapse leaves its gap: allow it).
    const jumps = tops.slice(1).map((t, i) => t - (tops[i] as number));
    expect(Math.max(...jumps)).toBeLessThan(3);
    expect((tops[0] as number) - (tops.at(-1) as number)).toBeGreaterThan(80);
  });
});

test.describe("photos", () => {
  test("a scanned meal shows its photo, and a tap opens it full screen", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 9, { source: "ai" as Log["source"] }), log("b", "Bread", 10)];
    await openApp(page);
    await withPhotos(page, ["a"]);
    const img = card(page, "a").locator(".journal-card-photo");
    await expect(img).toHaveAttribute("src", /^blob:/);
    await expect(card(page, "a").locator(".journal-card-badge")).toHaveCount(0);
    await expect(card(page, "b").locator(".journal-card-photo")).toHaveCount(0);
    await settled(page);
    await img.click();
    await expect(page.locator("#photo-lightbox")).toBeVisible();
    await expect(page.locator(".photo-lightbox-name")).toHaveText("Apple");
    await expect(manual(page)).toBeHidden();
  });

  test("the photo is a dialog: Close, Escape and Back each close it and give the page back", async ({ page, api, consoleErrors }) => {
    api.logs = [log("a", "Apple", 9, { source: "ai" as Log["source"] })];
    await openApp(page);
    await withPhotos(page, ["a"]);
    await settled(page);
    const box = page.getByRole("dialog", { name: "Apple" });
    const open = async () => {
      await content(page, "a").locator(".journal-card-photo").click();
      await expect(box).toBeVisible();
      await expect(page.locator("#app")).toHaveClass(/no-scroll/);
    };
    await open();
    await expect(box).toHaveAttribute("aria-modal", "true");
    await expect(box.getByRole("button", { name: "Close" })).toBeFocused();
    // Tab stays in the dialog, not on the page under it.
    await page.keyboard.press("Tab");
    await expect(box.getByRole("button", { name: "Close" })).toBeFocused();
    await expect(box).toContainText("300 kcal");
    // Over the whole screen, not at the bottom of the page.
    const area = await box.boundingBox();
    const view = page.viewportSize();
    expect(area && view && [area.x, area.y, Math.round(area.width), Math.round(area.height)]).toEqual([0, 0, view?.width, view?.height]);
    await box.getByRole("button", { name: "Close" }).click();
    await expect(box).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    await expect(content(page, "a")).toBeFocused();

    await open();
    await page.keyboard.press("Escape");
    await expect(box).toBeHidden();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);

    // The system Back gesture closes the photo, and only the photo.
    await open();
    await page.goBack();
    await expect(box).toBeHidden();
    await expect(page.locator("#view-dashboard")).toBeVisible();
    await expect(page.locator("#app")).not.toHaveClass(/no-scroll/);
    expect(consoleErrors).toEqual([]);
  });

  test("signing out closes the photo", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 9, { source: "ai" as Log["source"] })];
    await openApp(page);
    await withPhotos(page, ["a"]);
    await settled(page);
    await content(page, "a").locator(".journal-card-photo").click();
    await expect(page.getByRole("dialog", { name: "Apple" })).toBeVisible();
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#logout-btn")).toBeAttached();
    await page.locator("#logout-btn").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Apple" })).toHaveCount(0);
    await expect(page.locator(".photo-lightbox:not([hidden])")).toHaveCount(0);
  });

  test("deleting one meal leaves the next one's photo whole", async ({ page, api }) => {
    await page.clock.install();
    api.logs = [log("a", "Apple", 9), log("b", "Bread", 10)];
    await openApp(page);
    await withPhotos(page, ["a", "b"]);
    await expect(page.locator("#log-list .is-inserted.journal-card:not(.is-divider)")).toHaveCount(0);
    const bread = card(page, "b").locator("img");
    const before = (await bread.getAttribute("src")) as string;
    await card(page, "a").locator('[data-action="swipe-delete"]').dispatchEvent("click");
    await page.clock.runFor(1000);
    await expect(card(page, "a")).toHaveCount(0);
    await page.clock.runFor(7000);
    await expect.poll(() => api.calls).toContain("DELETE /logs/a");
    // Every photo has a new address now; the old one is gone.
    await expect(bread).not.toHaveAttribute("src", before);
    await expect(bread).toHaveAttribute("src", /^blob:/);
  });
});

test.describe("nothing logged yet", () => {
  for (const [hour, line] of [[8, "A fresh page"], [14, "Nothing here yet"], [20, "A quiet one so far"]] as const)
    test(`at ${hour}: ${line}`, async ({ page, api: _api }) => {
      const at = new Date();
      at.setHours(hour, 0, 0, 0);
      await page.clock.setFixedTime(at);
      await openApp(page);
      await expect(page.locator("#journal-empty-line")).toHaveText(line);
      await expect(page.locator("#journal-empty-sub")).toHaveText("Anything you log today shows up here.");
      await expect(page.locator("#journal-empty-mark svg")).toHaveAttribute("width", "64");
      await expect(page.locator("#journal-empty-actions button")).toHaveText(["Scan your meal", "or describe it in words"]);
    });

  test("emptied, then logged to again", async ({ page, api }) => {
    api.logs = [log("a", "Apple", 9)];
    await openApp(page);
    await expect(names(page)).toHaveText(["Apple"]);
    await settled(page);
    await swipe(page, "a", -260);
    await expect(page.locator("#log-empty")).toBeVisible();
    await logFood(page, "Cake");
    await expect(names(page)).toHaveText(["Cake"]);
    await expect(page.locator("#log-empty")).toBeHidden();
  });
});

test("signed out, nothing of the list stays in the page", async ({ page, api }) => {
  api.logs = [log("a", "Secret snack", 9)];
  await openApp(page);
  await expect(names(page)).toHaveText(["Secret snack"]);
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect(list(page)).not.toContainText("Secret snack");
});

/** How many rows are kept on this device in one of its stores. */
const kept = (page: Page, store: string) =>
  page.evaluate(
    (store) =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open("ironlog-db");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const count = open.result.transaction(store).objectStore(store).count();
          count.onsuccess = () => {
            resolve(count.result);
            open.result.close();
          };
        };
      }),
    store,
  );

test("signed out, the suggestions are not the last account's", async ({ page, api }) => {
  api.logs = [log("a", "Secret snack", 9)];
  await openApp(page);
  await expect(page.locator("#food-name-options option")).not.toHaveCount(0);
  await expect.poll(() => kept(page, "foodNames")).toBeGreaterThan(0);
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#logout-btn").click();
  await expect(page.locator("#auth-screen")).toBeVisible();
  await expect(page.locator("#food-name-options option")).toHaveCount(0);
  await expect.poll(() => kept(page, "foodNames")).toBe(0);
});

test("deleting the account deletes its photos on this device", async ({ page, api }) => {
  api.logs = [log("a", "Apple", 9)];
  await openApp(page);
  await withPhotos(page, ["a"]);
  expect(await kept(page, "recentScans")).toBe(1);
  await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
  await page.locator("#delete-account-btn").evaluate((button: HTMLElement) => button.click());
  const confirm = page.locator("#delete-account-sheet");
  await confirm.getByLabel("Type DELETE to confirm").fill("delete");
  await confirm.getByRole("button", { name: "Delete my account forever" }).click();
  await expect(page.locator("#toast")).toContainText("Your account has been deleted.");
  await expect.poll(() => kept(page, "recentScans")).toBe(0);
});

test.describe("in Romanian", () => {
  test.use({ lang: "ro" });
  test("all of it", async ({ page, api }) => {
    api.logs = [log("e", "Supă", 20), log("m", "Ovăz", 8)];
    await openApp(page);
    await expect(dividers(page)).toHaveText(["Seară", "Dimineață"]);
    await expect(card(page, "e").locator(".journal-cal-unit")).toHaveText("calorii");
    await expect(card(page, "e").locator(".journal-card-time")).toHaveText("20:05");
    await expect(card(page, "e").locator(".journal-swipe-btn")).toHaveText(["Salvează", "Șterge"]);
  });
});
