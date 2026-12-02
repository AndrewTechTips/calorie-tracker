// The Train tab, ported to React one part at a time (UPGRADE_PLAN.md Phase
// 3.2), end to end on the production build against the mocked API. Each test
// pins a row of that part's parity checklist.
import type { Page } from "@playwright/test";
import { expect, type MockApi, openApp, test, workoutSession } from "./fixtures";

async function openTrain(page: Page) {
  await openApp(page);
  await page.locator('.nav-btn[data-view="train"]').click();
  await expect(page.locator("#view-train")).toBeVisible();
}

/** A week that trained chest twice, legs once and arms once, plus back sets
 *  from 11 days ago (outside the window). */
function seedWeek(api: MockApi) {
  api.sessions = [
    workoutSession("s1", 0, [
      ["Bench Press", "Chest"],
      ["Bench Press", "Chest"],
      ["Barbell Curl", "Arms"],
    ]),
    workoutSession("s2", 2, [
      ["Incline Dumbbell Press", "Chest"],
      ["Squat", "Legs"],
      ["Treadmill", "Cardio"],
    ]),
    workoutSession("s0", 11, [["Barbell Row", "Back"]]),
  ];
}

/** A point in the INTERIOR of `group`'s first drawn region (not on its
 *  outline) that the browser's own hit test resolves to that region, so a
 *  click there is a real tap in the middle of the muscle. An untrained region
 *  has no fill, so this only exists while the region hit-tests its interior
 *  whatever it is painted with. */
function pointOnRegion(page: Page, side: "front" | "back", group: string) {
  return page.evaluate(
    ([s, g]) => {
      const path = document.querySelector<SVGPathElement>(`.muscle-figure[data-side="${s}"] .muscle-region[data-group="${g}"]`);
      const ctm = path?.getScreenCTM();
      if (!path || !ctm) return null;
      path.closest(".muscle-figure")?.scrollIntoView({ block: "center", behavior: "instant" });
      const toUser = path.getScreenCTM()?.inverse();
      if (!toUser) return null;
      const box = path.getBoundingClientRect();
      let inside = 0;
      let own = 0;
      let point: { x: number; y: number } | null = null;
      for (let fy = 0.05; fy < 1; fy += 0.05) {
        for (let fx = 0.05; fx < 1; fx += 0.05) {
          const x = box.left + box.width * fx;
          const y = box.top + box.height * fy;
          const local = new DOMPoint(x, y).matrixTransform(toUser);
          if (!path.isPointInFill(local) || path.isPointInStroke(local)) continue;
          inside += 1;
          if (document.elementFromPoint(x, y) !== path) continue;
          own += 1;
          point ??= { x, y };
        }
      }
      // Almost all of the region's interior must be its own: a later shape
      // drawn across it would win the hit test there (the biceps once covered
      // the whole shoulder).
      return point && own / inside >= 0.9 ? point : null;
    },
    [side, group] as const,
  );
}

