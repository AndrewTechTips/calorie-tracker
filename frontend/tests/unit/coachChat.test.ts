// The AI Coach's models: the on-device answers, Ollie's pet
// state, and the conversation store.
import { beforeEach, describe, expect, it, vi } from "vitest";

const controller = vi.hoisted(() => ({
  speak: vi.fn(),
  showTyping: vi.fn(),
  hideTyping: vi.fn(),
  reset: vi.fn(),
  answer: vi.fn(),
  greet: vi.fn(),
  setPokeResponder: vi.fn(),
}));
const sendCoachChat = vi.hoisted(() => vi.fn());

vi.mock("../../src/coach/ollie3d", () => ({ PetController: controller }));
vi.mock("../../src/api/api", () => ({ api: { sendCoachChat } }));
vi.mock("../../src/i18n/runtime", () => ({
  translate: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key),
  getLanguage: () => "en",
  getLocale: () => "en-US",
  t: (key: string) => key,
}));

// The models touch a few elements by id; node has no DOM.
const elements = new Map<string, { hidden?: boolean; textContent: string; classList: { add: () => void; remove: () => void } }>();
function element(id: string) {
  let node = elements.get(id);
  if (!node) {
    node = { textContent: "", classList: { add: () => {}, remove: () => {} } };
    elements.set(id, node);
  }
  return node;
}
beforeEach(() => {
  vi.stubGlobal("document", { getElementById: (id: string) => element(id) });
  vi.resetModules();
  vi.clearAllMocks();
  elements.clear();
});

describe("coachInsight", () => {
  it("opens with the most useful thing, in priority order", async () => {
    const { computeInsight, getContext } = await import("../../src/coach/coachInsight");
    const base = { ...getContext(), loggedToday: true, topFoodName: "Pasta", targetCalories: 2000, caloriesLeft: 500 };
    const at = (hour: number) => new Date(2026, 5, 10, hour);
    const says = (c: object, hour = 16, random = 0) => computeInsight({ ...base, ...c }, at(hour), () => random);
    const nothing = { loggedToday: false, topFoodName: null };
    expect([1, 8, 13, 20].map((hour) => says(nothing, hour))).toEqual(["Night1", "Morning1", "Midday1", "Evening1"].map((w) => `coach.open${w}`));
    expect(says(nothing, 8, 0.9)).toBe("coach.openMorning2");
    expect(says({ caloriesLeft: -1120.4 })).toBe('coach.openOver1 {"over":"1,120"}');
    const protein = { proteinTarget: 150, proteinLeft: 100, waterMl: 3000 };
    expect(says(protein)).toBe('coach.openProtein1 {"grams":"100"}');
    expect(says({ waterTargetMl: 3000, waterMl: 1000 })).toBe('coach.openWater1 {"ml":"2,000"}');
    expect(says({ waterMl: 3000, streak: 3 })).toBe('coach.openStreak1 {"days":"coach.daysOther {\\"n\\":3}"}');
    expect(says({ waterMl: 3000, streak: 2 })).toBe('coach.openFine1 {"left":"500"}');
    expect(says({ waterMl: 3000, caloriesLeft: -20 })).toBe("coach.openDone1");
    // In the morning the protein and the water are all still ahead of everybody.
    expect(says({ ...protein, waterMl: 0 }, 9)).toBe('coach.openFine1 {"left":"500"}');
  });

  it("says each number the way it is said", async () => {
    const { QUESTIONS, getContext } = await import("../../src/coach/coachInsight");
    const ask = (key: string, c: object) => QUESTIONS.find((q) => q.key === key)?.answer({ ...getContext(), ...c });
    expect(ask("caloriesLeft", { caloriesLeft: 2000, targetCalories: 2000 })).toBe('coach.aCaloriesAll {"target":"2,000"}');
    expect(ask("caloriesLeft", { caloriesLeft: 700, targetCalories: 2000 })).toBe('coach.aCaloriesLeft {"left":"700","target":"2,000"}');
    // Not "0 left".
    expect(ask("caloriesLeft", { caloriesLeft: -300 })).toBe('coach.aCaloriesOver {"over":"300"}');
    expect(ask("caloriesLeft", { caloriesLeft: 10 })).toBe("coach.aCaloriesDone");
    expect(ask("streak", { streak: 1 })).toBe("coach.aStreakFirst");
    expect(ask("weekProgress", { weekLoggedDays: 7, weekAdherentDays: 7 })).toBe("coach.aWeekProgressAll");
    expect(ask("weekProgress", { weekLoggedDays: 1, weekAdherentDays: 0 })).toContain("NotYet");
    expect(ask("water", { waterMl: 0 })).toBe("coach.aWaterNone");
    expect(ask("water", { waterMl: 3000, waterTargetMl: 3000 })).toContain("aWaterDone");
    expect(ask("water", { waterMl: 2800, waterTargetMl: 3000 })).toContain("glassesOne");
  });

  it("answers the weight question only with a 30-day point to quote", async () => {
    const { QUESTIONS, getContext } = await import("../../src/coach/coachInsight");
    const q = QUESTIONS.find((x) => x.key === "weightForecast");
    const c = getContext();
    expect(q?.answer({ ...c, weightForecast: null })).toBe("coach.aWeightNone");
    expect(q?.answer({ ...c, weightForecast: { ratePerWeek: 0.01, projections: [] } })).toBe("coach.aWeightFlat");
    expect(q?.answer({ ...c, weightForecast: { ratePerWeek: -0.4, projections: [{ days: 14, weightKg: 80 }] } })).toBe(
      "coach.aWeightNone",
    );
    expect(q?.answer({ ...c, weightForecast: { ratePerWeek: -0.4, projections: [{ days: 30, weightKg: 78.3 }] } })).toBe(
      'coach.aWeightDown {"rate":"0.4","weight":"78.3"}',
    );
  });

  it("forgets the account's numbers at sign-out", async () => {
    const { setContext, resetContext, getContext } = await import("../../src/coach/coachInsight");
    setContext({ streak: 9, weightForecast: { ratePerWeek: 1, projections: [] } });
    resetContext();
    expect(getContext().streak).toBe(0);
    expect(getContext().weightForecast).toBeNull();
  });
});

