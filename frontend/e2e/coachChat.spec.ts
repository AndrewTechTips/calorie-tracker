// The AI Coach sheet: its chat, the quick questions, Ollie's pet HUD and the
// help panel. The 3D model is not under test
// here; its speech bubble is read as text.
import type { Page } from "@playwright/test";
import type { components } from "../src/api/schema";
import { expect, OPENINGS, openApp, test, USER_ID } from "./fixtures";

type Schemas = components["schemas"];

const sheet = (page: Page) => page.locator("#ai-coach-sheet");
const ollieSays = (page: Page) => page.locator("#ollie-speech-bubble-text");
const userSays = (page: Page) => page.locator("#ollie-user-bubble");
const input = (page: Page) => page.locator("#ai-coach-chat-input");
const send = (page: Page) => page.locator("#ai-coach-chat-send-btn");
const chips = (page: Page) => page.locator("#ai-coach-suggestions .ai-coach-suggestion-chip");
const chats = (api: { writes: { key: string; body: unknown }[] }) => api.writes.filter((w) => w.key === "POST /coach/chat").map((w) => w.body);
const TODAY = new Date().toISOString().slice(0, 10);

async function openCoach(page: Page) {
  await page.locator("#status-banner").click();
  await expect(sheet(page)).toBeVisible({ timeout: 10_000 });
}

async function closeCoach(page: Page) {
  await page.locator(".ollie-3d-close").click();
  await expect(sheet(page)).toBeHidden();
}

/** A finger on him, `up` metres from the ground: 0.35 is his belly, 0.85 his
 *  face, 1.2 his forehead. */
async function finger(page: Page, type: "pointerdown" | "pointerup", up: number) {
  await page.locator("#ollie-3d-model").evaluate(
    (e, [type, up]) => {
      const him = e as HTMLElement & { getCameraOrbit(): { radius: number }; getFieldOfView(): number; getCameraTarget(): { x: number; y: number } };
      const box = him.getBoundingClientRect();
      const scale = box.height / (2 * him.getCameraOrbit().radius * Math.tan((him.getFieldOfView() * Math.PI) / 360));
      const clientX = box.left + box.width / 2 - him.getCameraTarget().x * scale;
      const clientY = box.top + box.height / 2 - (up - him.getCameraTarget().y) * scale;
      him.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "touch", clientX, clientY }));
    },
    [type, up] as const,
  );
}

async function isThere(page: Page) {
  const model = page.locator("#ollie-3d-model");
  await expect.poll(() => model.evaluate((e) => (e as unknown as { loaded?: boolean }).loaded === true), { timeout: 40_000 }).toBe(true);
}

/** He is there, and is poked in the face: what he says then is up from now. On
 *  a slow machine he takes long to arrive. */
async function poke(page: Page) {
  await isThere(page);
  await finger(page, "pointerdown", 0.85);
  await finger(page, "pointerup", 0.85);
}

/** Today's opening insight lands after Ollie's short "typing" beat. */
async function settled(page: Page) {
  await expect(ollieSays(page)).not.toBeEmpty({ timeout: 10_000 });
  // Drawn by the processor here, Ollie in 3D can hold the page up for long.
  await expect(input(page)).toBeEnabled({ timeout: 30_000 });
}

// Not loaded: the model is not under test here, and drawing it in software (a
// CI machine has no GPU) starved the page until these tests timed out.
test.beforeEach(({ page }) => page.route("**/ollie-*.glb", (route) => route.abort()));

