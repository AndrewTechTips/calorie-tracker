// Unit tests. Kept separate from vite.config.ts so the production
// build config does not carry test settings (and vice versa).
import { defineConfig } from "vitest/config";

/** The app brings one language before it starts (src/start.ts); a test wants
 *  both, at once. */
const bothLanguages = {
  name: "both-languages",
  transform: (code: string, id: string) =>
    id.endsWith("/src/i18n/runtime.ts") ? `${code}\nawait Promise.all([bringLanguage("en"), bringLanguage("ro")]);` : undefined,
};

export default defineConfig({
  plugins: [bothLanguages],
  test: {
    include: ["tests/**/*.test.{ts,tsx,mjs,js}"],
    // e2e/ is Playwright's (npm run test:e2e), not Vitest's.
    exclude: ["e2e/**", "node_modules/**"],
    environment: "node",
    // Each file gets a fresh module graph: several app modules hold module-
    // level state (i18n's current language, streakFreeze's storage reads),
    // and a test must never see another test file's leftovers.
    isolate: true,
    restoreMocks: true,
    unstubGlobals: true,
  },
});
