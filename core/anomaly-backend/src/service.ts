import { z } from "zod";
import {
  eq,
  and,
  desc,
  inArray,
  isNull,
  isNotNull,
  gte,
  lte,
  ne,
  sql,
  count,
} from "drizzle-orm";
import type { SafeDatabase, ScopedQueryRunner } from "@checkstack/backend-api";
import * as schema from "./schema";
import {
  createDirectAnomalyEntityWriter,
  type AnomalyEntityWriter,
} from "./anomaly-entity";
import {
  anomalySettingsConfig,
  anomalyAssignmentConfig,
  toVersionedRecord,
  storedAnomalyAssignment,
  storedAnomalySettings,
} from "./config";
import type { VersionedRecord } from "@checkstack/common";
import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import {
  resolveAssignmentSettings,
  sharedFieldPath,
  type AnomalyKind,
} from "@checkstack/anomaly-common";
import { isStoredFieldWatched } from "./collector-fields";
import type {
  AnomalyCounts,
  AnomalyDto,
  AnomalyPage,
  AnomalyRule,
  AnomalySettings,
  ListAnomaliesPageInput,
  PartialAnomalySettings,
} from "@checkstack/anomaly-common";
import {
  buildAnomalyRules,
  scopeAnomalyRuleSystemParts,
  decodeAnomalyCursor,
  encodeAnomalyCursor,
  foldAnomalyCounts,
} from "./rules.logic";

/** The stored anomaly settings, by check and by check and system. */
export interface LoadedAnomalySettings {
  templates: Map<string, AnomalySettings>;
  /** Keyed with {@link anomalyAssignmentKey}. */
  assignments: Map<string, PartialAnomalySettings>;
  /** Checks with a record that cannot be read: their settings are not known. */
  unreadable: Set<string>;
}

type AnomalyRow = typeof schema.anomalies.$inferSelect;

/** Project a stored anomaly row to its DTO (ISO timestamps). */
function toAnomalyDto(row: AnomalyRow): AnomalyDto {
  return {
    ...row,
    startedAt: row.startedAt.toISOString(),
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    recoveredAt: row.recoveredAt?.toISOString() ?? null,
    suppressedAt: row.suppressedAt?.toISOString() ?? null,
  };
}

/**
 * Composite map key for an assignment's (systemId, configurationId) pair.
 * `JSON.stringify` keeps the two ids unambiguously separated so no id value can
 * collide with the join.
 */
export function anomalyAssignmentKey(
  systemId: string,
  configurationId: string,
): string {
  return JSON.stringify([systemId, configurationId]);
}

/** The pair behind an {@link anomalyAssignmentKey}. */
export function parseAnomalyAssignmentKey(key: string): {
  systemId: string;
  configurationId: string;
} {
  const [systemId, configurationId] = z.tuple([z.string(), z.string()]).parse(JSON.parse(key));
  return { systemId, configurationId };
}

/** One active anomaly as the triage source words it. */
export interface ActiveTriageAnomalyRow {
  systemId: string;
  configurationId: string;
  environmentId: string | null;
  fieldPath: string;
  kind: "spike" | "drift";
  state: "anomaly" | "suspicious";
  /** What was observed (text: numbers, booleans and strings share the column). */
  observedValue: string;
  /** The learned normal value; null for a field with no numeric baseline. */
  baselineValue: number | null;
  /** ISO timestamp the deviation was first seen. */
  startedAt: string;
}

/**
 * What "open" counts: confirmed and not ignored. The count links to the Open
 * view of the Anomalies page, so it has to count what that view lists.
 */
export const isOpenAnomaly = () =>
  and(eq(schema.anomalies.state, "anomaly"), isNull(schema.anomalies.suppressedAt));

export class AnomalyService {
  constructor(
    private readonly db: SafeDatabase<typeof schema>,
    /**
     * Routes suppression writes (which flip the `anomaly` entity's `active`)
     * through the entity. Defaults to a plain write.
     */
    entityWriter?: AnomalyEntityWriter,
  ) {
    this.entityWriter = entityWriter ?? createDirectAnomalyEntityWriter({ db });
  }

