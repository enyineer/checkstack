import { and, gt, inArray, ne, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { TriageIssueDraft } from "@checkstack/triage-common";
import * as schema from "../schema";

/**
 * How far back a failing streak is looked for. A check that has failed for
 * longer reports "since" at the start of this window, which is what the run
 * retention could prove anyway.
 */
export const FAILING_SINCE_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

/** Streak starts, keyed by {@link failingSinceKey}; values are ISO timestamps. */
export type FailingSinceMap = ReadonlyMap<string, string>;

/** `(system, check, environment)` key; an env-less run has the empty environment. */
export function failingSinceKey({
  systemId,
  configurationId,
  environmentId,
}: {
  systemId: string;
  configurationId: string;
  environmentId: string | null;
}): string {
  return `${systemId}|${configurationId}|${environmentId ?? ""}`;
}

/** Reads when each failing slice's current streak started. */
export interface FailingSinceReader {
  readFailingSince(args: {
    systemIds: string[];
    configurationIds: string[];
    now: Date;
  }): Promise<FailingSinceMap>;
}

/**
 * ONE set-based query for every failing slice at once (no per-check reads):
 * for each `(system, check, environment)` the start of the current streak is
 * the oldest non-healthy run newer than that slice's last healthy run. The
 * lookup rides `health_check_runs_slice_recent_idx`; a slice that never was
 * healthy is bounded by {@link FAILING_SINCE_LOOKBACK_MS}.
 */
export function createFailingSinceReader({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): FailingSinceReader {
  const runs = schema.healthCheckRuns;
  return {
    async readFailingSince({ systemIds, configurationIds, now }) {
      if (systemIds.length === 0 || configurationIds.length === 0) {
        return new Map();
      }
      const cutoff = new Date(now.getTime() - FAILING_SINCE_LOOKBACK_MS);
      const rows = await db
        .select({
          systemId: runs.systemId,
          configurationId: runs.configurationId,
          environmentId: runs.environmentId,
          // `mapWith(column)` is load-bearing: the aggregate is raw SQL, so
          // without it the zone-less timestamp string reaches us unmapped and
          // `new Date(...)` would read it in the PROCESS time zone (a fresh
          // failure showed "1h" in CET). The column mapper pins it to UTC.
          since: sql<Date>`min(${runs.timestamp})`.mapWith(runs.timestamp),
        })
        .from(runs)
        .where(
          and(
            inArray(runs.systemId, systemIds),
            inArray(runs.configurationId, configurationIds),
            ne(runs.status, "healthy"),
            gt(runs.timestamp, cutoff),
            sql`
              ${runs.timestamp} > coalesce((
                            select max(h.timestamp) from health_check_runs h
                            where h.system_id = ${runs.systemId}
                              and h.configuration_id = ${runs.configurationId}
                              and h.environment_id is not distinct from ${runs.environmentId}
                              and h.status = 'healthy'
                          ), '-infinity'::timestamp)
            `,
          ),
        )
        .groupBy(runs.systemId, runs.configurationId, runs.environmentId);
      return new Map(
        rows.map((row) => [
          failingSinceKey(row),
          row.since.toISOString(),
        ]),
      );
    },
  };
}

/** PURE: `(configurationId, environmentId)` of a health-check draft's dedupe key. */
export function parseCheckDedupeKey({
  dedupeKey,
}: {
  dedupeKey: string;
}): { configurationId: string; environmentId: string | null } {
  const at = dedupeKey.indexOf(":");
  if (at === -1) return { configurationId: dedupeKey, environmentId: null };
  const environmentId = dedupeKey.slice(at + 1);
  return {
    configurationId: dedupeKey.slice(0, at),
    environmentId: environmentId === "" ? null : environmentId,
  };
}

/**
 * PURE: fill each draft's `since` from the streak starts. A draft of the
 * env-less fallback (the check has no slice breakdown) takes the earliest
 * streak start of any environment of that check. Drafts without a known
 * streak keep `since: null`.
 */
export function applyFailingSince({
  drafts,
  since,
}: {
  drafts: readonly TriageIssueDraft[];
  since: FailingSinceMap;
}): TriageIssueDraft[] {
  return drafts.map((draft) => {
    const { configurationId, environmentId } = parseCheckDedupeKey({
      dedupeKey: draft.dedupeKey,
    });
    const exact = since.get(
      failingSinceKey({ systemId: draft.systemId, configurationId, environmentId }),
    );
    if (exact) return { ...draft, since: exact };
    if (environmentId !== null) return draft;
    const prefix = `${draft.systemId}|${configurationId}|`;
    let earliest: string | undefined;
    for (const [key, value] of since) {
      if (key.startsWith(prefix) && (!earliest || value < earliest)) {
        earliest = value;
      }
    }
    return earliest ? { ...draft, since: earliest } : draft;
  });
}