test.describe("the AI Coach", () => {
  test("opens with today's insight, the quick questions, the recap chip and the hint", async ({ page, api: _api }) => {
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await expect(ollieSays(page)).toHaveText(OPENINGS);
    await expect(chips(page)).toHaveText([
      "How much can I still eat?",
      "How's my streak?",
      "How's my week going?",
      "Have I had enough water?",
      "What had the most calories today?",
      "Where's my weight heading?",
      "My weekly recap",
    ]);
    await expect(page.locator("#ai-coach-chat-remaining")).toHaveText(
      "Ask me anything, or pick a question.",
    );
    await expect(input(page)).toHaveAttribute("placeholder", "Write to me…");
  });

  for (const [what, blocked] of [
    ["his model not loading", "**/ollie-*.glb"],
    ["the 3D library not loading", "**/model-viewer.min.js"],
  ] as const) test(`${what} does not take away what he says`, async ({ page, api }) => {
    await page.route(blocked, (route) => route.abort());
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).fill("Hello");
    await send(page).click();
    await expect.poll(() => chats(api).length).toBe(1);
    const bubble = page.locator("#ollie-speech-bubble");
    await expect(ollieSays(page)).toHaveText("Reply 1");
    await expect(bubble).toBeVisible();
    // On the screen, all of it, and not under the chat.
    const box = await bubble.boundingBox();
    const dock = await page.locator("#ollie-dock-root").boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    expect(box?.y).toBeGreaterThan(0);
    if (dock?.height) expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(dock.y + 1);
  });

  test("a quick question is answered on the device, from today's numbers", async ({ page, api }) => {
    api.logs = [
      {
        id: "t1",
        food_name: "Pasta",
        weight_g: 300,
        calories: 700,
        protein: 25,
        carbs: 100,
        fats: 15,
        fiber: 4,
        source: "manual",
        log_date: TODAY,
        logged_at: new Date().toISOString(),
      } as Schemas["DailyLogResponse"],
    ];
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await chips(page).first().click();
    await expect(userSays(page)).toHaveText("How much can I still eat?");
    await expect(userSays(page)).toBeVisible();
    await expect(ollieSays(page)).toContainText("1,500 kcal left", { timeout: 10_000 });
    await expect(ollieSays(page)).toContainText("out of 2,200 today");
    await expect(chips(page).nth(1)).toBeEnabled();
    await chips(page).nth(4).click();
    await expect(ollieSays(page)).toContainText("Pasta", { timeout: 10_000 });
    expect(chats(api)).toHaveLength(0);
  });

  test("a typed question goes to the AI with the conversation so far; the reply and what is left show", async ({ page, api }) => {
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).fill("  Can I have pizza?  ");
    await send(page).click();
    await expect(userSays(page)).toHaveText("Can I have pizza?");
    await expect(input(page)).toHaveValue("");
    await expect(ollieSays(page)).toHaveText("Reply 1");
    await expect(page.locator("#ai-coach-chat-remaining")).toHaveText("Messages left today: 9");
    await input(page).fill("And tomorrow?");
    await input(page).press("Enter");
    await expect(ollieSays(page)).toHaveText("Reply 2");
    expect(chats(api)).toEqual([
      { message: "Can I have pizza?", history: [], language: "en" },
      {
        message: "And tomorrow?",
        history: [
          { role: "user", content: "Can I have pizza?" },
          { role: "coach", content: "Reply 1" },
        ],
        language: "en",
      },
    ]);
  });

  test("Shift+Enter is a new line, an empty question is not sent", async ({ page, api }) => {
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).press("Enter");
    await input(page).fill("   ");
    await send(page).click();
    await input(page).fill("line one");
    await input(page).press("Shift+Enter");
    await input(page).type("line two");
    await expect(input(page)).toHaveValue("line one\nline two");
    await page.waitForTimeout(300);
    expect(chats(api)).toHaveLength(0);
  });

  test("after the day's last message he still answers what he knows", async ({ page, api }) => {
    api.chatRemaining = 0;
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).fill("One more?");
    await send(page).click();
    await expect(ollieSays(page)).toHaveText("Reply 1");
    await expect(page.locator("#ai-coach-chat-remaining")).toHaveText(
      "Today's messages are used up. I can still answer questions about the app.",
    );
    await expect(input(page)).toBeEnabled();
    await input(page).fill("how do i save a meal");
    await send(page).click();
    await expect(ollieSays(page)).toContainText("Your Pantry");
    expect(chats(api)).toHaveLength(1);
  });

  test("a failed question says why, and the field works again", async ({ page, api }) => {
    api.failing.add("POST /coach/chat");
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).fill("Hello?");
    await send(page).click();
    await expect(ollieSays(page)).toHaveText("I didn't catch that, it got lost on the way. Say it again?");
    await expect(input(page)).toBeEnabled();
  });

  // What a typed question he knows is answered with, and where its button leads.
  for (const [asked, says, button, there] of [
    ["How do I add a meal?", "Snap a Meal", "Snap a meal", "#scan-sheet"],
    ["how do i delete a meal", "Swipe the meal left", "Today's journal", "#journal-root"],
    ["where do i add my weight", "under weight", "My weight", "#progress-weight-root"],
    ["how do i delete water", "the water window", "Water", "#water-sheet"],
    ["how do i turn off notifications", "under notifications", "Settings", "#push-master-toggle"],
    ["how many photos do i have left", "AI Limits", "Settings", "#settings-sheet"],
    ["how do i start fasting", "I'll keep count", "Intermittent fasting", "#fasting-sheet"],
    ["how do i make a routine", "give it a day", "Routines", "#routines-sheet"],
    ["how do i add running", "what you did", "Cardio", "#cardio-sheet"],
  ] as const) test(`"${asked}" is answered without the AI, and its button goes there`, async ({ page, api }) => {
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).fill(asked);
    await send(page).click();
    await expect(ollieSays(page)).toContainText(says, { timeout: 10_000 });
    const go = page.locator(".ollie-speech-go");
    await expect(go).toHaveText(button);
    await go.dispatchEvent("click");
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator(there)).toBeInViewport({ timeout: 10_000 });
    expect(chats(api)).toHaveLength(0);
  });

  test("asked about his clothes, his button opens the wardrobe beside him", async ({ page, api }) => {
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).fill("where do you get clothes");
    await send(page).click();
    await page.locator(".ollie-speech-go").dispatchEvent("click");
    await expect(page.locator("#ollie-wardrobe")).toBeVisible();
    await expect(sheet(page)).toBeVisible();
    expect(chats(api)).toHaveLength(0);
  });

  test("somebody in danger is told where help is when the AI is down", async ({ page, api }) => {
    api.failing.add("POST /coach/chat");
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).fill("i want to kill myself");
    await send(page).click();
    await expect(ollieSays(page)).toContainText("112");
    // It does not fade away like the rest.
    await page.waitForTimeout(10_000);
    await expect(page.locator("#ollie-speech-bubble")).toBeVisible();
  });

  test("reset starts the conversation over, with a fresh insight", async ({ page, api }) => {
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).fill("First");
    await send(page).click();
    await expect(ollieSays(page)).toHaveText("Reply 1");
    await page.locator("#ai-coach-chat-reset-btn").click();
    await expect(userSays(page)).toBeHidden();
    await expect(page.locator("#ai-coach-chat-remaining")).toHaveText(
      "Ask me anything, or pick a question.",
    );
    await expect(ollieSays(page)).toHaveText(OPENINGS, { timeout: 10_000 });
    await expect(input(page)).toBeEnabled({ timeout: 10_000 });
    await input(page).fill("Again");
    await send(page).click();
    await expect(ollieSays(page)).toHaveText("Reply 2");
    expect((chats(api)[1] as { history: unknown[] }).history).toEqual([]);
  });

  test("the recap chip opens the week on top", async ({ page, api }) => {
    api.recap = {
      week_start: "2026-11-23",
      week_end: "2026-11-29",
      caption: "",
      insights: [],
      metrics: {
        headline: { kind: "quiet", value: 0 },
        spark: [],
        target_calories: 2200,
        target_protein: 0,
        target_water_ml: 0,
        days_logged: 0,
        days_adherent: 0,
        adherence_pct: 0,
        avg_calories: 0,
        avg_protein: 0,
        avg_water_ml: 0,
        protein_hit_days: 0,
        water_hit_days: 0,
        window_days: 7,
        streak: 0,
        weigh_ins: 0,
        baseline_days: 0,
      },
    };
    await openApp(page);
    await openCoach(page);
    await chips(page).last().click();
    await expect(page.locator("#weekly-recap-sheet")).toBeVisible();
  });
});

