// What is worth celebrating when a workout finishes (src/train/celebrations.ts).
// Each rule has a guard — there must already be something to beat — and only
// one headline is shown per finish. The DOM-facing modules are replaced with
// stubs; the judgement itself is pure.
import { describe, expect, test, vi } from "vitest";

vi.mock("../../src/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("../../src/lib/haptics", () => ({ vibrate: vi.fn() }));
vi.mock("../../src/lib/confetti", () => ({ fireConfetti: vi.fn() }));
vi.mock("../../src/coach/petModel", () => ({ PetHud: { pulseWorkout: vi.fn() } }));
vi.mock("../../src/i18n/runtime", () => ({ t: (k: string) => k, translate: (k: string) => k }));

import { evaluateSessionCelebrations as evaluate, headlineEvent as headline } from "../../src/train/celebrations";

const now = new Date().toISOString();
let nextId = 0;
const set = (category: string, weight_kg = 50, reps = 10, exercise_name = `${category} press`) => ({
  id: `set-${++nextId}`, category, weight_kg, reps, exercise_name, logged_at: now,
});
const session = (id: string, sets: ReturnType<typeof set>[], finished = true) => ({
  id, name: "Push day", sets, ended_at: finished ? now : null,
});


describe("evaluateSessionCelebrations", () => {
  test("a session with no sets celebrates nothing", () => {
    expect(evaluate(session("s", []), {})).toEqual([]);
  });

  test("a volume record needs three earlier finished sessions to beat", () => {
    const history = [session("a", [set("Chest", 40)]), session("b", [set("Chest", 40)])];
    const big = session("s", [set("Chest", 100)]);
    expect(evaluate(big, { sessions: [...history, big] }).map((e) => e.kind)).not.toContain("volume");

    const third = session("c", [set("Chest", 40)]);
    expect(evaluate(big, { sessions: [...history, third, big] }).map((e) => e.kind)).toContain("volume");
  });

  test("an all-bodyweight session (0 kg) never takes the volume record", () => {
    const history = ["a", "b", "c"].map((id) => session(id, [set("Core", 0, 20)]));
    const bodyweight = session("s", [set("Core", 0, 50)]);
    const kinds = evaluate(bodyweight, { sessions: [...history, bodyweight] }).map((e) => e.kind);
    expect(kinds).not.toContain("volume");
  });

  test("an unfinished earlier session is not a record to beat", () => {
    // Three finished sessions to beat, plus an unfinished one far above all of them.
    const history = [
      session("a", [set("Chest", 40)]),
      session("b", [set("Chest", 40)]),
      session("c", [set("Chest", 40)]),
      session("d", [set("Chest", 200)], false),
    ];
    const s = session("s", [set("Chest", 100)]);
    expect(evaluate(s, { sessions: [...history, s] }).map((e) => e.kind)).toContain("volume");
  });

  test("the planned routine counts as completed only when every exercise was logged", () => {
    const s = session("s", [set("Chest", 50, 10, "Bench Press"), set("Shoulders", 20, 10, "Lateral Raise")]);
    const routine = [{ exercise_name: "bench press" }, { exercise_name: " Lateral raise " }];
    expect(evaluate(s, { routineExercises: routine }).map((e) => e.kind)).toContain("routine");
    const missing = [...routine, { exercise_name: "Dips" }];
    expect(evaluate(s, { routineExercises: missing }).map((e) => e.kind)).not.toContain("routine");
  });

  test("full weekly coverage fires once — when this session completes it, not after", () => {
    const earlier = session("a", ["Chest", "Back", "Legs", "Shoulders", "Arms"].map((c) => set(c)));
    const finishing = session("s", [set("Core")]);
    expect(evaluate(finishing, { sessions: [earlier, finishing] }).map((e) => e.kind)).toContain("coverage");

    const extra = session("t", [set("Chest")]);
    expect(evaluate(extra, { sessions: [earlier, finishing, extra] }).map((e) => e.kind)).not.toContain("coverage");
    // A session not yet in the list is judged as if it were.
    expect(evaluate(finishing, { sessions: [earlier] }).map((e) => e.kind)).toContain("coverage");
  });
});

describe("headlineEvent", () => {
  test("one headline per finish, ranked volume > coverage > routine > session", () => {
    const all = [{ kind: "session" }, { kind: "routine" }, { kind: "coverage" }, { kind: "volume" }];
    expect(headline(all)?.kind).toBe("volume");
    expect(headline(all.slice(0, 3))?.kind).toBe("coverage");
    expect(headline(all.slice(0, 2))?.kind).toBe("routine");
    expect(headline([])).toBeNull();
  });
});
