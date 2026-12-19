import { devices } from "@playwright/test";
import { createPlaywrightConfig } from "@checkstack/test-utils-frontend/playwright";
import { ADMIN_STORAGE_STATE } from "../tests/support/auth";

/**
 * Config for the MANUAL Backstage sign-in click-through (see README.md).
 *
 * Kept out of the default suite on purpose: the default `playwright.config.ts`
 * uses `testDir: "./tests"`, so nothing here is discovered by `bun run
 * test:e2e`. This config lives next to the spec and boots the SAME harness
 * (`../scripts/start-e2e-server.ts`) on its own port and database.
 *
 * Run it with:
 *   cd core/e2e
 *   CHECKSTACK_E2E_PORT=3128 CHECKSTACK_E2E_DB_NAME=checkstack_e2e_bsconsent \
 *   CHECKSTACK_INSTANCE_NAMESPACE=checkstack-e2e-bsconsent \
 *   CHECKSTACK_TOKEN=... CHECKSTACK_CLIENT_SECRET=... \
 *   bunx playwright test --config manual/playwright.config.ts --reporter=line
 */
const E2E_PORT = process.env.CHECKSTACK_E2E_PORT ?? "3128";

export default createPlaywrightConfig({
  baseURL: `http://localhost:${E2E_PORT}`,
  // Search from core/e2e so the shared `tests/auth.setup.ts` can be reused.
  testDir: "..",
  overrides: {
    testMatch: [
      /manual\/backstage-sign-in\.spec\.ts$/,
      /tests\/auth\.setup\.ts$/,
    ],
    expect: { timeout: 15_000 },
    workers: 1,
    projects: [
      {
        name: "setup-admin",
        testMatch: /tests\/auth\.setup\.ts$/,
        use: { ...devices["Desktop Chrome"] },
      },
      {
        name: "manual-backstage",
        testMatch: /manual\/backstage-sign-in\.spec\.ts$/,
        use: {
          ...devices["Desktop Chrome"],
          storageState: ADMIN_STORAGE_STATE,
        },
        dependencies: ["setup-admin"],
      },
    ],
    webServer: {
      command: "bun --env-file=.env core/e2e/scripts/start-e2e-server.ts",
      // The config file lives in core/e2e/manual, so the repo root is three up.
      cwd: "../../../",
      url: `http://localhost:${E2E_PORT}/.checkstack/ready`,
      timeout: 180_000,
      reuseExistingServer: false,
      // Playwright merges these over process.env, so the .env secrets loaded by
      // the command stay in place.
      env: {
        CHECKSTACK_E2E_PORT: E2E_PORT,
        CHECKSTACK_E2E_DB_NAME:
          process.env.CHECKSTACK_E2E_DB_NAME ?? "checkstack_e2e_bsconsent",
        CHECKSTACK_INSTANCE_NAMESPACE:
          process.env.CHECKSTACK_INSTANCE_NAMESPACE ?? "checkstack-e2e-bsconsent",
      },
    },
  },
});
