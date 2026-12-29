import type { SafeDatabase } from "@checkstack/backend-api";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { InferClient, Logger } from "@checkstack/common";
import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import type { SignalService } from "@checkstack/signal-common";
import { ANOMALY_STATE_CHANGED, type AnomalyMetadata } from "@checkstack/anomaly-common";
import { and, eq, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import * as schema from "./schema";
import type { AnomalyEntityWriter } from "./anomaly-entity";
import { isStoredFieldWatched } from "./collector-fields";
import { reportAnomalyProblem, type AnomalyProblems } from "./problems";
import type { AnomalyCacheInvalidator } from "./router-cache";
import { anomalyAssignmentKey, type LoadedAnomalySettings } from "./service";

/** A row of the `anomalies` table. */
export type AnomalyRow = typeof schema.anomalies.$inferSelect;

/** What it takes to end an anomaly wherever people can see it. */
export interface AnomalyLifecycleDeps {
  db: SafeDatabase<typeof schema>;
  entityWriter: AnomalyEntityWriter;
  routerCache?: AnomalyCacheInvalidator;
  signalService?: Pick<SignalService, "broadcast">;
  problems: AnomalyProblems;
  catalogClient: InferClient<typeof CatalogApi>;
  logger: Logger;
}

const isOpenRow = () => inArray(schema.anomalies.state, ["suspicious", "anomaly"]);

/** Whether the row still stands for a level (or trend) the metric settled at. */
const hasSettledMarker = () =>
  or(
    isNotNull(sql`${schema.anomalies.metadata} -> 'settledLevel'`),
    isNotNull(sql`${schema.anomalies.metadata} -> 'settledDrift'`),
  );

/**
 * The rows a detector works with: the open ones, and the recovered ones that
 * still say "this level is the new normal". All other recovered rows are
 * history, and a new deviation opens a new row next to them.
 */
export const isDetectorRow = () => or(isOpenRow(), hasSettledMarker());

/** The rows of {@link isDetectorRow}, by field. */
export interface DetectorRows {
  open: Map<string, AnomalyRow>;
  settled: Map<string, { ids: string[]; metadata: AnomalyMetadata }>;
}

export function groupDetectorRows(rows: readonly AnomalyRow[]): DetectorRows {
  const grouped: DetectorRows = { open: new Map(), settled: new Map() };
  const newestFirst = rows.toSorted(
    (a, b) => (b.recoveredAt?.getTime() ?? 0) - (a.recoveredAt?.getTime() ?? 0),
  );
  for (const row of newestFirst) {
    if (row.state !== "recovered") {
      grouped.open.set(row.fieldPath, row);
      continue;
    }
    const metadata = (row.metadata ?? {}) as AnomalyMetadata;
    if (metadata.settledLevel === undefined && !metadata.settledDrift) continue;
    const known = grouped.settled.get(row.fieldPath);
    if (known) known.ids.push(row.id);
    else grouped.settled.set(row.fieldPath, { ids: [row.id], metadata });
  }
  return grouped;
}

/** The metric is normal for its baseline again (or settled anew): these rows are plain history now. */
export async function forgetSettledLevel({
  db,
  ids,
}: {
  db: SafeDatabase<typeof schema>;
  ids: string[];
}): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(schema.anomalies)
    .set({
      metadata: sql`${schema.anomalies.metadata} - 'settledLevel' - 'settledDrift'`,
    })
    .where(inArray(schema.anomalies.id, ids));
}

async function announceState({
  row,
  newState,
  deps,
}: {
  row: Pick<AnomalyRow, "id" | "systemId">;
  newState: "recovered" | "cleared";
  deps: AnomalyLifecycleDeps;
}): Promise<void> {
  await deps.routerCache?.invalidateAnomalies();
  await deps.signalService?.broadcast({
    signal: ANOMALY_STATE_CHANGED,
    payload: { systemId: row.systemId, anomalyId: row.id, newState },
  });
}

async function removeRow({
  row,
  deps,
}: {
  row: Pick<AnomalyRow, "id">;
  deps: AnomalyLifecycleDeps;
}): Promise<void> {
  await deps.entityWriter.remove({
    id: row.id,
    apply: async ({ tx }) => {
      await tx.delete(schema.anomalies).where(eq(schema.anomalies.id, row.id));
    },
  });
}