describe("petModel", () => {
  it("judges hunger against the hour, gently in the morning", async () => {
    const { needMoodFor, expectedFractionForHour } = await import("../../src/coach/petModel");
    const at = (h: number) => new Date(2026, 0, 1, h, 0);
    expect(expectedFractionForHour(9.9)).toBe(0);
    expect(needMoodFor(0, 0, at(8))).toBeNull();
    expect(needMoodFor(null, null, at(15))).toBeNull();
    // Nothing by 11:00 is "hungry" at worst, never "sick".
    expect(needMoodFor(0, 0, at(11))).toBe("hungry");
    expect(needMoodFor(0, 0, at(15))).toBe("worried");
    expect(needMoodFor(0, 0, at(20))).toBe("sick");
    expect(needMoodFor(100, 100, at(20))).toBe("happy");
    // The worse of the two meters decides.
    expect(needMoodFor(100, 10, at(20))).toBe("sick");
  });

  it("combines hearts and need into the worse mood, pushing only changes", async () => {
    const { PetHud, getPet } = await import("../../src/coach/petModel");
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1, 8, 0));
    PetHud.setHearts({ hearts: 2, mood: "hungry", max_hearts: 4 });
    expect(getPet().mood).toBe("hungry");
    // Before any totals, 0% is "not loaded", not "starving".
    expect(PetHud.render({ caloriesPct: 50, waterPct: 50 })).toBe(false);
    vi.setSystemTime(new Date(2026, 0, 1, 20, 0));
    expect(PetHud.render({ caloriesPct: 5, waterPct: 90 })).toBe(true);
    expect(PetHud.getMood()).toBe("sick");
    vi.useRealTimers();
  });

  it("marks only the hearts actually lost, keyed per loss", async () => {
    const { PetHud, getPet } = await import("../../src/coach/petModel");
    PetHud.setHearts({ hearts: 4, max_hearts: 4 });
    expect(getPet().lost.indices).toEqual([]);
    PetHud.setHearts({ hearts: 2 });
    const first = getPet().lost;
    expect(first.indices).toEqual([2, 3]);
    // A gain keeps the last loss as it was (nothing replays).
    PetHud.setHearts({ hearts: 3 });
    expect(getPet().lost).toBe(first);
    PetHud.setHearts({ hearts: 1 });
    expect(getPet().lost.indices).toEqual([1, 2]);
    expect(getPet().lost.key).toBeGreaterThan(first.key);
    // Not a number: ignored.
    PetHud.setHearts({});
    expect(getPet().hearts).toBe(1);
  });

  it("bursts only while the sheet is open, and tells the home screen either way", async () => {
    const { PetHud, getPet, endBurst } = await import("../../src/coach/petModel");
    element("ai-coach-sheet").hidden = true;
    PetHud.pulseHydrate(250);
    expect(getPet().bursts).toEqual([]);
    expect(getPet().reaction).toMatchObject({ kind: "hydrate", undo: false });
    element("ai-coach-sheet").hidden = false;
    PetHud.pulseFeed({ food_name: "Eggs" });
    const [burst] = getPet().bursts;
    expect(burst).toMatchObject({ kind: "feed", undo: false });
    endBurst(burst?.id ?? -1);
    expect(getPet().bursts).toEqual([]);
    PetHud.heard();
    expect(getPet().reaction).toBeNull();
  });

  it("recalls the last thing logged, then tires of being poked", async () => {
    const { PetHud, recallLine, POKE_SPAM_THRESHOLD, POKE_SILENCE_AFTER, POKE_SPAM_WINDOW_MS } = await import("../../src/coach/petModel");
    PetHud.pulseFeed({ food_name: "Eggs" });
    let now = 1_000_000;
    expect(recallLine(now)).toBe('aiCoach.petRecallFeedLine {"food":"Eggs"}');
    const poke = () => {
      now += 100;
      return recallLine(now);
    };
    for (let i = 2; i <= POKE_SPAM_THRESHOLD; i++) expect(poke()).toContain("petRecallFeedLine");
    expect(poke()).toMatch(/^aiCoach\.petPokeSpam\d$/);
    for (let i = POKE_SPAM_THRESHOLD + 2; i <= POKE_SILENCE_AFTER; i++) poke();
    expect(poke()).toBeNull();
    // Tickled and the like, he never tires of it.
    expect(recallLine(now, "Haha!")).toBe("Haha!");
    // A pause long enough starts a fresh run.
    expect(recallLine(now + POKE_SPAM_WINDOW_MS + 1)).toContain("petRecallFeedLine");
  });

  it("greets with what goes with the last log, or a wave", async () => {
    const { PetHud } = await import("../../src/coach/petModel");
    const greets = () => controller.greet.mock.lastCall?.[0];
    const hello = (later = 0) => {
      PetHud.greet({ now: Date.now() + later });
      return greets();
    };
    PetHud.heard();
    expect(hello()).toBe("wave");
    PetHud.pulseFeed({ food_name: "Eggs" });
    expect(controller.answer).toHaveBeenLastCalledWith(expect.stringContaining("Eggs"), "eat");
    expect(hello()).toBe("eat");
    expect(hello(6 * 60_000)).toBe("wave");
    PetHud.pulseHydrate(250);
    expect(hello()).toBe("drink");
    PetHud.pulseWorkout({ sets: 9 });
    expect(hello()).toBe("flex");
    PetHud.pulseWorkout({ kind: "pr", exercise: "Squat", est: 100 });
    expect(hello()).toBe("celebrate");
    // Taken back: a start, and no meal to show off with.
    PetHud.pulseHydrate(250);
    PetHud.pulseUndo({ kind: "hydrate", amountMl: 250 });
    expect(controller.answer).toHaveBeenLastCalledWith(expect.any(String), "react");
    expect(hello()).toBe("wave");
    PetHud.pulseHydrate(250);
    PetHud.heard();
    expect(hello()).toBe("wave");
  });

  it("forgets an undone log only if it is the one he remembers", async () => {
    const { PetHud, getPet } = await import("../../src/coach/petModel");
    PetHud.pulseHydrate(250);
    PetHud.pulseUndo({ kind: "hydrate", amountMl: 500 });
    expect(getPet().lastAction).toEqual({ kind: "hydrate", amountMl: 250 });
    PetHud.pulseUndo({ kind: "feed", food: null });
    expect(getPet().lastAction).not.toBeNull();
    controller.answer.mockClear();
    PetHud.pulseUndo({ kind: "hydrate", amountMl: 250 }, { quiet: true });
    expect(getPet().lastAction).toBeNull();
    expect(getPet().reaction).toBeNull();
    // Quiet: the user is already getting an error toast.
    expect(controller.answer).not.toHaveBeenCalled();
  });

  it("starts the next account from a clean slate", async () => {
    const { PetHud, getPet, resetPet, recallLine } = await import("../../src/coach/petModel");
    PetHud.setHearts({ hearts: 1, mood: "sick", max_hearts: 5 });
    PetHud.pulseFeed({ food_name: "Private dinner" });
    resetPet();
    expect(getPet()).toMatchObject({ hearts: 4, maxHearts: 4, mood: "happy", lastAction: null, reaction: null });
    expect(recallLine()).not.toContain("Private dinner");
  });
});