test.describe("the AI Coach, in flight", () => {
  test("a reply still on its way when the conversation is reset lands nowhere", async ({ page, api }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openApp(page);
    // Registered after the fixture's, so it answers first: holds the reply.
    await page.route(/\/coach\/chat$/, async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      api.writes.push({ key: "POST /coach/chat", body: route.request().postDataJSON() });
      await held;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ reply: "Stale reply", messages_remaining_today: 3 }),
      });
    });
    await openCoach(page);
    await settled(page);
    await input(page).fill("Slow question");
    await send(page).click();
    await expect(input(page)).toBeDisabled();
    await page.locator("#ai-coach-chat-reset-btn").click();
    await settled(page);
    const fresh = await ollieSays(page).textContent();
    release();
    await page.waitForResponse(/\/coach\/chat$/);
    await page.waitForTimeout(300);
    await expect(ollieSays(page)).toHaveText(fresh ?? "");
    await expect(page.locator("#ai-coach-chat-remaining")).toHaveText(
      "Ask me anything, or pick a question.",
    );
    await expect(input(page)).toBeEnabled();
  });
});

test.describe("Ollie's pet HUD", () => {
  test("hearts, mood and today's hunger and hydration", async ({ page, api }) => {
    api.pet = { hearts: 3, mood: "content", max_hearts: 4 };
    api.logs = [
      {
        id: "t1",
        food_name: "Pasta",
        weight_g: 300,
        calories: 1100,
        protein: 25,
        carbs: 100,
        fats: 15,
        fiber: 4,
        source: "manual",
        log_date: TODAY,
        logged_at: new Date().toISOString(),
      } as Schemas["DailyLogResponse"],
    ];
    // Before 10:00 the mood is the hearts' alone.
    await page.clock.setFixedTime(new Date(`${TODAY}T08:00:00`));
    await openApp(page);
    await openCoach(page);
    await expect(page.locator("#ollie-pet-hearts > *")).toHaveCount(4);
    await expect(page.locator("#ollie-pet-hearts > .is-full")).toHaveCount(3);
    await expect(page.locator("#ollie-pet-mood")).toHaveText("Doing alright");
    await expect(page.locator("#ollie-pet-hunger-fill")).toHaveAttribute("style", /width: 50%/);
    await expect(page.locator("#ollie-pet-hydration-fill")).toHaveAttribute("style", /width: 0%/);
  });

  test("a poke recalls the last log, counts for the milestones, and a tap on his bubble dismisses it", async ({ page, api: _api }) => {
    test.slow();
    // This one needs him: a bubble with no model to hang from stays hidden.
    await page.unroute("**/ollie-*.glb");
    await openApp(page);
    await page.locator("#water-add-btn").click();
    await openCoach(page);
    // The model's src is set once the sheet is up (it starts released). Drawing
    // him without a graphics card then holds the page for several seconds.
    await expect(page.locator("#ollie-3d-model")).toHaveAttribute("src", /ollie-[\w-]{8}\.glb$/, { timeout: 30_000 });
    await poke(page);
    await expect(ollieSays(page)).toContainText("ml earlier? Still doing their thing.", { timeout: 15_000 });
    const bubble = page.locator("#ollie-speech-bubble");
    await expect(bubble).toBeVisible();
    // model-viewer moves the hotspot every frame, so it is never "stable"
    // enough for a real click.
    await bubble.dispatchEvent("click");
    await expect(bubble).toBeHidden();
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), `ollieTapCount:${USER_ID}`)).toBe("1");
  });

  test("touched, he answers for the place: the belly tickles, the head likes to be stroked", async ({ page, api: _api }) => {
    test.slow();
    await page.unroute("**/ollie-*.glb");
    await openApp(page);
    await openCoach(page);
    await isThere(page);
    await settled(page);
    // Asked again until heard: while he is still busy, a touch is let go.
    await expect(async () => {
      await finger(page, "pointerdown", 0.35);
      await finger(page, "pointerup", 0.35);
      await expect(ollieSays(page)).toHaveText(/tickles|belly/, { timeout: 1000 });
    }).toPass({ timeout: 40_000 });
    // Stroked, he has a word only once the last one is gone.
    await page.locator("#ollie-speech-bubble").dispatchEvent("click");
    await expect(page.locator("#ollie-speech-bubble")).toBeHidden();
    await expect(async () => {
      await finger(page, "pointerdown", 1.2);
      await expect(page.locator(".ollie-love").first()).toBeAttached({ timeout: 2500 });
    }).toPass({ timeout: 40_000 });
    await finger(page, "pointerup", 1.2);
    await expect(ollieSays(page)).toHaveText(/Right there|almost asleep/);
  });

  test("his picture is taken in his clothes and handed to the phone to send", async ({ page, api, consoleErrors }) => {
    test.slow();
    await page.unroute("**/ollie-*.glb");
    api.pet = { ...api.pet, owned: ["crown", "santa", "beanie", "duck"], worn: { head: "crown" } };
    await page.addInitScript(() => {
      const w = window as unknown as { __sent: unknown[] };
      w.__sent = [];
      Object.defineProperty(navigator, "canShare", { value: () => true });
      Object.defineProperty(navigator, "share", {
        value: async ({ files, title }: { files: File[]; title: string }) => {
          const image = await createImageBitmap(files[0] as File);
          const look = new OffscreenCanvas(image.width, image.height).getContext("2d") as OffscreenCanvasRenderingContext2D;
          look.drawImage(image, 0, 0);
          // His belly, where he stands in it: he is there, and not only his grove.
          const [r = 0, g = 0, b = 0] = look.getImageData(540, 1105 - 180, 1, 1).data;
          w.__sent.push([files[0]?.name, image.width, image.height, title, Math.min(r, g, b) > 150 && r >= b]);
        },
      });
    });
    await openApp(page);
    await openCoach(page);
    await isThere(page);
    await page.locator("#ollie-wardrobe-btn").click();
    await page.locator("#ollie-camera").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __sent: unknown[] }).__sent), { timeout: 30_000 }).toEqual([["ollie.jpg", 1080, 1350, "Ollie", true]]);
    await expect(page.locator("#ollie-camera")).toHaveAttribute("aria-disabled", "false");
    expect(consoleErrors).toEqual([]);
  });

  test("his sounds are off until asked for, and then only his", async ({ page, api, consoleErrors }) => {
    test.slow();
    await page.unroute("**/ollie-*.glb");
    api.pet = { ...api.pet, owned: ["santa", "beanie", "duck"] };
    await page.addInitScript(() => {
      const w = window as unknown as { __notes: number };
      w.__notes = 0;
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (...args) {
        w.__notes++;
        return start.apply(this, args);
      };
    });
    const notes = () => page.evaluate(() => (window as unknown as { __notes: number }).__notes);
    await openApp(page);
    await openCoach(page);
    await isThere(page);
    await poke(page);
    expect(await notes()).toBe(0);
    await page.locator("#ollie-help-btn").click();
    await expect(page.locator("#ollie-sounds")).toHaveAttribute("aria-checked", "false");
    await page.locator("#ollie-sounds").click();
    // Heard at once.
    await expect.poll(notes).toBeGreaterThan(0);
    await page.locator("#ollie-help-got-it").click();
    await page.reload();
    await openCoach(page);
    await page.locator("#ollie-help-btn").click();
    await expect(page.locator("#ollie-sounds")).toHaveAttribute("aria-checked", "true");
    await page.locator("#ollie-sounds").click();
    await page.locator("#ollie-help-got-it").click();
    const before = await notes();
    await isThere(page);
    await poke(page);
    expect(await notes()).toBe(before);
    expect(consoleErrors).toEqual([]);
  });

  test("on a wide screen his line is not covered by the hearts and meters", async ({ page, api: _api }) => {
    test.slow();
    await page.unroute("**/ollie-*.glb");
    await page.setViewportSize({ width: 1280, height: 623 });
    await openApp(page);
    await openCoach(page);
    await poke(page);
    await expect(page.locator("#ollie-speech-bubble")).toBeVisible({ timeout: 15_000 });
    // (Hung on him a frame after it is there.)
    const gap = () =>
      page.evaluate(() => {
        const box = (selector: string) => (document.querySelector(selector) as Element).getBoundingClientRect();
        return box("#ollie-speech-bubble").left - box(".ollie-pet-hud").right;
      });
    await expect.poll(gap).toBeGreaterThan(0);
  });

  test("on a phone on its side an answer with a button is whole, clear of the hearts", async ({ page, api: _api }) => {
    test.slow();
    await page.unroute("**/ollie-*.glb");
    await page.setViewportSize({ width: 667, height: 375 });
    await openApp(page);
    await openCoach(page);
    await isThere(page);
    await settled(page);
    await input(page).fill("where do these calories come from");
    await send(page).click();
    await expect(page.locator(".ollie-speech-go")).toBeVisible({ timeout: 15_000 });
    const room = () =>
      page.evaluate(() => {
        const box = (selector: string) => (document.querySelector(selector) as Element).getBoundingClientRect();
        const line = box("#ollie-speech-bubble");
        return Math.min(line.top, line.left - box(".ollie-pet-hud").right);
      });
    await expect.poll(room, { timeout: 15_000 }).toBeGreaterThanOrEqual(0);
  });

  test("on a bad day he rests sleepy", async ({ page, api }) => {
    test.slow();
    await page.unroute("**/ollie-*.glb");
    api.pet = { hearts: 1, mood: "worried", max_hearts: 4 };
    await page.clock.setFixedTime(new Date(`${TODAY}T08:00:00`));
    await openApp(page);
    await openCoach(page);
    await expect(page.locator("#ollie-pet-mood")).toHaveText("A bit sleepy");
    // Once he has said hello and his opening line.
    const clip = () => page.locator("#ollie-3d-model").evaluate((e) => (e as unknown as { animationName?: string }).animationName);
    await expect.poll(clip, { timeout: 60_000 }).toBe("tired");
  });

  test("the help panel: what hearts mean, and four ways to close it", async ({ page, api }) => {
    // Four open/close rounds over a live 3D scene: slow on a busy machine.
    test.slow();
    api.pet = { hearts: 4, mood: "happy", max_hearts: 5 };
    await openApp(page);
    await openCoach(page);
    const help = page.locator("#ollie-help-overlay");
    // As many hearts as the server says he can have.
    await expect(page.locator("#ollie-pet-hearts > *")).toHaveCount(5);
    await expect(page.locator("#ollie-pet-hearts > .is-full")).toHaveCount(4);
    for (const close of ["#ollie-help-close", "#ollie-help-got-it", "backdrop", "Escape"]) {
      await page.locator("#ollie-help-btn").click();
      await expect(help).toBeVisible();
      await expect(page.locator("#ollie-help-title")).toHaveText("How Ollie works");
      await expect(page.locator("#ollie-help-hearts-body")).toContainText("He has 5.");
      await expect(page.locator("#ollie-help-close")).toBeFocused();
      if (close === "backdrop") await help.click({ position: { x: 5, y: 5 } });
      else if (close === "Escape") await page.keyboard.press("Escape");
      else await page.locator(close).click();
      await expect(help).toBeHidden();
      await expect(sheet(page)).toBeVisible();
      // Focus goes back to the button that opened it.
      await expect(page.locator("#ollie-help-btn")).toBeFocused();
    }
  });
});

test.describe("the AI Coach in Romanian", () => {
  test.use({ lang: "ro" });
  test("chips, hint and the request follow the language", async ({ page, api }) => {
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await expect(chips(page).first()).not.toHaveText("How much can I still eat?");
    await input(page).fill("Salut");
    await send(page).click();
    await expect(ollieSays(page)).toHaveText("Reply 1");
    expect((chats(api)[0] as { language: string }).language).toBe("ro");
  });
});

test.describe("the AI Coach at sign-out", () => {
  test("the conversation does not carry over to the next account", async ({ page, api }) => {
    await openApp(page);
    await openCoach(page);
    await settled(page);
    await input(page).fill("Private question");
    await send(page).click();
    await expect(ollieSays(page)).toHaveText("Reply 1");
    await closeCoach(page);
    await page.locator("#settings-btn").evaluate((button: HTMLElement) => button.click());
    await page.locator("#logout-btn").click();
    await expect(page.locator("#auth-screen")).toBeVisible();
    await expect(userSays(page)).not.toHaveText("Private question");
    await expect(page.locator("#ollie-speech-bubble")).toBeHidden();
    await expect(ollieSays(page)).toHaveText("");
    expect(chats(api)).toHaveLength(1);
  });
});
