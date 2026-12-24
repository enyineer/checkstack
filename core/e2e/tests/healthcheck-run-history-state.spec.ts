import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { test, expect, seedOncePerWorker } from "@checkstack/test-utils-frontend/playwright";

/**
 * Opening a run keeps the run history as it was: its filters (in the URL), its
 * page and its place. The list and the list-with-a-run-selected are two routes
 * rendering one page; they used to remount it on every click and drop the
 * query string, so the history jumped back to page 1, unfiltered.
 *
 * Seeds one check on one system with 28 failing and 2 passing runs, so the
 * "failing" filter leaves two pages of 25. Ids are namespaced per run.
 */

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const CONFIG_ID = crypto.randomUUID();
const SYSTEM_ID = `e2e-system-${NS}`;
const FAILING_RUNS = 28;
const PASSING_RUNS = 2;

/** The harness's e2e database URL: `DATABASE_URL` from the env or the repo `.env`. */
function e2eDatabaseUrl(): string {
  const base = process.env.DATABASE_URL ?? readEnvDatabaseUrl();
  if (!base) {
    throw new Error(
      "No DATABASE_URL: run the e2e harness (bun run test:e2e) or keep DATABASE_URL in the repo .env.",
    );
  }
  const url = new URL(base);
  url.pathname = `/${process.env.CHECKSTACK_E2E_DB_NAME ?? "checkstack_e2e"}`;
  return url.toString();
}

function readEnvDatabaseUrl(): string | undefined {
  // Playwright runs the spec with the e2e package as cwd; walk up to the repo
  // root (where `bun --env-file=.env` also reads it from).
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, ".env");
    if (existsSync(candidate)) {
      const text = readFileSync(candidate, "utf8");
      for (const raw of text.split("\n")) {
        const line = raw.trim();
        const withoutExport = line.startsWith("export ") ? line.slice(7).trim() : line;
        if (!withoutExport.startsWith("DATABASE_URL=")) continue;
        const value = withoutExport.slice("DATABASE_URL=".length).trim();
        return value.replaceAll(/^["']|["']$/g, "");
      }
      return undefined;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

async function seed(): Promise<void> {
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO plugin_healthcheck.health_check_configurations
         (id, name, strategy_id, config, collectors, interval_seconds, paused)
       VALUES ($1, $2, 'logstream.logstream', $3::jsonb, '[]'::jsonb, 300, false)`,
      [CONFIG_ID, `E2E run history state-${NS}`, JSON.stringify({ streamId: `e2e-stream-${NS}` })],
    );
    for (let index = 0; index < FAILING_RUNS + PASSING_RUNS; index += 1) {
      const status = index < FAILING_RUNS ? "unhealthy" : "healthy";
      await client.query(
        `INSERT INTO plugin_healthcheck.health_check_runs
           (id, configuration_id, system_id, status, result, source_id, source_label, timestamp)
         VALUES ($1, $2, $3, $4::plugin_healthcheck.health_check_status, $5::jsonb, NULL, 'Local',
                 now() - make_interval(mins => $6))`,
        [crypto.randomUUID(), CONFIG_ID, SYSTEM_ID, status, JSON.stringify({ status, metadata: {} }), index],
      );
    }
  } finally {
    await client.end();
  }
}

test.describe("opening a run keeps the run history", () => {
  const seedOnce = seedOncePerWorker();
  test.beforeAll(() => seedOnce(seed));

  test("filters, page and list stay as they were", async ({ page }) => {
    await page.goto(`/health-checks/${CONFIG_ID}/systems/${SYSTEM_ID}?status=failing`, {
      timeout: 30_000,
    });
    const pageTwo = page.getByRole("button", { name: "Page 2" });
    await pageTwo.click({ timeout: 30_000 });
    await expect(pageTwo).toHaveAttribute("aria-current", "page");

    const rows = page.getByRole("listbox", { name: "Runs" }).getByRole("option");
    await expect(rows).toHaveCount(FAILING_RUNS - 25, { timeout: 30_000 });

    for (const index of [0, 1]) {
      await rows.nth(index).click();
      await expect(page).toHaveURL(
        new RegExp(String.raw`/systems/${SYSTEM_ID}/runs/[0-9a-f-]{36}\?status=failing$`),
      );
      // Still page 2 of the filtered list: the page was not remounted.
      await expect(pageTwo).toHaveAttribute("aria-current", "page");
      await expect(rows).toHaveCount(FAILING_RUNS - 25);
    }

    if (process.env.SHOTS_DIR) {
      await page.screenshot({
        path: `${process.env.SHOTS_DIR}/healthcheck-run-history-state.png`,
        fullPage: true,
      });
    }
  });

  test("the list follows the time range in the address, like the top bar", async ({ page }) => {
    const history = `/health-checks/${CONFIG_ID}/systems/${SYSTEM_ID}`;
    await page.goto(history, { timeout: 30_000 });
    await expect(
      page.getByRole("listbox", { name: "Runs" }).getByRole("option").first(),
    ).toBeVisible({ timeout: 30_000 });
    // Every run is from the last half hour.
    await page.goto(`${history}?from=now-7d&to=now-1d`, { timeout: 30_000 });
    await expect(page.getByText("No runs in this time range")).toBeVisible({ timeout: 30_000 });
  });
});