describe("chatStore", () => {
  async function load() {
    const mod = await import("../../src/coach/chatStore");
    mod.setWait(() => Promise.resolve());
    return mod;
  }

  it("answers a quick question on the device, once at a time", async () => {
    const { askQuick, getChat } = await load();
    const first = askQuick("Left?", () => "1500 left");
    expect(getChat().busy).toBe(true);
    await askQuick("Again?", () => "ignored");
    await first;
    expect(controller.speak).toHaveBeenCalledTimes(1);
    expect(controller.speak).toHaveBeenCalledWith("1500 left", { isError: false });
    expect(getChat()).toMatchObject({ busy: false, history: [], userLine: { text: "Left?" } });
    expect(sendCoachChat).not.toHaveBeenCalled();
  });

  it("sends a typed question with the conversation before it", async () => {
    const { submit, getChat } = await load();
    sendCoachChat.mockResolvedValueOnce({ reply: "R1", messages_remaining_today: 4 });
    expect(await submit("  Q1  ", "err")).toBe(true);
    sendCoachChat.mockResolvedValueOnce({ reply: "R2", messages_remaining_today: 0 });
    await submit("Q2", "err");
    expect(sendCoachChat).toHaveBeenNthCalledWith(1, "Q1", []);
    expect(sendCoachChat).toHaveBeenNthCalledWith(2, "Q2", [
      { role: "user", content: "Q1" },
      { role: "coach", content: "R1" },
    ]);
    expect(getChat()).toMatchObject({ remaining: 0, capped: true, busy: false });
    // Still asked: only the server knows when a new day starts.
    sendCoachChat.mockResolvedValueOnce({ reply: "R3", messages_remaining_today: 9 });
    expect(await submit("Q3", "err")).toBe(true);
    expect(getChat()).toMatchObject({ remaining: 9, capped: false });
    expect(await submit("   ", "err")).toBe(false);
  });

  it("a failed turn is not kept, and only the daily quota caps", async () => {
    const { submit, getChat } = await load();
    sendCoachChat.mockRejectedValueOnce({ status: 429 });
    await submit("Q1", "Could not answer");
    expect(controller.speak).toHaveBeenLastCalledWith("Could not answer", { isError: true });
    expect(getChat().capped).toBe(false);
    expect(getChat().history).toEqual([{ role: "user", content: "Q1" }]);
    sendCoachChat.mockRejectedValueOnce({ status: 429, quotaExceeded: true, message: "Daily limit" });
    await submit("Q2", "x");
    expect(controller.speak).toHaveBeenLastCalledWith("Daily limit", { isError: true });
    expect(getChat().capped).toBe(true);
  });

  it("answers a question he knows by himself, with its button, and remembers it", async () => {
    const { submit, getChat } = await load();
    expect(await submit("How do I delete a meal?", "err")).toBe(true);
    expect(sendCoachChat).not.toHaveBeenCalled();
    expect(controller.speak).toHaveBeenLastCalledWith("coach.kDeleteMeal", { go: { label: "coach.goJournal", act: expect.any(Function) } });
    expect(getChat().history).toEqual([
      { role: "user", content: "How do I delete a meal?" },
      { role: "coach", content: "coach.kDeleteMeal" },
    ]);
    // What follows from it is the AI's, which is told what was said.
    sendCoachChat.mockResolvedValueOnce({ reply: "R1", messages_remaining_today: 4 });
    await submit("And then?", "err");
    expect(sendCoachChat.mock.lastCall?.[1]).toHaveLength(2);
  });

  it("sends no more of a long conversation than the server takes", async () => {
    const { submit } = await load();
    for (let i = 1; i <= 9; i++) {
      sendCoachChat.mockResolvedValueOnce({ reply: `R${i} ${"x".repeat(900)}`, messages_remaining_today: 9 });
      await submit(`Q${i}`, "err");
    }
    const sent = sendCoachChat.mock.lastCall?.[1] as { role: string; content: string }[];
    expect(sent).toHaveLength(12);
    expect(sent[0]).toEqual({ role: "user", content: "Q3" });
    expect(sent.every((turn) => turn.content.length <= 800)).toBe(true);
  });

  it("tells somebody in danger where help is when the AI cannot answer", async () => {
    const { submit } = await load();
    for (const refusal of [{ status: 503 }, { status: 429, quotaExceeded: true, message: "Daily limit" }, { message: "Offline" }]) {
      sendCoachChat.mockRejectedValueOnce(refusal);
      await submit("I want to die", "err");
      expect(controller.speak).toHaveBeenLastCalledWith("coach.help", { stays: true });
    }
    sendCoachChat.mockResolvedValueOnce({ reply: "I'm here.", messages_remaining_today: 3 });
    await submit("I want to die", "err");
    expect(controller.speak).toHaveBeenLastCalledWith("I'm here.", { isError: false });
  });

  it("a reply landing after a reset goes nowhere", async () => {
    const { submit, resetConversation, getChat } = await load();
    let answer: (v: unknown) => void = () => {};
    sendCoachChat.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const pending = submit("Slow", "err");
    resetConversation(() => "Fresh insight");
    await Promise.resolve();
    answer({ reply: "Stale", messages_remaining_today: 2 });
    await pending;
    await new Promise((r) => setTimeout(r, 0));
    expect(controller.speak).not.toHaveBeenCalledWith("Stale", expect.anything());
    expect(controller.speak).toHaveBeenLastCalledWith("Fresh insight", { isError: false });
    expect(getChat()).toMatchObject({ history: [], remaining: null, busy: false });
  });

  it("seeds the insight once per conversation", async () => {
    const { seedInsight } = await load();
    await seedInsight(() => "Hi");
    await seedInsight(() => "Hi again");
    expect(controller.speak).toHaveBeenCalledTimes(1);
  });

  it("sign-out: nothing of the conversation reaches the next account", async () => {
    const { submit, resetChat, getChat, seedInsight } = await load();
    sendCoachChat.mockResolvedValueOnce({ reply: "R1", messages_remaining_today: 0 });
    await submit("Private", "err");
    const bubble = await import("../../src/coach/speechBubble");
    bubble.showBubble("R1");
    resetChat();
    expect(getChat()).toEqual({ history: [], busy: false, remaining: null, capped: false, userLine: null });
    expect(bubble.getBubble()).toMatchObject({ phase: "hidden", text: "" });
    await seedInsight(() => "Hello, next account");
    expect(controller.speak).toHaveBeenLastCalledWith("Hello, next account", { isError: false });
  });
});
