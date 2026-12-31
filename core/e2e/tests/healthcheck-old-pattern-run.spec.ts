import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { test, expect, seedOncePerWorker } from "@checkstack/test-utils-frontend/playwright";

/**
 * Old-style pattern runs read by their REAL pattern, not "Pattern occurrence #1".
 *
 * A pattern-occurrence result recorded before the run-explanation feature has no
 * `pattern` evidence field, so `describeInstance` cannot name the item from the
 * result. The explanation now falls back to the check's CURRENT config and
 * resolves the pattern id to its template in ONE batched lookup
 * (`resolveInstanceText`). This drives the real run detail page against a run
 * seeded WITHOUT the `pattern` field and asserts the item reads by the pattern.
 *
 * Data is seeded straight into the plugin tables (a historic run has no public
 * API), reusing the harness's own database. Every id is namespaced per run so
 * the shared, parallel boot-once database never collides.
 */

const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;

const PATTERN_ID = `e2e-pattern-${NS}`;
const STREAM_ID = `e2e-stream-${NS}`;
const CONFIG_ID = crypto.randomUUID();
const RUN_ID = crypto.randomUUID();
const ENTRY_ID = crypto.randomUUID();
const SYSTEM_ID = `e2e-system-${NS}`;
const TEMPLATE = "Player <*> was kicked from the game";
const CHECK_NAME = `E2E old pattern run-${NS}`;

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

/** A stored pattern-occurrence result with NO `pattern` evidence field. */
const storedResult = {
  status: "unhealthy",
  metadata: {
    collectors: {
      [ENTRY_ID]: {
        _collectorId: "logstream.pattern-occurrence",
        occurrenceCount: 3,
        minutesSinceLastSeen: 2,
        _assertions: [
          {
            key: "occurrenceCount|equals|0",
            field: "occurrenceCount",
            operator: "equals",
            value: "0",
            valueType: "number",
            passed: false,
            state: "fail",
            actual: "3",
            ruleId: "rule-1",
          },
        ],
        _verdict: { verdict: "unhealthy", decidedBy: ["rule-1"], groups: [] },
      },
    },
  },
};

const collectors = [
  {
    id: ENTRY_ID,
    collectorId: "logstream.pattern-occurrence",
    config: { patternId: PATTERN_ID, windowSeconds: 300 },
    assertions: [{ field: "occurrenceCount", operator: "equals", value: 0 }],
  },
];

async function seed(): Promise<void> {
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    // The pattern the check currently watches, so the config resolves a template.
    await client.query(
      `INSERT INTO plugin_logstream.log_patterns
         (id, stream_id, template, token_count, first_seen_at, last_seen_at, sample_body, total_count, severity_max, hidden, origin)
       VALUES ($1, $2, $3, 6, now(), now(), $3, 1, 0, false, 'user')`,
      [PATTERN_ID, STREAM_ID, TEMPLATE],
    );
    // The check: a logstream check with one pattern-occurrence collector.
    await client.query(
      `INSERT INTO plugin_healthcheck.health_check_configurations
         (id, name, strategy_id, config, collectors, interval_seconds, paused)
       VALUES ($1, $2, 'logstream.logstream', $3::jsonb, $4::jsonb, 300, false)`,
      [CONFIG_ID, CHECK_NAME, JSON.stringify({ streamId: STREAM_ID }), JSON.stringify(collectors)],
    );
    // An OLD run: its result carries no `pattern`.
    await client.query(
      `INSERT INTO plugin_healthcheck.health_check_runs
         (id, configuration_id, system_id, status, result, source_id, source_label, timestamp)
       VALUES ($1, $2, $3, 'unhealthy'::plugin_healthcheck.health_check_status, $4::jsonb, NULL, 'Local', now())`,
      [RUN_ID, CONFIG_ID, SYSTEM_ID, JSON.stringify(storedResult)],
    );
  } finally {
    await client.end();
  }
}

test.describe("an old pattern run explains itself", () => {
  const seedOnce = seedOncePerWorker();
  test.beforeAll(() => seedOnce(seed));

  test("the run detail names the item by its current pattern, not a number", async ({
    page,
  }) => {
    await page.goto(
      `/health-checks/${CONFIG_ID}/systems/${SYSTEM_ID}/runs/${RUN_ID}`,
      { timeout: 30_000 },
    );

    const panel = page.locator("body");
    // The item reads by the pattern the check currently watches...
    await expect(panel).toContainText("Player <*> was kicked from the game", {
      timeout: 30_000,
    });
    // ...never the numbered fallback for a run whose result lacks the pattern.
    await expect(panel).not.toContainText("Pattern occurrence #1");

    if (process.env.SHOTS_DIR) {
      await page.screenshot({
        path: `${process.env.SHOTS_DIR}/healthcheck-old-run-pattern-name.png`,
        fullPage: true,
      });
    }
  });
});