/**
 * End an open anomaly of a value nobody watches anymore: no later run will ever
 * say it is normal again. A suspicion goes away, a confirmed anomaly recovers
 * and its problem closes. Returns whether the anomaly is closed: when its
 * problem could not be closed, both stay open and the next run or the hourly
 * analyzer tries again.
 */
export async function closeUnwatchedAnomaly({
  row,
  ...deps
}: AnomalyLifecycleDeps & { row: AnomalyRow }): Promise<boolean> {
  if (row.state === "recovered") return true;
  if (row.state === "suspicious") {
    await removeRow({ row, deps });
    await announceState({ row, newState: "cleared", deps });
    return true;
  }
  // The problem first: nothing looks at a recovered row again.
  const problemClosed = await reportAnomalyProblem({
    edge: "unwatched",
    anomalyKind: row.kind,
    systemId: row.systemId,
    environmentId: row.environmentId,
    configurationId: row.configurationId,
    fieldPath: row.fieldPath,
    observedValue: row.observedValue,
    baselineMean: row.baselineValue ?? 0,
    startedAt: row.startedAt,
    problems: deps.problems,
    catalogClient: deps.catalogClient,
    logger: deps.logger,
  });
  if (!problemClosed) return false;
  await deps.entityWriter.write({
    id: row.id,
    apply: async ({ tx }) => {
      await tx
        .update(schema.anomalies)
        .set({
          state: "recovered",
          recoveredAt: new Date(),
          suppressedAt: null,
          suppressedValue: null,
          suppressedBaseline: null,
        })
        .where(eq(schema.anomalies.id, row.id));
    },
  });
  await announceState({ row, newState: "recovered", deps });
  return true;
}

/** Remove an open anomaly and its problem: the check or check item is gone. */
async function removeUnmeasuredAnomaly({
  row,
  ...deps
}: AnomalyLifecycleDeps & { row: AnomalyRow }): Promise<void> {
  // The problem first: a retry finds the row again as long as this fails.
  await deps.problems.deleteForSubject({
    systemId: row.systemId,
    environmentId: row.environmentId,
    configurationId: row.configurationId,
    fieldPath: row.fieldPath,
    anomalyKind: row.kind,
  });
  await removeRow({ row, deps });
  await announceState({ row, newState: "cleared", deps });
}

/**
 * End every open anomaly that no later run can end: its detection is turned
 * off, or (`isMeasured`) nothing measures the value anymore. Narrow it to one
 * check (and system) after a settings change; the hourly analyzer runs it for
 * all.
 */
export async function settleOpenAnomalies({
  configurationId,
  systemId,
  collectorRegistry,
  loadSettings,
  isMeasured = () => true,
  ...deps
}: AnomalyLifecycleDeps & {
  configurationId?: string;
  systemId?: string;
  collectorRegistry: CollectorRegistry;
  loadSettings: () => Promise<LoadedAnomalySettings>;
  isMeasured?: (row: AnomalyRow) => boolean;
}): Promise<{ closed: number }> {
  const rows = await deps.db
    .select()
    .from(schema.anomalies)
    .where(
      and(
        isOpenRow(),
        configurationId === undefined
          ? undefined
          : eq(schema.anomalies.configurationId, configurationId),
        systemId === undefined ? undefined : eq(schema.anomalies.systemId, systemId),
      ),
    );
  if (rows.length === 0) return { closed: 0 };
  const settings = await loadSettings();
  let closed = 0;
  for (const row of rows) {
    if (!isMeasured(row)) {
      await removeUnmeasuredAnomaly({ row, ...deps });
      closed += 1;
      continue;
    }
    if (settings.unreadable.has(row.configurationId)) continue;
    const watched = isStoredFieldWatched({
      fieldPath: row.fieldPath,
      kind: row.kind,
      collectorRegistry,
      templateConfig: settings.templates.get(row.configurationId),
      assignmentConfig: settings.assignments.get(
        anomalyAssignmentKey(row.systemId, row.configurationId),
      ),
    });
    if (watched) continue;
    if (await closeUnwatchedAnomaly({ row, ...deps })) closed += 1;
  }
  return { closed };
}