  private readonly entityWriter: AnomalyEntityWriter;

  /**
   * The anomaly of this system (in one environment, when given) to check an
   * automation against: an open one first, else the one that started last.
   */
  async latestAnomalyIdForSystem({
    systemId,
    environmentId,
  }: {
    systemId: string;
    environmentId?: string;
  }): Promise<string | undefined> {
    const [row] = await this.db
      .select({ id: schema.anomalies.id })
      .from(schema.anomalies)
      .where(
        and(
          eq(schema.anomalies.systemId, systemId),
          environmentId
            ? eq(schema.anomalies.environmentId, environmentId)
            : undefined,
        ),
      )
      .orderBy(
        desc(
          and(
            ne(schema.anomalies.state, "recovered"),
            isNull(schema.anomalies.suppressedAt),
          )!,
        ),
        desc(schema.anomalies.startedAt),
      )
      .limit(1);
    return row?.id;
  }

  /**
   * Ids of the ACTIVE (open, unsuppressed) anomalies on these systems, in one
   * set-based query. `environmentIds` keeps only those environment slices;
   * `excludeEnvironmentIds` drops them (an env-less anomaly is never dropped
   * by an exclusion). Powers the automation outcome condition "System has an
   * active anomaly".
   */
  async listActiveAnomalyIdsForSystems({
    systemIds,
    environmentIds,
    excludeEnvironmentIds,
  }: {
    systemIds: ReadonlyArray<string>;
    environmentIds?: ReadonlyArray<string>;
    excludeEnvironmentIds?: ReadonlyArray<string>;
  }): Promise<string[]> {
    if (systemIds.length === 0) return [];
    if (environmentIds !== undefined && environmentIds.length === 0) return [];
    const rows = await this.db
      .select({
        id: schema.anomalies.id,
        environmentId: schema.anomalies.environmentId,
      })
      .from(schema.anomalies)
      .where(
        and(
          inArray(schema.anomalies.systemId, [...new Set(systemIds)]),
          ne(schema.anomalies.state, "recovered"),
          isNull(schema.anomalies.suppressedAt),
          environmentIds
            ? inArray(schema.anomalies.environmentId, [...environmentIds])
            : undefined,
        ),
      );
    const exclude = new Set(excludeEnvironmentIds);
    return rows
      .filter(
        (row) => row.environmentId === null || !exclude.has(row.environmentId),
      )
      .map((row) => row.id);
  }

