import { and, eq, inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { TriageCoverageGap } from "@checkstack/triage-backend-api";
import * as schema from "./schema";

/** Systems per query: stays far below Postgres' bind-parameter limit. */
export const COVERAGE_QUERY_BATCH = 5000;

/**
 * The systems of `systemIds` with NO enabled health-check assignment (a
 * disabled assignment does not monitor anything). ONE set-based read per batch,
 * served by the `(system_id, configuration_id)` primary key.
 */
export async function listSystemIdsWithoutChecks({
  db,
  systemIds,
}: {
  db: SafeDatabase<typeof schema>;
  systemIds: readonly string[];
}): Promise<string[]> {
  const monitored = new Set<string>();
  for (let start = 0; start < systemIds.length; start += COVERAGE_QUERY_BATCH) {
    const rows = await db
      .selectDistinct({ systemId: schema.systemHealthChecks.systemId })
      .from(schema.systemHealthChecks)
      .where(
        and(
          inArray(
            schema.systemHealthChecks.systemId,
            systemIds.slice(start, start + COVERAGE_QUERY_BATCH),
          ),
          eq(schema.systemHealthChecks.enabled, true),
        ),
      );
    for (const row of rows) monitored.add(row.systemId);
  }
  return systemIds.filter((id) => !monitored.has(id));
}

/**
 * Home's "without checks" gap: systems of the scope with no enabled health
 * check assigned. The link (built by triage) opens the systems list filtered to
 * exactly these systems (`?coverage=no-checks`); a system's Checks tab is where a check is
 * assigned.
 */
export function createNoChecksCoverageGap({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): TriageCoverageGap {
  return {
    id: "healthcheck.no-checks",
    label: "without checks",
    order: 20,
    // A system without checks has no measured status: not "Up" on Home.
    unmeasured: true,
    describe: async ({ systemIds }) => ({
      systemIds: await listSystemIdsWithoutChecks({ db, systemIds }),
    }),
  };
}
