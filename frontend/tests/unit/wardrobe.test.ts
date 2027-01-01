import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as progress from "../../src/i18n/chunks/progress";
import { MILESTONE_DEFINITIONS } from "../../src/progress/milestonesMath";

const api = vi.hoisted(() => ({ updateWardrobe: vi.fn() }));
vi.mock("../../src/api/api", () => ({ api }));

const store = new Map<string, string>();
beforeEach(() => {
  vi.resetModules();
  // Spring: nothing is given out for the season.
  vi.useFakeTimers({ now: new Date(2027, 3, 10, 12) });
  store.clear();
  api.updateWardrobe.mockReset().mockResolvedValue({});
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => {
  vi.useRealTimers();
});

const NONE = { owned: [], worn: {} };
async function visit(account = "alice") {
  const { setAccount } = await import("../../src/data/accountStorage");
  const wardrobe = await import("../../src/coach/wardrobe");
  setAccount(account);
  return { ...wardrobe, setAccount, now: wardrobe.getWardrobe };
}
const sent = () => vi.advanceTimersByTimeAsync(1000);

describe("the list", () => {
  it("each thing comes with a badge that exists, for the same amount, in three places", async () => {
    const { THINGS, earnedWith } = await visit();
    const of = { taps: "ollieTapCount", savedMeals: "savedMealsCount", bestStreak: "bestStreak", workouts: "workoutsCount", meals: "logsCount", measurements: "measurementsCount", fiberDays: "fiberStreak", waterDays: "waterStreak", careDays: "petCareStreak" } as const;
    const none = { taps: 0, savedMeals: 0, bestStreak: 0, workouts: 0, meals: 0, measurements: 0, fiberDays: 0, waterDays: 0, careDays: 0 };
    const empty = Object.fromEntries(Object.values(of).map((key) => [key, 0]));
    for (const thing of THINGS) {
      if (thing.season) continue;
      const badge = MILESTONE_DEFINITIONS.find(({ key }) => key === thing.badge);
      expect(badge?.target, thing.badge).toBe(thing.target);
      const stats = { ...empty, [of[thing.of]]: thing.target } as never;
      expect(badge?.value(stats), thing.badge).toBe(thing.target);
      expect(earnedWith({ ...none, [thing.of]: thing.target }, "04-10")).toContain(thing.id);
    }
    expect(new Set(THINGS.map(({ place }) => place))).toEqual(new Set(["head", "face", "body", "hand"]));
  });

  it("is the server's, has a drawing, a 3D model, and words in both languages", async () => {
    const { THINGS } = await visit();
    const server = readFileSync("../backend/services/wardrobe.py", "utf8");
    const html = readFileSync("index.html", "utf8");
    const glb = readFileSync("src/coach/ollie.glb");
    const nodes = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()).nodes.map(({ name }: { name: string }) => name);
    for (const { id, place, season } of THINGS) {
      const line = server.split("\n").find((l) => l.trim().startsWith(`"${place}": (`));
      expect(line).toContain(`"${id}"`);
      expect(html).toContain(`id="wear-${id}"`);
      expect(nodes.some((name: string) => name === `wear_${id}`), id).toBe(true);
      for (const words of [progress.en, progress.ro]) {
        expect(words.wardrobe.things[id]).toBeTruthy();
        expect(words.wardrobe.say[id]).toBeTruthy();
        if (season) expect((words.wardrobe.season as Record<string, string>)[id]).toBeTruthy();
      }
    }
    expect(server.match(/^ {4}"\w+": \((.*)\),$/gm)?.join().match(/"\w+"[,)]/g)).toHaveLength(THINGS.length);
  });
});