/** Where a check runs on a system; `environmentIds: null` = in all of the system's environments. */
export interface CheckAssignment {
  configurationId: string;
  enabled: boolean;
  environmentIds?: string[] | null;
}

/**
 * Follow a changed assignment: anomalies of a check that is not assigned to the
 * system anymore go away with their history, a switched off one keeps its
 * history, and an environment the check left takes its anomalies along. No run
 * would ever clear them.
 */
export async function followAssignmentChange({
  systemId,
  configurationId,
  loadAssignments,
  ...deps
}: AnomalyLifecycleDeps & {
  systemId: string;
  configurationId: string;
  /** Throws when the assignments cannot be read, so the delivery is retried. */
  loadAssignments: () => Promise<readonly CheckAssignment[]>;
}): Promise<void> {
  const assignments = await loadAssignments();
  const assignment = assignments.find((a) => a.configurationId === configurationId);
  if (!assignment) {
    await removeCheckAnomalies({ configurationId, systemId, ...deps });
    return;
  }
  const environmentIds = assignment.enabled ? assignment.environmentIds : [];
  if (!environmentIds) return;
  const open = await deps.db
    .select()
    .from(schema.anomalies)
    .where(
      and(
        isOpenRow(),
        eq(schema.anomalies.configurationId, configurationId),
        eq(schema.anomalies.systemId, systemId),
      ),
    );
  for (const row of open) {
    // A check without a matching environment still runs once without one.
    const runsHere = row.environmentId === null || environmentIds.includes(row.environmentId);
    if (assignment.enabled && runsHere) continue;
    await removeUnmeasuredAnomaly({ row, ...deps });
  }
}

/**
 * Remove every anomaly of a check that is gone (from one system, or
 * altogether), the recovered ones and the problems included.
 */
export async function removeCheckAnomalies({
  configurationId,
  systemId,
  ...deps
}: AnomalyLifecycleDeps & { configurationId: string; systemId?: string }): Promise<void> {
  const rows = await deps.db
    .select({
      id: schema.anomalies.id,
      systemId: schema.anomalies.systemId,
      state: schema.anomalies.state,
    })
    .from(schema.anomalies)
    .where(
      and(
        eq(schema.anomalies.configurationId, configurationId),
        systemId === undefined ? undefined : eq(schema.anomalies.systemId, systemId),
      ),
    );
  // The problems first: a retry finds the rows again as long as this fails.
  await deps.problems.deleteForSubject({
    configurationId,
    ...(systemId === undefined ? {} : { systemId }),
  });
  for (const row of rows) {
    await removeRow({ row, deps });
    if (row.state !== "recovered") await announceState({ row, newState: "cleared", deps });
  }
  if (rows.length > 0) await deps.routerCache?.invalidateAnomalies();
}

/** How long a recovered anomaly stays in the history. */
export const RECOVERED_RETENTION_DAYS = 30;
/** Rows removed per run, so the first run after an upgrade stays short. */
const RETENTION_BATCH = 1000;

/** Delete recovered anomalies that are older than the retention. */
export async function removeExpiredAnomalies({
  now = new Date(),
  ...deps
}: Pick<AnomalyLifecycleDeps, "db" | "routerCache"> & { now?: Date }): Promise<{
  removed: number;
}> {
  const cutoff = new Date(now.getTime() - RECOVERED_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const expired = await deps.db
    .select({ id: schema.anomalies.id })
    .from(schema.anomalies)
    .where(
      and(
        eq(schema.anomalies.state, "recovered"),
        lt(schema.anomalies.recoveredAt, cutoff),
        sql`not (${hasSettledMarker()})`,
      ),
    )
    .limit(RETENTION_BATCH);
  if (expired.length === 0) return { removed: 0 };
  // Plain history: nothing reacts to a recovered row going away.
  await deps.db.delete(schema.anomalies).where(
    inArray(
      schema.anomalies.id,
      expired.map(({ id }) => id),
    ),
  );
  await deps.routerCache?.invalidateAnomalies();
  return { removed: expired.length };
}
