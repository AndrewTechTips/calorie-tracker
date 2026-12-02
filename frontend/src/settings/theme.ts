// The theme choice (System / Light / Dark / AMOLED), shared by Settings →
// Preferences and the sign-in screen's lamp cord. Eager (main.js): the theme
// is applied before the first paint of the app.
//
// Dark, not System, is the default for anyone who never chose: most users
// here prefer it. "system" is stored as such and means "no override", so the
// CSS's own prefers-color-scheme media queries decide and stay live.

export type ThemeChoice = "system" | "light" | "dark" | "amoled";
export const THEME_CHOICES: readonly ThemeChoice[] = ["system", "light", "dark", "amoled"];

const THEME_STORAGE_KEY = "ironlog_theme";
const THEME_COLOR = { dark: "#0a0c10", light: "#f9fafc", amoled: "#000000" } as const;

const listeners = new Set<() => void>();

export function getStoredTheme(): ThemeChoice {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    /* blocked storage: the default */
  }
  return THEME_CHOICES.includes(stored as ThemeChoice) ? (stored as ThemeChoice) : "dark";
}

/** What the choice looks like right now; "system" follows the OS between light and dark. */
export function resolvedTheme(choice: ThemeChoice = getStoredTheme()): "light" | "dark" | "amoled" {
  if (choice !== "system") return choice;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function updateThemeColorMeta(choice: ThemeChoice): void {
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[resolvedTheme(choice)]);
}

function applyTheme(choice: ThemeChoice): void {
  if (choice === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = choice;
  updateThemeColorMeta(choice);
}

export function setTheme(choice: ThemeChoice): void {
  if (choice === getStoredTheme()) return;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    /* still applied for this visit */
  }
  applyTheme(choice);
  for (const listener of listeners) listener();
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Applies the stored theme and keeps the browser chrome colour right when
 *  the OS switches while the choice is "system". Call once at boot. */
export function initTheme(): void {
  applyTheme(getStoredTheme());
  window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
    if (getStoredTheme() === "system") updateThemeColorMeta("system");
  });
}
