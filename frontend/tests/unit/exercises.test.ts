// The exercise list: that it is whole, that old history still finds its
// exercise, and that people find what they look for the way they write it.
import { describe, expect, test } from "vitest";
import { EXERCISES, GROUPS, STARTERS } from "../../src/train/exercises/catalogue";
import { exerciseById, exerciseNamed, findExercises, keyOf, nameOf, sameExercise } from "../../src/train/exercises/find";
import { HOWTO as en } from "../../src/train/exercises/howto.en";
import { HOWTO as ro } from "../../src/train/exercises/howto.ro";
import { en as words } from "../../src/i18n/chunks/train";

const best = (query: string) => findExercises(query)[0]?.id;
const top = (query: string, n = 4) => findExercises(query).slice(0, n).map((e) => e.id);

describe("the list", () => {
  test("ids and names are each used once", () => {
    for (const of of [(e: (typeof EXERCISES)[number]) => e.id, (e: (typeof EXERCISES)[number]) => e.ro, (e: (typeof EXERCISES)[number]) => e.en]) {
      expect(new Set(EXERCISES.map(of)).size).toBe(EXERCISES.length);
    }
  });

  test.each([["ro", ro], ["en", en]])("each has three steps and a tip in %s", (_lang, howto) => {
    expect(Object.keys(howto).sort()).toEqual(EXERCISES.map((e) => e.id).sort());
    for (const [id, text] of Object.entries(howto)) {
      const parts = text.split("|");
      expect(parts, id).toHaveLength(4);
      for (const part of parts) expect(part, id).toMatch(/^\p{Lu}.*[.?!]$/u);
    }
  });

  test("each says which muscles it works, in words we have", () => {
    for (const e of EXERCISES) for (const m of e.muscles) expect(Object.keys(words.gym.muscle), `${e.id}: ${m}`).toContain(m);
  });

  test("a first workout of any group is made of exercises there are", () => {
    for (const g of GROUPS) {
      for (const id of STARTERS[g]) expect(exerciseById(id), id).not.toBeNull();
    }
  });

  test("a name is found by itself, in both languages", () => {
    for (const e of EXERCISES) {
      expect(exerciseNamed(e.en)?.id).toBe(e.id);
      expect(exerciseNamed(e.ro)?.id).toBe(e.id);
    }
  });
});

describe("old history", () => {
  // Every name the app itself has ever offered: the popular list and the
  // ready-made plans (backend/data/discover_data.py).
  const OFFERED =
    "Barbell Back Squat|Deadlift|Bench Press|Overhead Press|Barbell Row|Pull-Up|Chin-Up|Push-Up|Plank|Walking Lunge|Leg Press|Leg Curl|Leg Extension|Standing Calf Raise|Lat Pulldown|Seated Cable Row|Dumbbell Bicep Curl|Triceps Pushdown|Dumbbell Shoulder Press|Lateral Raise|Face Pull|Hip Thrust|Romanian Deadlift|Incline Bench Press|Dip|Mountain Climber|Burpee|Kettlebell Swing|Barbell Curl|Bicycle Crunch|Bodyweight Squat|Cable Fly|Cable Pushdown|Diamond Push-Up|Dumbbell Bench Press|Dumbbell Curl|Dumbbell Deadlift|Dumbbell Romanian Deadlift|Dumbbell Row|Dumbbell Thruster|Front Squat|Glute Bridge|Goblet Squat|Hammer Curl|High Knees|Incline Dumbbell Press|Jump Squat|Jumping Jacks|Lunge|Lunge Jump|Pike Push-Up|Plank Shoulder Tap|Rear Delt Fly|Renegade Row|Side Plank|Skater Jump|Skull Crusher|Sprint in Place|Squat|Squat Thrust|Superman|Triceps Dip|Wall Sit";
  test.each(OFFERED.split("|"))("%s is an exercise of ours", (name) => {
    expect(exerciseNamed(name)).not.toBeNull();
  });

  test("the same exercise under its old and new names is one", () => {
    expect(sameExercise("Squat", "Barbell Back Squat")).toBe(true);
    expect(sameExercise("Dumbbell Curl", "Dumbbell Bicep Curl")).toBe(true);
    expect(sameExercise("bench press ", "Împins la piept cu bara")).toBe(true);
    expect(sameExercise("Bench Press", "Incline Bench Press")).toBe(false);
  });

  test("somebody's own exercise stays as they wrote it", () => {
    expect(exerciseNamed("Aparatul de lângă geam")).toBeNull();
    expect(nameOf("Aparatul de lângă geam", "ro")).toBe("Aparatul de lângă geam");
    expect(sameExercise("Aparatul de lângă geam", "aparatul de langa geam")).toBe(true);
    expect(keyOf("腕立て")).not.toBe(keyOf("懸垂"));
  });
});

describe("searching", () => {
  test.each([
    ["împins la piept", "bench-press"],
    ["impins cu gantere", "db-bench-press"],
    ["flotări", "push-up"],
    ["genuflexiuni cu bara", "back-squat"],
    ["presa de picioare", "leg-press"],
    ["îndreptări românești", "romanian-deadlift"],
    ["rdl", "romanian-deadlift"],
    ["helcometru", "lat-pulldown"],
    ["biceps cu gantere", "db-curl"],
    ["flexii ciocan", "hammer-curl"],
    ["hip thrust", "hip-thrust"],
    ["abdomene", "crunch"],
    ["squat", "back-squat"],
    ["bench", "bench-press"],
  ])("%s", (query, id) => expect(top(query, 3)).toContain(id));

  test.each([
    ["genuflexuni", "back-squat"],
    ["flotri", "push-up"],
    ["helcometro", "lat-pulldown"],
  ])("a slip of the finger: %s", (query, id) => expect(top(query)).toContain(id));

  test("words from the name and the group together", () => {
    expect(findExercises("triceps scripete").every((e) => e.group === "triceps" || e.muscles.includes("triceps"))).toBe(true);
    expect(findExercises("fund").length).toBeGreaterThan(3);
  });

  test("half a word already finds it, and nonsense finds nothing", () => {
    expect(best("genufl")).toBeDefined();
    expect(findExercises("xqzwv")).toEqual([]);
    expect(findExercises("   ")).toEqual([]);
  });

  test("whatever people were seen to look for finds something", () => {
    const asked =
      "piept cu bara|piept sus|piept jos|spate la aparat|indreptari cu gantere|dips|leg curl|adductori|oblici|abductori|fesieri la cablu|bara fixa|lombari|antebrate|umar spate|umar lateral|impins umeri|coapse|brate|burta|spate latime|flotari genunchi|triceps sfoara|kettlebell|genunchi la piept|presa|fandari cu gantere|fluturari aparat|rameaza|ramat|tractiuni priza larga|impins militar|biceps z|sold|sarituri|deltoid|cvadriceps|femural|solduri|pec deck|trapez|gambe|paralele|hack squat|bulgărești|triceps franceza";
    for (const q of asked.split("|")) expect(findExercises(q).length, q).toBeGreaterThan(0);
  });
});
