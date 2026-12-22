// What the name fields suggest (#food-name-options in index.html, shared by
// the manual sheet and the scan review; was in js/app.js): saved meals, then
// what was logged this week, then what others log, then what this device
// suggested last time, for a start with no connection.
import { api } from "../api/api";
import { state } from "../data/appState";
import { cacheFoodNames, clearFoodNames, getCachedFoodNames } from "../data/db";

const LIMIT = 40;
let popular: readonly string[] = [];
let lastTime: readonly string[] = [];
/** They belonged to the account that left. */
let forgotten = false;

/** Each name once, whatever its case, as it is first written. */
export function mergeNames(sources: readonly (readonly (string | null | undefined)[])[], limit = LIMIT): string[] {
  const names = new Map<string, string>();
  for (const raw of sources.flat()) {
    const name = raw?.trim();
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return [...names.values()].slice(0, limit);
}

export function syncFoodNames(): void {
  const names = mergeNames([state.savedMeals.map((m) => m.name), state.logs.map((log) => log.food_name), popular, lastTime]);
  document.getElementById("food-name-options")?.replaceChildren(
    ...names.map((name) => {
      const option = document.createElement("option");
      option.value = name;
      return option;
    }),
  );
  void cacheFoodNames(names);
}

/** Boot. */
export function loadCachedFoodNames(): void {
  getCachedFoodNames().then((names) => {
    if (forgotten) return;
    lastTime = names;
    syncFoodNames();
  });
}

/** Each sign-in. A failure only means fewer suggestions. */
export function loadPopularFoodNames(): void {
  api
    .getPopularFoods()
    .then(({ names }) => {
      popular = names ?? [];
      if (state.targets) syncFoodNames(); // else render() will
    })
    .catch(() => {});
}

/** Sign-out: the names of what they eat go with them. */
export function forgetFoodNames(): void {
  lastTime = [];
  forgotten = true;
  document.getElementById("food-name-options")?.replaceChildren();
  void clearFoodNames();
}
