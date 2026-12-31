import { sql, type SQL } from "drizzle-orm";
import { healthCheckRuns } from "./schema";

/**
 * Server-side run filters of the runs viewer, as SQL over the stored run
 * `result` (jsonb), so `total` and every page reflect the filter instead of
 * narrowing only the page in hand.
 *
 * They mirror the viewer's pure logic in `@checkstack/healthcheck-frontend`
 * (`run-viewer.logic.ts`: `isTransportFailure`, `runFailingRules`) exactly:
 *
 * - TRANSPORT FAILURE: a non-healthy run whose `metadata.transport` is an
 *   object, whose `metadata.connected` is `false`, or one of whose collector
 *   entries carries a non-empty `_collectorError` (the probe could not
 *   complete).
 * - FAILED: an unhealthy run that is NOT a transport failure (a rule failed).
 * - FAILING RULE: some collector entry has an `_assertions` outcome with that
 *   `key` whose state is `fail` or `error` (pre-v2 rows: `passed: false`).
 */

/** `metadata.collectors` as a jsonb object, or `{}` when absent/malformed. */
const collectorsObject = sql`
  (CASE WHEN jsonb_typeof(${healthCheckRuns.result} -> 'metadata' -> 'collectors') = 'object'
    THEN ${healthCheckRuns.result} -> 'metadata' -> 'collectors' ELSE '{}'::jsonb END)
`;

/**
 * Whether the run failed in transport (see the module comment). Never NULL
 * (a missing key compares as NULL in SQL), so `NOT` of it is safe.
 */
export function transportFailureSql(): SQL {
  return sql`
    COALESCE(${healthCheckRuns.status} <> 'healthy' AND (
        jsonb_typeof(${healthCheckRuns.result} -> 'metadata' -> 'transport') = 'object'
        OR (${healthCheckRuns.result} -> 'metadata' -> 'connected') = 'false'::jsonb
        OR EXISTS (
          SELECT 1 FROM jsonb_each(${collectorsObject}) AS entry(id, value)
          WHERE jsonb_typeof(entry.value) = 'object'
            AND jsonb_typeof(entry.value -> '_collectorError') = 'string'
            AND entry.value ->> '_collectorError' <> ''
        )
      ), false)
  `;
}

/** The verdict pills the server applies (`failed` / `transport`). */
export type RunVerdictFilter = "failed" | "transport";

export function runVerdictFilterSql({ verdict }: { verdict: RunVerdictFilter }): SQL {
  return verdict === "transport"
    ? transportFailureSql()
    : sql`(${healthCheckRuns.status} = 'unhealthy' AND NOT ${transportFailureSql()})`;
}

/** Runs where the rule with this semantic key failed (or errored). */
export function failingRuleSql({ ruleKey }: { ruleKey: string }): SQL {
  return sql`
    EXISTS (
        SELECT 1
          FROM jsonb_each(${collectorsObject}) AS entry(id, value),
               jsonb_array_elements(
                 CASE WHEN jsonb_typeof(entry.value -> '_assertions') = 'array'
                   THEN entry.value -> '_assertions' ELSE '[]'::jsonb END
               ) AS outcome(value)
         WHERE jsonb_typeof(outcome.value) = 'object'
           AND outcome.value ->> 'key' = ${ruleKey}
           AND COALESCE(
                 outcome.value ->> 'state',
                 CASE WHEN outcome.value -> 'passed' = 'true'::jsonb THEN 'pass' ELSE 'fail' END
               ) IN ('fail', 'error')
      )
  `;
}

/**
 * The newest run that did not pass of each listed check on its system. One
 * index lookup per pair (`health_check_runs_check_recent_idx`, newest first),
 * so it does not read the history of a check that has been failing for days.
 */
export function latestFailureSql({
  checks,
  environmentId,
}: {
  checks: ReadonlyArray<{ configurationId: string; systemId: string }>;
  /** `null`: runs without an environment; `undefined`: every environment. */
  environmentId?: string | null;
}): SQL {
  const pairs = sql.join(
    checks.map((check) => sql`(${check.systemId}::text, ${check.configurationId}::uuid)`),
    sql`, `,
  );
  const inEnvironment =
    environmentId === undefined
      ? sql``
      : environmentId === null
        ? sql`AND r.environment_id IS NULL`
        : sql`AND r.environment_id = ${environmentId}`;
  return sql`
    ${healthCheckRuns.id} IN (
        SELECT newest.id
        FROM (VALUES ${pairs}) AS wanted(system_id, configuration_id)
        CROSS JOIN LATERAL (
          SELECT r.id FROM ${healthCheckRuns} AS r
          WHERE r.system_id = wanted.system_id
            AND r.configuration_id = wanted.configuration_id
            AND r.status <> 'healthy' ${inEnvironment}
          ORDER BY r.timestamp DESC
          LIMIT 1
        ) AS newest
      )
  `;
}
