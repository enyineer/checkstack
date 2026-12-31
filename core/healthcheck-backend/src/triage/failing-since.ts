import { sql } from "drizzle-orm";
import { z } from "zod";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { TriageIssueDraft } from "@checkstack/triage-common";
import * as schema from "../schema";
import { slicesCte, timestampColumn } from "../run-reads";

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

const streakRow = z.object({
  system_id: z.string(),
  configuration_id: z.string(),
  environment_id: z.string().nullable(),
  since: timestampColumn,
});

/**
 * ONE set-based query for every failing slice at once (no per-check reads):
 * for each `(system, check, environment)` the start of the current streak is
 * the oldest non-healthy run newer than that environment's last healthy run,
 * over all its locations, at most {@link FAILING_SINCE_LOOKBACK_MS} back.
 *
 * It reads TWO rows per slice, however long the streak: the newest healthy run
 * (`health_check_runs_slice_healthy_idx`) and the first run after it
 * (`health_check_runs_slice_idx`).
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
      // As the column stores it, so it is compared as UTC.
      const cutoff = runs.timestamp.mapToDriverValue(
        new Date(now.getTime() - FAILING_SINCE_LOOKBACK_MS),
      );
      const pairs = systemIds.flatMap((systemId) =>
        configurationIds.map((configurationId) => ({ systemId, configurationId })),
      );
      const { rows } = await db.execute(sql`
        ${slicesCte({ pairs })}, streak_bounds(system_id, configuration_id, env, healthy_at) as (
          select s.system_id, s.configuration_id, s.env, max(healthy.at)
          from slices s
          left join lateral (
            select r.timestamp as at from ${runs} r
            where r.system_id = s.system_id and r.configuration_id = s.configuration_id
              and coalesce(r.environment_id, '') = s.env and coalesce(r.source_id, '') = s.src
              and r.status = 'healthy'
            order by r.timestamp desc limit 1
          ) healthy on true
          group by s.system_id, s.configuration_id, s.env
        )
        select s.system_id, s.configuration_id, nullif(s.env, '') as environment_id,
          min(first.at) as since
        from slices s
        join streak_bounds b using (system_id, configuration_id, env)
        cross join lateral (
          select r.timestamp as at from ${runs} r
          where r.system_id = s.system_id and r.configuration_id = s.configuration_id
            and coalesce(r.environment_id, '') = s.env and coalesce(r.source_id, '') = s.src
            and r.status <> 'healthy'
            and r.timestamp > greatest(b.healthy_at, ${cutoff}::timestamp)
          order by r.timestamp limit 1
        ) first
        group by s.system_id, s.configuration_id, s.env
      `);
      return new Map(
        rows.map((row) => {
          const parsed = streakRow.parse(row);
          return [
            failingSinceKey({
              systemId: parsed.system_id,
              configurationId: parsed.configuration_id,
              environmentId: parsed.environment_id,
            }),
            parsed.since.toISOString(),
          ];
        }),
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
