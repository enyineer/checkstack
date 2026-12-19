import { defineConfig, devices } from "@playwright/test";

/**
 * Config for the MANUAL Backstage embed click-through (see README.md).
 *
 * Unlike `manual/playwright.config.ts`, this does NOT boot Checkstack: the flow
 * needs a LIVE, SEEDED Checkstack (with MCP OAuth + DCR enabled) and a running
 * Backstage smoke app with the four plugins installed, so both are started by
 * hand and their URLs are read from the environment.
 *
 * Run it with:
 *   cd core/e2e
 *   CHECKSTACK_EMBED_BASE_URL=http://localhost:3131 \
 *   CHECKSTACK_BACKSTAGE_FRONTEND_URL=http://10.10.0.168:17118 \
 *   SHOTS_DIR=/tmp/bs-shots \
 *   bunx playwright test --config manual/backstage-embed.playwright.config.ts --reporter=line
 */
export default defineConfig({
  testDir: "..",
  testMatch: [/manual\/backstage-embed\.spec\.ts$/],
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? "github" : "line",
  expect: { timeout: 15_000 },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.CHECKSTACK_BACKSTAGE_FRONTEND_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
});