test.describe("muscle map", () => {
  test("nothing trained this week shows the empty state, not a grey body", async ({ page, api, consoleErrors }) => {
    api.sessions = [workoutSession("old", 9, [["Squat", "Legs"]])];
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await expect(card.locator("#muscle-map-empty")).toHaveText("Log a workout to see which muscles you've trained this week.");
    await expect(card.locator("#muscle-map-body")).toHaveCount(0);
    await expect(card.locator(".muscle-legend-chip")).toHaveCount(0);
    await expect(card.locator("#muscle-map-hint")).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
  });

  test("draws both sides, tints by the busiest group, and counts in the legend", async ({ page, api, consoleErrors }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await expect(card.locator(".muscle-figure-caption")).toHaveText(["Front", "Back"]);
    // Legend: six real buttons, name and set count as text, in a fixed order.
    const chips = card.locator(".muscle-legend-chip");
    await expect(chips).toHaveText(["Chest3", "Back0", "Legs1", "Shoulders0", "Arms1", "Core0"]);
    await expect(card.locator('.muscle-legend-chip[data-empty="true"]')).toHaveText(["Back0", "Shoulders0", "Core0"]);
    // Tint: relative to the busiest group (chest, 3 sets). Cardio counts for nothing.
    const intensity = (group: string) =>
      card.locator(`.muscle-region[data-group="${group}"]`).first().evaluate((n) => (n as SVGElement).style.getPropertyValue("--muscle-intensity"));
    expect(await intensity("Chest")).toBe("1");
    expect(Number(await intensity("Legs"))).toBeCloseTo(1 / 3, 5);
    expect(await intensity("Back")).toBe("0");
    await expect(card.locator('.muscle-region[data-group="Back"]').first()).toHaveAttribute("data-empty", "true");
    // Both halves of a mirrored muscle are drawn: two pectorals, one abdomen.
    await expect(card.locator('.muscle-figure[data-side="front"] .muscle-region[data-group="Chest"]')).toHaveCount(2);
    await expect(card.locator('.muscle-figure[data-side="front"] .muscle-region[data-group="Core"]')).toHaveCount(1);
    // The drawing is decorative; the legend is the control.
    await expect(card.locator(".muscle-figure-svg").first()).toHaveAttribute("aria-hidden", "true");
    await expect(card.locator("#muscle-map-hint")).toHaveText("Not trained this week: Back, Shoulders, Core");
    await expect(card.locator("#muscle-map-hint")).toHaveAttribute("data-tone", "warn");
    expect(consoleErrors).toEqual([]);
  });

  test("a legend chip opens the group's detail, and a second tap closes it", async ({ page, api }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    const chest = card.getByRole("button", { name: /^Chest/ });
    await expect(card.locator("#muscle-map-detail")).toHaveCount(0);
    await chest.click();
    await expect(chest).toHaveAttribute("aria-pressed", "true");
    const detail = card.locator("#muscle-map-detail");
    await expect(detail.locator(".muscle-detail-title")).toHaveText("Chest");
    await expect(detail.locator(".muscle-detail-meta")).toHaveText("3 sets this week · trained today");
    // Most-trained exercise first.
    await expect(detail.locator(".muscle-detail-list li")).toHaveText(["Bench Press2", "Incline Dumbbell Press1"]);
    await expect(card.locator('.muscle-region[data-group="Chest"]').first()).toHaveAttribute("data-selected", "true");

    // Another chip moves the selection.
    await card.getByRole("button", { name: /^Legs/ }).click();
    await expect(chest).toHaveAttribute("aria-pressed", "false");
    await expect(detail.locator(".muscle-detail-meta")).toHaveText("1 sets this week · last trained 2 days ago");

    await card.getByRole("button", { name: /^Legs/ }).click();
    await expect(card.locator("#muscle-map-detail")).toHaveCount(0);
    await expect(card.locator('.muscle-legend-chip[aria-pressed="true"]')).toHaveCount(0);
  });

  test("an untrained group says when it was last trained", async ({ page, api }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await card.getByRole("button", { name: /^Back/ }).click();
    const detail = card.locator("#muscle-map-detail");
    await expect(detail.locator(".muscle-detail-meta")).toHaveText("0 sets this week · last trained 11 days ago");
    await expect(detail.locator(".muscle-detail-none")).toHaveText("Nothing logged for this group in the last 7 days.");
    await card.getByRole("button", { name: /^Shoulders/ }).click();
    await expect(detail.locator(".muscle-detail-meta")).toHaveText("0 sets this week · not trained yet");
  });

  test("every group is tappable on the drawing, trained or not", async ({ page, api }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    const groups: [string, "front" | "back"][] = [
      ["Chest", "front"],
      ["Shoulders", "front"],
      ["Arms", "front"],
      ["Core", "front"],
      ["Legs", "front"],
      ["Back", "back"],
      ["Shoulders", "back"],
      ["Core", "back"],
    ];
    for (const [group, side] of groups) {
      // Polled: the tab's entrance transition briefly takes the view out of
      // hit testing.
      await expect.poll(() => pointOnRegion(page, side, group), { message: `${group} (${side}) has a tappable point` }).not.toBeNull();
      const point = await pointOnRegion(page, side, group);
      if (!point) continue;
      await page.mouse.click(point.x, point.y);
      await expect(card.locator(".muscle-detail-title")).toHaveText(group);
      // A second tap on the same group clears it, so the next one starts clean.
      await page.mouse.click(point.x, point.y);
      await expect(card.locator("#muscle-map-detail")).toHaveCount(0);
    }
  });

  test("every group covered reads as done", async ({ page, api }) => {
    api.sessions = [
      workoutSession("s1", 1, [
        ["Bench Press", "Chest"],
        ["Barbell Row", "Back"],
        ["Squat", "Legs"],
        ["Overhead Press", "Shoulders"],
        ["Barbell Curl", "Arms"],
        ["Plank", "Core"],
      ]),
    ];
    await openTrain(page);
    const hint = page.locator("#muscle-map-hint");
    await expect(hint).toHaveText("Every muscle group covered this week.");
    await expect(hint).toHaveAttribute("data-tone", "ok");
    await expect(page.locator('.muscle-legend-chip[data-empty="true"]')).toHaveCount(0);
  });

  test("follows a deleted session and its undo without leaving the tab", async ({ page, api }) => {
    api.sessions = [workoutSession("s1", 0, [["Bench Press", "Chest"]])];
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await expect(card.locator(".muscle-legend-chip").first()).toHaveText("Chest1");
    await card.locator(".muscle-legend-chip").first().click();
    await expect(card.locator("#muscle-map-detail")).toBeVisible();
    await page.locator('#train-recent-list .log-item[data-id="s1"]').click();
    await page.locator("#wd-delete-session-btn").click();
    await expect(card.locator("#muscle-map-empty")).toBeVisible();
    await page.locator("#toast-action").click();
    await expect(card.locator(".muscle-legend-chip").first()).toHaveText("Chest1");
    // An emptied week clears the selection, as the legacy map did.
    await expect(card.locator("#muscle-map-detail")).toHaveCount(0);
    // The undo kept the session, so nothing was deleted on the server.
    expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });
});

test.describe("muscle map in Romanian", () => {
  test.use({ lang: "ro" });
  test("labels, counts and the hint follow the language", async ({ page, api }) => {
    seedWeek(api);
    await openTrain(page);
    const card = page.locator("#train-muscle-map");
    await expect(card.locator(".muscle-figure-caption").first()).toHaveText("Față");
    await expect(card.locator(".muscle-legend-chip").nth(2)).toHaveText("Picioare1");
    await card.locator(".muscle-legend-chip").first().click();
    await expect(card.locator(".muscle-detail-meta")).toHaveText("3 seturi săptămâna asta · lucrat azi");
    await expect(card.locator("#muscle-map-hint")).toContainText("Nelucrate săptămâna aceasta:");
  });
});