describe("what is his", () => {
  it("nothing is news until the server has said what he already has", async () => {
    const w = await visit();
    w.checkBadges({ taps: 3, bestStreak: 8 });
    expect(w.now()).toMatchObject({ owned: [], fresh: [] });
    w.hearWardrobe({ owned: ["flower", "scarf"], worn: { head: "flower" } });
    expect(w.now()).toMatchObject({ owned: ["flower", "scarf", "medal"], fresh: ["medal"], worn: { head: "flower" } });
    await sent();
    expect(api.updateWardrobe).toHaveBeenCalledExactlyOnceWith({ owned: ["flower", "scarf", "medal"], worn: { head: "flower" } });
  });

  it("tells the news once, and what was earned stays when what it was for is gone", async () => {
    const w = await visit();
    const news = vi.fn();
    w.setNewsResponder(news);
    w.hearWardrobe(NONE);
    w.checkBadges({ savedMeals: 5 });
    w.checkBadges({ savedMeals: 6 });
    w.checkBadges({ savedMeals: 0 });
    expect(news).toHaveBeenCalledTimes(1);
    expect(w.now().owned).toEqual(["chef"]);
  });

  it("a present of the season is for whoever comes by in it, New Year or not, and stays", async () => {
    const { THINGS, inSeason, ...w } = await visit();
    const season = THINGS.find(({ id }) => id === "santa")?.season as [string, string];
    expect(["11-30", "12-01", "12-31", "01-01", "01-07", "01-08", "07-10"].map((day) => inSeason(season, day))).toEqual([false, true, true, true, true, false, false]);
    expect(inSeason(["03-01", "04-30"], "04-30") && !inSeason(["03-01", "04-30"], "05-01")).toBe(true);
    w.hearWardrobe(NONE);
    expect(w.now().owned).toEqual([]);
    vi.setSystemTime(new Date(2027, 11, 24, 23, 59));
    w.hearWardrobe(NONE);
    expect(w.now()).toMatchObject({ owned: ["santa"], fresh: ["santa"] });
    vi.setSystemTime(new Date(2028, 3, 1));
    w.checkBadges({ taps: 1 });
    expect(w.now().owned).toEqual(["flower", "santa"]);
    // One follows the other, with no day for both, and a leap year's last one in it.
    expect(["01-07", "01-08", "02-29", "03-01", "05-31", "06-01", "08-31", "09-01"].map((day) => w.earnedWith(w.now().counts, day).filter((id) => id !== "flower").join())).toEqual(["santa", "beanie", "beanie", "", "", "duck", "duck", ""]);
  });

  it("glasses go with any hat, in the same tab", async () => {
    const { THINGS, tabOf, ...w } = await visit();
    w.hearWardrobe({ owned: ["crown", "sunglasses"], worn: { head: "crown" } });
    w.putOn("sunglasses");
    expect(w.now().worn).toEqual({ head: "crown", face: "sunglasses" });
    expect(THINGS.filter((one) => tabOf(one) === "head").map(({ id }) => id)).toContain("sunglasses");
  });

  it("goes on and off with a tap, one thing in each place, and is sent once they stop", async () => {
    const w = await visit();
    w.hearWardrobe({ owned: ["flower", "chef", "cape"], worn: {} });
    expect(w.putOn("flower")).toBe(true);
    expect(w.putOn("cape")).toBe(true);
    expect(w.putOn("chef")).toBe(true);
    expect(w.now().worn).toEqual({ head: "chef", body: "cape" });
    expect(w.putOn("chef")).toBe(false);
    await sent();
    expect(api.updateWardrobe).toHaveBeenCalledTimes(1);
    expect(api.updateWardrobe.mock.lastCall?.[0].worn).toEqual({ head: null, body: "cape" });
  });

  it("what is not his is only tried on, over what he wears, and gone when it closes", async () => {
    const w = await visit();
    w.hearWardrobe({ owned: ["flower"], worn: { head: "flower" } });
    w.setWardrobeOpen(true);
    expect(w.putOn("crown")).toBe(true);
    expect(w.lookOf(w.now())).toEqual({ head: "crown" });
    expect(w.now().worn).toEqual({ head: "flower" });
    // His own again, with one tap, and still on.
    expect(w.putOn("flower")).toBe(true);
    expect(w.lookOf(w.now())).toEqual({ head: "flower" });
    w.putOn("balloon");
    w.setWardrobeOpen(false);
    expect(w.lookOf(w.now())).toEqual({ head: "flower" });
    await sent();
    expect(api.updateWardrobe).not.toHaveBeenCalled();
  });

  it("is new until the wardrobe has been open", async () => {
    const w = await visit();
    w.hearWardrobe(NONE);
    w.checkBadges({ taps: 25 });
    w.setWardrobeOpen(true);
    expect(w.now().fresh).toEqual(["flower", "balloon"]);
    w.setWardrobeOpen(false);
    expect(w.now().fresh).toEqual([]);
  });

  it("stays in its box until it is opened, however often the wardrobe was", async () => {
    const w = await visit();
    w.hearWardrobe({ owned: ["scarf"], worn: { body: "scarf" } });
    w.checkBadges({ taps: 25 });
    expect(w.now().wrapped).toEqual(["flower", "balloon"]); // not what he had
    w.setWardrobeOpen(true);
    w.setWardrobeOpen(false);
    expect(w.now()).toMatchObject({ fresh: [], wrapped: ["flower", "balloon"] });
    expect(w.putOn("balloon")).toBe(true);
    expect(w.now().wrapped).toEqual(["flower"]);
    // And taken off, it is not a present again.
    w.putOn("balloon");
    expect(w.now().wrapped).toEqual(["flower"]);
  });
});

