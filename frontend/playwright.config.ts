// Mobile smoke suite (UPGRADE_PLAN.md Phase 1.5). Runs the PRODUCTION build
// (vite preview) in Chromium at phone size, against a mocked API — no backend,
// no real account, no AI quota. See e2e/fixtures.ts for the mock and why each
// piece of it exists.
import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices["Pixel 7"],
    // A service worker would serve js/ and css/ from its own cache and make a
    // test run against a previous build — the reason the deleted e2e/ rig
    // documented for blocking them (see CLAUDE.md, "Workouts surface").
    serviceWorkers: "block",
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [{ name: "mobile-chromium", use: { browserName: "chromium" } }],
  webServer: {
    // Built in e2e mode into its own folder: the same app plus the parity
    // harness page, without touching dist/, which the deploy uploads.
    command: `npx vite build --mode e2e --outDir dist-e2e && npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