  /** Distinct system ids that have anomaly rows (any state). */
  async listAnomalySystemIds(): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ systemId: schema.anomalies.systemId })
      .from(schema.anomalies);
    return rows.map((row) => row.systemId);
  }

  async getAnomalies(params: {
    systemId?: string;
    /** Restrict to these systems (the caller's readable scope). */
    systemIds?: string[];
    configurationId?: string;
    state?: schema.AnomalyState;
    kind?: schema.AnomalyKind;
    /**
     * Optional environment filter. Mirrors the proc input tristate (identical
     * to {@link getAnomalyBaselines}):
     * - `undefined` -> no env predicate (return every env for the given
     *   filters, e.g. the widget's cross-env feed).
     * - `null` -> only the env-less slice (environment_id IS NULL).
     * - a string -> only that environment's anomalies.
     */
    environmentId?: string | null;
    /**
     * Suppression filter. Defaults to "active": suppressed rows are excluded
     * from the active view. Pass "suppressed" to list only suppressed rows, or
     * "all" to ignore the suppression flag entirely.
     */
    suppression?: "active" | "suppressed" | "all";
    limit?: number;
  }) {
    const conditions = [];

    if (params.systemIds !== undefined) {
      if (params.systemIds.length === 0) return [];
      conditions.push(inArray(schema.anomalies.systemId, params.systemIds));
    }
    if (params.systemId) {
      conditions.push(eq(schema.anomalies.systemId, params.systemId));
    }
    if (params.configurationId) {
      conditions.push(
        eq(schema.anomalies.configurationId, params.configurationId),
      );
    }
    if (params.environmentId !== undefined) {
      conditions.push(
        params.environmentId === null
          ? isNull(schema.anomalies.environmentId)
          : eq(schema.anomalies.environmentId, params.environmentId),
      );
    }
    if (params.state) {
      conditions.push(eq(schema.anomalies.state, params.state));
    }
    if (params.kind) {
      conditions.push(eq(schema.anomalies.kind, params.kind));
    }

    const suppression = params.suppression ?? "active";
    if (suppression === "active") {
      conditions.push(isNull(schema.anomalies.suppressedAt));
    } else if (suppression === "suppressed") {
      conditions.push(isNotNull(schema.anomalies.suppressedAt));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const results = await this.db
      .select()
      .from(schema.anomalies)
      .where(whereClause)
      .orderBy(desc(schema.anomalies.startedAt), desc(schema.anomalies.id))
      .limit(params.limit ?? 50);

    return results.map((r) => ({
      ...r,
      startedAt: r.startedAt.toISOString(),

      confirmedAt: r.confirmedAt?.toISOString() ?? null,

      recoveredAt: r.recoveredAt?.toISOString() ?? null,

      suppressedAt: r.suppressedAt?.toISOString() ?? null,
    }));
  }

  /**
   * One keyset page of the anomaly feed, newest first (`started_at DESC, id
   * DESC`, served by `anomalies_started_id_idx`). The cursor carries the last
   * row's `started_at` as Postgres prints it, so microsecond timestamps never
   * skip or repeat rows at a page boundary.
   */
  async listAnomaliesPage(
    params: Omit<ListAnomaliesPageInput, "limit"> & { limit?: number },
  ): Promise<AnomalyPage> {
    const limit = params.limit ?? 50;
    const conditions = [];
    if (params.systemIds !== undefined) {
      if (params.systemIds.length === 0) return { items: [], nextCursor: null };
      conditions.push(inArray(schema.anomalies.systemId, params.systemIds));
    }
    if (params.configurationId) {
      conditions.push(
        eq(schema.anomalies.configurationId, params.configurationId),
      );
    }
    if (params.environmentId !== undefined) {
      conditions.push(
        params.environmentId === null
          ? isNull(schema.anomalies.environmentId)
          : eq(schema.anomalies.environmentId, params.environmentId),
      );
    }
    if (params.states !== undefined && params.states.length > 0) {
      conditions.push(inArray(schema.anomalies.state, params.states));
    }
    if (params.kind) {
      conditions.push(eq(schema.anomalies.kind, params.kind));
    }
    const suppression = params.suppression ?? "active";
    if (suppression === "active") {
      conditions.push(isNull(schema.anomalies.suppressedAt));
    } else if (suppression === "suppressed") {
      conditions.push(isNotNull(schema.anomalies.suppressedAt));
    }
    if (params.startDate) conditions.push(gte(schema.anomalies.startedAt, params.startDate));
    if (params.endDate) conditions.push(lte(schema.anomalies.startedAt, params.endDate));
    const cursor = params.cursor ? decodeAnomalyCursor(params.cursor) : undefined;
    if (cursor) {
      conditions.push(
        sql`(${schema.anomalies.startedAt}, ${schema.anomalies.id}) < (${cursor.startedAt}::timestamp, ${cursor.id}::uuid)`,
      );
    }

    const rows = await this.db
      .select({
        row: schema.anomalies,
        startedAtText: sql<string>`${schema.anomalies.startedAt}::text`,
      })
      .from(schema.anomalies)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(schema.anomalies.startedAt), desc(schema.anomalies.id))
      .limit(limit + 1);

    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map(({ row }) => toAnomalyDto(row)),
      nextCursor:
        rows.length > limit && last
          ? encodeAnomalyCursor({ startedAt: last.startedAtText, id: last.row.id })
          : null,
    };
  }

  /**
   * Open-anomaly counts (active, suspicious, suppressed), optionally for some
   * systems. One grouped read; recovered rows are excluded in SQL.
   */
  async getAnomalyCounts({
    systemIds,
  }: {
    systemIds?: string[];
  }): Promise<AnomalyCounts> {
    if (systemIds !== undefined && systemIds.length === 0) {
      return { active: 0, suspicious: 0, suppressed: 0 };
    }
    const suppressed = sql<boolean>`${schema.anomalies.suppressedAt} IS NOT NULL`;
    const conditions = [ne(schema.anomalies.state, "recovered")];
    if (systemIds !== undefined) {
      conditions.push(inArray(schema.anomalies.systemId, systemIds));
    }
    const rows = await this.db
      .select({
        state: schema.anomalies.state,
        suppressed,
        count: count(),
      })
      .from(schema.anomalies)
      .where(and(...conditions))
      .groupBy(schema.anomalies.state, suppressed);
    return foldAnomalyCounts({
      rows: rows.map((row) => ({
        state: row.state,
        suppressed: Boolean(row.suppressed),
        count: Number(row.count),
      })),
    });
  }

  /**
   * The anomaly rules of every health check that has stored settings, a
   * per-system exception or an open anomaly, keyed by configuration id. Three
   * set-based reads (no per-check queries).
   *
   * `readableSystems` narrows the system-attached parts (exceptions and open
   * anomaly counts) to the systems the caller can read; `undefined` from it
   * means "no restriction". A check listed only because of an unreadable
   * system's exception or anomaly is omitted, so neither a private system's
   * id nor its anomaly count leaks.
   */
  async listAnomalyRules({
    readableSystems,
  }: {
    readableSystems: (
      systemIds: string[],
    ) => Promise<ReadonlySet<string> | undefined>;
  }): Promise<Record<string, AnomalyRule>> {
    const [templateRows, allAssignmentRows, allActiveRows] = await Promise.all([
      this.db.select().from(schema.anomalyConfigurations),
      this.db.select().from(schema.anomalyAssignments),
      this.db
        .select({
          configurationId: schema.anomalies.configurationId,
          systemId: schema.anomalies.systemId,
          count: count(),
        })
        .from(schema.anomalies)
        .where(
          isOpenAnomaly(),
        )
        .groupBy(schema.anomalies.configurationId, schema.anomalies.systemId),
    ]);
    const readable = await readableSystems([
      ...new Set([
        ...allAssignmentRows.map((row) => row.systemId),
        ...allActiveRows.map((row) => row.systemId),
      ]),
    ]);
    const { assignments: assignmentRows, activeCounts } =
      scopeAnomalyRuleSystemParts({
        assignments: allAssignmentRows,
        activeRows: allActiveRows.map((row) => ({
          ...row,
          count: Number(row.count),
        })),
        readable,
      });
    const templates = await Promise.all(
      templateRows.map(async (row) => {
        const parsed = await anomalySettingsConfig.parseRecord(
          toVersionedRecord(row.config),
        );
        return { configurationId: row.configurationId, settings: parsed.data };
      }),
    );
    const assignments = await Promise.all(
      assignmentRows.map(async (row) => {
        const parsed = await anomalyAssignmentConfig.parseRecord(
          toVersionedRecord(row.config),
        );
        return {
          systemId: row.systemId,
          configurationId: row.configurationId,
          override: parsed.data,
        };
      }),
    );
    return buildAnomalyRules({
      templates,
      assignments,
      activeCounts,
    });
  }

  /**
   * Return the current "problem" anomaly rows across ALL systems, for the
   * dashboard `system.issues` aggregator. Mirrors the frontend filler's two
   * active queries (state = anomaly | suspicious, suppressed rows excluded) in a
   * single global read so the backend signals match the frontend ones. Reads
   * from shared, durable storage so every pod returns the same answer.
   */
  async getActiveSignalAnomalies(): Promise<
    Array<{
      systemId: string;
      configurationId: string;
      environmentId: string | null;
      fieldPath: string;
      startedAt: string;
      state: schema.AnomalyState;
    }>
  > {
    const rows = await this.db
      .select({
        systemId: schema.anomalies.systemId,
        configurationId: schema.anomalies.configurationId,
        environmentId: schema.anomalies.environmentId,
        fieldPath: schema.anomalies.fieldPath,
        startedAt: schema.anomalies.startedAt,
        state: schema.anomalies.state,
      })
      .from(schema.anomalies)
      .where(
        and(
          inArray(schema.anomalies.state, ["anomaly", "suspicious"]),
          isNull(schema.anomalies.suppressedAt),
        ),
      )
      .orderBy(desc(schema.anomalies.startedAt));

    return rows.map((r) => ({
      ...r,
      startedAt: r.startedAt.toISOString(),
    }));
  }

  /**
   * The unsuppressed anomalies in `states` with what triage needs to word them
   * (kind, observed and baseline values). One indexed read of the shared table,
   * identical on every pod.
   */
  async getActiveTriageAnomalies({
    states,
  }: {
    states: ReadonlyArray<"anomaly" | "suspicious">;
  }): Promise<ActiveTriageAnomalyRow[]> {
    if (states.length === 0) return [];
    const rows = await this.db
      .select({
        systemId: schema.anomalies.systemId,
        configurationId: schema.anomalies.configurationId,
        environmentId: schema.anomalies.environmentId,
        fieldPath: schema.anomalies.fieldPath,
        kind: schema.anomalies.kind,
        state: schema.anomalies.state,
        observedValue: schema.anomalies.observedValue,
        baselineValue: schema.anomalies.baselineValue,
        startedAt: schema.anomalies.startedAt,
      })
      .from(schema.anomalies)
      .where(
        and(
          inArray(schema.anomalies.state, [...states]),
          isNull(schema.anomalies.suppressedAt),
        ),
      )
      .orderBy(desc(schema.anomalies.startedAt));
    return rows.map((row) => ({
      ...row,
      state: row.state as "anomaly" | "suspicious",
      startedAt: row.startedAt.toISOString(),
    }));
  }

  /**
   * Globally suppress a single anomaly row. Snapshots the current observed
   * value and baseline so the inline detector can auto-unsuppress once the
   * metric "changes again" (moves outside the relative reactivation band).
   *
   * The mutation is scoped by BOTH `anomalyId` and `systemId` — the access
   * gate authorizes the caller on `systemId`, so we must verify the target row
   * actually belongs to that system, otherwise a user with `feed.manage` on
   * system A could suppress system B's anomaly by passing B's id (IDOR).
   *
   * Only confirmed (`state === "anomaly"`) rows can be suppressed: the
   * auto-unsuppress re-evaluation lives in the confirmed-anomaly branch of the
   * detector, and a suppressed suspicious row would otherwise still confirm and
   * notify. Returns false if no matching confirmed row exists.
   */
  async suppressAnomaly({
    anomalyId,
    systemId,
  }: {
    anomalyId: string;
    systemId: string;
  }): Promise<boolean> {
    const [existing] = await this.db
      .select()
      .from(schema.anomalies)
      .where(
        and(
          eq(schema.anomalies.id, anomalyId),
          eq(schema.anomalies.systemId, systemId),
        ),
      )
      .limit(1);

    if (!existing || existing.state !== "anomaly") return false;

    const observedNumeric = Number(existing.observedValue);

    await this.entityWriter.write({
      id: anomalyId,
      apply: async ({ tx }) => {
        await tx
          .update(schema.anomalies)
          .set({
            suppressedAt: new Date(),
            suppressedValue: Number.isFinite(observedNumeric)
              ? observedNumeric
              : null,
            suppressedBaseline: existing.baselineValue,
          })
          .where(
            and(
              eq(schema.anomalies.id, anomalyId),
              eq(schema.anomalies.systemId, systemId),
            ),
          );
      },
    });

    return true;
  }

  /**
   * Clear suppression on a single anomaly row. Scoped by both `anomalyId` and
   * `systemId` for the same IDOR reason as {@link suppressAnomaly}.
   */
  async unsuppressAnomaly({
    anomalyId,
    systemId,
  }: {
    anomalyId: string;
    systemId: string;
  }): Promise<boolean> {
    const [existing] = await this.db
      .select()
      .from(schema.anomalies)
      .where(
        and(
          eq(schema.anomalies.id, anomalyId),
          eq(schema.anomalies.systemId, systemId),
        ),
      )
      .limit(1);

    if (!existing) return false;

    await this.entityWriter.write({
      id: anomalyId,
      apply: async ({ tx }) => {
        await tx
          .update(schema.anomalies)
          .set({
            suppressedAt: null,
            suppressedValue: null,
            suppressedBaseline: null,
          })
          .where(
            and(
              eq(schema.anomalies.id, anomalyId),
              eq(schema.anomalies.systemId, systemId),
            ),
          );
      },
    });

    return true;
  }

  async getAnomalyBaselines(params: {
    systemId: string;
    configurationId: string;
    /**
     * Optional environment filter. Mirrors the proc input tristate:
     * - `undefined` → no env predicate (return every env for this
     *   system+config, e.g. the single-env rollup drawer or non-scoped
     *   callers).
     * - `null` → only the env-less slice (environment_id IS NULL).
     * - a string → only that environment's baselines.
     */
    environmentId?: string | null;
  }) {
    const conditions = [
      eq(schema.anomalyBaselines.systemId, params.systemId),
      eq(schema.anomalyBaselines.configurationId, params.configurationId),
    ];

    if (params.environmentId !== undefined) {
      conditions.push(
        params.environmentId === null
          ? isNull(schema.anomalyBaselines.environmentId)
          : eq(schema.anomalyBaselines.environmentId, params.environmentId),
      );
    }

    const results = await this.db
      .select()
      .from(schema.anomalyBaselines)
      .where(and(...conditions));

    return results.map((r) => ({
      ...r,
      environmentId: r.environmentId,
      computedAt: r.computedAt.toISOString(),
    }));
  }

  async getAnomalyConfig(
    configurationId: string,
  ): Promise<VersionedRecord<AnomalySettings>> {
    const [result] = await this.db
      .select()
      .from(schema.anomalyConfigurations)
      .where(eq(schema.anomalyConfigurations.configurationId, configurationId));

    if (!result) {
      // Return default configuration wrapper
      return anomalySettingsConfig.create({
        enabled: true,
        baselineWindow: "7d",
        notify: true,
      });
    }

    // Migrate-then-validate the stored record on read. `version: 1` with no
    // migrations today, so this is behavior-preserving now and stays correct
    // once a migration is added.
    return anomalySettingsConfig.parseRecord(toVersionedRecord(result.config));
  }

  /**
   * The stored settings in one read per table: of every check, or of one check
   * (and one system). What is not stored is absent and means the defaults. A
   * record that cannot be read names its check in `unreadable` instead of
   * passing for "no settings".
   */
  async loadAnomalySettings({
    configurationId,
    systemId,
    runner = this.db,
  }: {
    configurationId?: string;
    systemId?: string;
    runner?: ScopedQueryRunner<typeof schema>;
  } = {}): Promise<LoadedAnomalySettings> {
    const { anomalyConfigurations, anomalyAssignments } = schema;
    const templateRows = await runner
      .select()
      .from(anomalyConfigurations)
      .where(
        configurationId === undefined
          ? undefined
          : eq(anomalyConfigurations.configurationId, configurationId),
      );
    const assignmentRows = await runner
      .select()
      .from(anomalyAssignments)
      .where(
        and(
          configurationId === undefined
            ? undefined
            : eq(anomalyAssignments.configurationId, configurationId),
          systemId === undefined ? undefined : eq(anomalyAssignments.systemId, systemId),
        ),
      );
    const loaded: LoadedAnomalySettings = {
      templates: new Map(),
      assignments: new Map(),
      unreadable: new Set(),
    };
    for (const row of templateRows) {
      try {
        const { data } = await anomalySettingsConfig.parseRecord(toVersionedRecord(row.config));
        loaded.templates.set(row.configurationId, data);
      } catch {
        loaded.unreadable.add(row.configurationId);
      }
    }
    for (const row of assignmentRows) {
      try {
        const { data } = await anomalyAssignmentConfig.parseRecord(toVersionedRecord(row.config));
        loaded.assignments.set(anomalyAssignmentKey(row.systemId, row.configurationId), data);
      } catch {
        loaded.unreadable.add(row.configurationId);
      }
    }
    return loaded;
  }

  async updateAnomalyConfig(
    configurationId: string,
    configData: AnomalySettings,
  ) {
    const newConfigRecord = anomalySettingsConfig.create(configData);

    const storedRecord = storedAnomalySettings(newConfigRecord.data);

    await this.db
      .insert(schema.anomalyConfigurations)
      .values({
        configurationId,
        config: storedRecord,
      })
      .onConflictDoUpdate({
        target: [schema.anomalyConfigurations.configurationId],
        set: { config: storedRecord },
      });

    // Return the validated record (typed), rather than the untyped jsonb
    // round-trip.
    return newConfigRecord;
  }

  async getAnomalyAssignmentConfig(systemId: string, configurationId: string) {
    const [result] = await this.db
      .select()
      .from(schema.anomalyAssignments)
      .where(
        and(
          eq(schema.anomalyAssignments.systemId, systemId),
          eq(schema.anomalyAssignments.configurationId, configurationId),
        ),
      );

    if (!result) return;

    // Migrate-then-validate the stored override record on read (see
    // getAnomalyConfig). `version: 1` no-migrations today.
    return anomalyAssignmentConfig.parseRecord(
      toVersionedRecord(result.config),
    );
  }

  /** The checks with at least one overridden setting on this system. */
  async listOverriddenConfigurationIds({
    systemId,
  }: {
    systemId: string;
  }): Promise<string[]> {
    const rows = await this.db
      .select()
      .from(schema.anomalyAssignments)
      .where(eq(schema.anomalyAssignments.systemId, systemId));
    const overridden = await Promise.all(
      rows.map(async (row) => {
        const { data } = await anomalyAssignmentConfig.parseRecord(
          toVersionedRecord(row.config),
        );
        return Object.keys(data).length > 0 ? [row.configurationId] : [];
      }),
    );
    return overridden.flat();
  }

  async updateAnomalyAssignmentConfig(
    systemId: string,
    configurationId: string,
    configData: PartialAnomalySettings,
  ) {
    const newConfigRecord = anomalyAssignmentConfig.create(configData);

    const storedRecord = storedAnomalyAssignment(newConfigRecord.data);

    await this.db
      .insert(schema.anomalyAssignments)
      .values({
        systemId,
        configurationId,
        config: storedRecord,
      })
      .onConflictDoUpdate({
        target: [
          schema.anomalyAssignments.systemId,
          schema.anomalyAssignments.configurationId,
        ],
        set: { config: storedRecord },
      });

    // Return the validated record (typed).
    return newConfigRecord;
  }

  /**
   * List anomaly-notification mutes for a user. Optionally narrow to one
   * system. Returns the same shape as the DTO (mutedAt is ISO-formatted).
   */
  async listMutes({
    userId,
    systemId,
  }: {
    userId: string;
    systemId?: string;
  }) {
    const conditions = [eq(schema.anomalyNotificationMutes.userId, userId)];
    if (systemId !== undefined) {
      conditions.push(eq(schema.anomalyNotificationMutes.systemId, systemId));
    }

    const rows = await this.db
      .select()
      .from(schema.anomalyNotificationMutes)
      .where(and(...conditions));

    return rows.map((r) => ({
      systemId: r.systemId,
      fieldPath: r.fieldPath,
      mutedAt: r.mutedAt.toISOString(),
    }));
  }

  async addMute({
    userId,
    systemId,
    fieldPath,
  }: {
    userId: string;
    systemId: string;
    fieldPath: string;
  }) {
    await this.db
      .insert(schema.anomalyNotificationMutes)
      .values({ userId, systemId, fieldPath })
      .onConflictDoNothing();
  }

  async removeMute({
    userId,
    systemId,
    fieldPath,
  }: {
    userId: string;
    systemId: string;
    fieldPath: string;
  }) {
    await this.db
      .delete(schema.anomalyNotificationMutes)
      .where(
        and(
          eq(schema.anomalyNotificationMutes.userId, userId),
          eq(schema.anomalyNotificationMutes.systemId, systemId),
          eq(schema.anomalyNotificationMutes.fieldPath, fieldPath),
        ),
      );
  }

  /**
   * Whether the message about an anomaly goes out under the settings of this
   * moment, and whether the value is watched at all by now.
   */
  async resolveDelivery({
    problem: { systemId, configurationId, fieldPath, anomalyKind },
    collectorRegistry,
  }: {
    problem: {
      systemId: string;
      configurationId: string;
      fieldPath: string;
      anomalyKind: AnomalyKind;
    };
    collectorRegistry: CollectorRegistry;
  }): Promise<{ notify: boolean; watched: boolean }> {
    const settings = await this.loadAnomalySettings({ configurationId, systemId });
    if (settings.unreadable.has(configurationId)) {
      throw new Error("The anomaly settings of this health check cannot be read", {
        cause: { configurationId },
      });
    }
    const templateConfig = settings.templates.get(configurationId);
    const assignmentConfig = settings.assignments.get(
      anomalyAssignmentKey(systemId, configurationId),
    );
    return {
      notify: resolveAssignmentSettings({ templateConfig, assignmentConfig }).notify,
      watched: isStoredFieldWatched({
        fieldPath,
        kind: anomalyKind,
        collectorRegistry,
        templateConfig,
        assignmentConfig,
      }),
    };
  }

  /** Forget the settings and baselines of a check that was deleted. */
  async removeCheckData({ configurationId }: { configurationId: string }): Promise<void> {
    await this.db
      .delete(schema.anomalyBaselines)
      .where(eq(schema.anomalyBaselines.configurationId, configurationId));
    await this.db
      .delete(schema.anomalyAssignments)
      .where(eq(schema.anomalyAssignments.configurationId, configurationId));
    await this.db
      .delete(schema.anomalyConfigurations)
      .where(eq(schema.anomalyConfigurations.configurationId, configurationId));
  }

  /** One anomaly row by id (the problem report of a suppression change). */
  async getAnomalyRow({
    anomalyId,
  }: {
    anomalyId: string;
  }): Promise<typeof schema.anomalies.$inferSelect | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.anomalies)
      .where(eq(schema.anomalies.id, anomalyId))
      .limit(1);
    return row;
  }

  /**
   * For a given (system, fieldPath), return the set of userIds that have
   * muted notifications. A row with empty fieldPath ("") for the system
   * counts as a mute regardless of which field triggered the dispatch.
   * Used by the notification dispatcher to populate `excludeUserIds`.
   *
   * `candidateUserIds` is optional — when omitted, returns every user
   * that ever muted this (system, field). The notification backend
   * intersects against actual followers anyway, so a broader exclude
   * set is harmless.
   */
  async getMutedUserIds({
    systemId,
    fieldPath,
    candidateUserIds,
  }: {
    systemId: string;
    fieldPath: string;
    candidateUserIds?: string[];
  }): Promise<Set<string>> {
    const conditions = [
      eq(schema.anomalyNotificationMutes.systemId, systemId),
      // "" mutes the system, the shared path the field on every item of its type.
      inArray(schema.anomalyNotificationMutes.fieldPath, [
        fieldPath,
        sharedFieldPath({ fieldPath }),
        "",
      ]),
    ];
    if (candidateUserIds !== undefined) {
      if (candidateUserIds.length === 0) return new Set();
      conditions.push(
        inArray(schema.anomalyNotificationMutes.userId, candidateUserIds),
      );
    }

    const rows = await this.db
      .select({ userId: schema.anomalyNotificationMutes.userId })
      .from(schema.anomalyNotificationMutes)
      .where(and(...conditions));

    return new Set(rows.map((r) => r.userId));
  }
}
