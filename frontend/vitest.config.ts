// Phase 1.3 — unit tests. Kept separate from vite.config.js so the production
// build config does not carry test settings (and vice versa).
import { defineConfig } from "vitest/config";

export default defineConfig({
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
