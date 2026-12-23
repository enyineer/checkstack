import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";
import { listOf } from "./support/lists";

/**
 * Browser verification for the count-plural fix, with screenshots.
 *
 * Two surfaces, against a real backend + database (the boot-once harness):
 *  1. A health check's run history (`/health-checks/:configId/systems/:systemId`)
 *     with exactly ONE run: the run count must read "1 run", not "1 runs".
 *  2. The catalog management Systems tab with exactly ONE system selected: the
 *     delete confirmation must not print "1 systems" / "these 1 systems".
 *
 * Data is seeded through the real authenticated oRPC API (the same calls the UI
 * makes) and, for the historic run, straight into the plugin tables (a historic
 * run has no public API - the pattern healthcheck-old-pattern-run.spec.ts
 * established). Namespaced per run so the shared, parallel boot-once database
 * never collides.
 */
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const SYSTEM_NAME = `Plural System ${NS}`;
const CHECK_NAME = `Plural check-${NS}`;

const CONFIG_ID = crypto.randomUUID();
const RUN_ID = crypto.randomUUID();
const CHECK_SYSTEM_ID = `e2e-plural-system-${NS}`;

const NAV = 30_000;

/** The harness's e2e database URL: `DATABASE_URL` from the env or the repo `.env`. */
function e2eDatabaseUrl(): string {
  const base = process.env.DATABASE_URL ?? readEnvDatabaseUrl();
  if (!base) {
    throw new Error(
      "No DATABASE_URL: run the e2e harness or keep DATABASE_URL in the repo .env.",
    );
  }
  const url = new URL(base);
  url.pathname = `/${process.env.CHECKSTACK_E2E_DB_NAME ?? "checkstack_e2e"}`;
  return url.toString();
}

function readEnvDatabaseUrl(): string | undefined {
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, ".env");
    if (existsSync(candidate)) {
      const text = readFileSync(candidate, "utf8");
      for (const raw of text.split("\n")) {
        const line = raw.trim();
        const withoutExport = line.startsWith("export ")
          ? line.slice(7).trim()
          : line;
        if (!withoutExport.startsWith("DATABASE_URL=")) continue;
        return withoutExport
          .slice("DATABASE_URL=".length)
          .trim()
          .replaceAll(/^["']|["']$/g, "");
      }
      return undefined;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** Call an oRPC procedure and unwrap its `{ json }` envelope. */
async function orpc<T = Record<string, unknown>>({
  page,
  plugin,
  proc,
  input,
}: {
  page: Page;
  plugin: string;
  proc: string;
  input?: unknown;
}): Promise<T> {
  const res = await page.request.post(`/api/${plugin}/${proc}`, {
    data: { json: input ?? {} },
  });
  const text = await res.text();
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`,
  ).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

/** Capture a screenshot when SHOTS_DIR is set (CI needs no shots dir). */
async function shot({
  page,
  name,
}: {
  page: Page;
  name: string;
}): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/** Seed a health check with exactly ONE run, straight into the plugin tables. */
async function seedOneRun(): Promise<void> {
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO plugin_healthcheck.health_check_configurations
         (id, name, strategy_id, config, collectors, interval_seconds, paused)
       VALUES ($1, $2, 'healthcheck-http.http', $3::jsonb, '[]'::jsonb, 300, true)`,
      [CONFIG_ID, CHECK_NAME, JSON.stringify({ url: "http://127.0.0.1:9/" })],
    );
    await client.query(
      `INSERT INTO plugin_healthcheck.health_check_runs
         (id, configuration_id, system_id, status, result, source_id, source_label, timestamp)
       VALUES ($1, $2, $3, 'healthy'::plugin_healthcheck.health_check_status, $4::jsonb, NULL, 'Local', now())`,
      [
        RUN_ID,
        CONFIG_ID,
        CHECK_SYSTEM_ID,
        JSON.stringify({ status: "healthy", metadata: { collectors: {} } }),
      ],
    );
  } finally {
    await client.end();
  }
}

test.describe("count plurals", () => {
  test("the runs page shows '1 run' for a single run", async ({ page }) => {
    await seedOneRun();

    await page.goto(
      `/health-checks/${CONFIG_ID}/systems/${CHECK_SYSTEM_ID}`,
      { timeout: NAV },
    );

    // The history header pluralizes the count: "1 run", never "1 runs".
    await expect(page.getByText("1 run", { exact: true })).toBeVisible({
      timeout: NAV,
    });
    await expect(page.getByText("1 runs", { exact: true })).toHaveCount(0);

    await shot({ page, name: "healthcheck-runs-page-one-run" });
  });

  test("the catalog delete confirm is correct with one selected system", async ({
    page,
  }) => {
    await orpc({
      page,
      plugin: "catalog",
      proc: "createSystem",
      input: { name: SYSTEM_NAME },
    });

    await page.goto("/systems?configure=1", { timeout: NAV });
    await expect(listOf(page).getByText(SYSTEM_NAME)).toBeVisible({
      timeout: NAV,
    });

    // Select exactly ONE system via its row checkbox.
    await page.getByRole("checkbox", { name: `Select ${SYSTEM_NAME}` }).check();
    await expect(page.getByText("1 selected")).toBeVisible();

    // The bulk-action bar's Delete opens the confirmation.
    const selectionBar = page.getByText("1 selected").locator("..");
    await selectionBar.getByRole("button", { name: "Delete", exact: true }).click();

    const confirm = page.getByRole("dialog");
    await expect(confirm).toBeVisible({ timeout: NAV });
    // Regression guard: never "1 systems" or "these 1 systems".
    await expect(confirm).not.toContainText(/\b1 systems\b/);
    await expect(confirm).not.toContainText(/\bthese 1\b/);
    await expect(confirm).toContainText(/delete/i);

    // Let the dialog's open animation settle so the screenshot is not mid-fade.
    await page.waitForTimeout(500);
    await shot({ page, name: "catalog-delete-confirm-one-system" });

    await confirm.getByRole("button", { name: "Cancel" }).click();
  });
});