describe("keeping it", () => {
  it("he is dressed at the start of the next visit, before the server answers", async () => {
    const w = await visit();
    w.hearWardrobe({ owned: ["cape"], worn: { body: "cape" } });
    vi.resetModules();
    expect((await visit()).now()).toMatchObject({ owned: ["cape"], worn: { body: "cape" } });
  });

  it("a change that was not sent wins over the server's, and goes with the next visit", async () => {
    api.updateWardrobe.mockRejectedValue(new Error("offline"));
    const w = await visit();
    w.hearWardrobe({ owned: ["flower"], worn: {} });
    w.putOn("flower");
    await sent();
    vi.resetModules();
    api.updateWardrobe.mockReset().mockResolvedValue({});
    const next = await visit();
    next.hearWardrobe({ owned: ["flower", "scarf"], worn: { body: "scarf" } });
    expect(next.now()).toMatchObject({ owned: ["flower", "scarf"], worn: { head: "flower" } });
    await sent();
    expect(api.updateWardrobe).toHaveBeenCalledTimes(1);
    // Sent: from here on the server's word is the last one.
    next.hearWardrobe({ owned: ["flower", "scarf"], worn: { body: "scarf" } });
    expect(next.now().worn).toEqual({ body: "scarf" });
  });

  it("an answer asked for before a change does not undo it", async () => {
    const w = await visit();
    w.hearWardrobe({ owned: ["flower"], worn: {} });
    const asked = Date.now();
    vi.advanceTimersByTime(10);
    w.putOn("flower");
    await sent();
    w.hearWardrobe({ owned: ["flower"], worn: {} }, asked);
    expect(w.now().worn).toEqual({ head: "flower" });
  });

  it("with a database that has no place for it, all stays on this phone and nothing is sent", async () => {
    const w = await visit();
    w.hearWardrobe({ owned: null, worn: null });
    w.checkBadges({ taps: 1 });
    w.putOn("flower");
    await sent();
    expect(api.updateWardrobe).not.toHaveBeenCalled();
    w.hearWardrobe({ owned: null, worn: null });
    expect(w.now()).toMatchObject({ owned: ["flower"], worn: { head: "flower" } });
  });

  it("the next account sees nothing of it, and nothing of it is sent for them", async () => {
    const w = await visit();
    w.hearWardrobe({ owned: ["flower"], worn: {} });
    w.putOn("flower");
    w.setAccount("bob");
    expect(w.now()).toMatchObject({ owned: [], worn: {}, counts: { taps: 0 } });
    await sent();
    expect(api.updateWardrobe).not.toHaveBeenCalled();
  });

  it("leaves out what it does not know, what is in the wrong place and what is not his", async () => {
    store.set("ironlog_wardrobe:alice", "{broken");
    const w = await visit();
    w.hearWardrobe({ owned: ["cape", "jetpack", "crown"], worn: { head: "cape", body: "scarf", hand: "jetpack" } });
    expect(w.now()).toMatchObject({ owned: ["crown", "cape"], worn: {} });
  });
});
