import { unknownName } from "@checkstack/common";
import { and, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import type { AuthUser, SafeDatabase } from "@checkstack/backend-api";
import type { HealthCheckConfiguration } from "@checkstack/healthcheck-common";
import * as schema from "./schema";
import type {
  ConfigChangeAction,
  ConfigChangeEntry,
  ConfigChangeSource,
} from "./schema";

/**
 * Health-check configuration change log (system hub "recent changes").
 *
 * Every write to a configuration or a system assignment appends one row to
 * `health_check_config_changes` (shared Postgres, so the log reads the same on
 * every pod). Rows outlive the configuration (no FK) so a deletion stays in the
 * history; retention prunes them (see retention-job.ts).
 *
 * Secrets never enter the log: diffs are built from REDACTED configurations
 * (x-secret fields blanked by the strategy/collector schema) and, as defense in
 * depth, any path whose key looks secret is masked by {@link buildConfigDiff}.
 */

export const MAX_CHANGE_ENTRIES = 50;
const MAX_VALUE_LENGTH = 200;
const SECRET_KEY_PATTERN =
  /pass(word)?|secret|token|api[-_]?key|credential|private|auth/i;
export const REDACTED_VALUE = "[redacted]";

/** Days a change-log row is kept. */
export const CONFIG_CHANGE_RETENTION_DAYS = 90;

function renderValue(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > MAX_VALUE_LENGTH
    ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…`
    : text;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function diffValues({
  path,
  before,
  after,
  out,
}: {
  path: string;
  before: unknown;
  after: unknown;
  out: ConfigChangeEntry[];
}): void {
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = [
      ...new Set([...Object.keys(before), ...Object.keys(after)]),
    ].toSorted();
    for (const key of keys) {
      diffValues({
        path: path ? `${path}.${key}` : key,
        before: before[key],
        after: after[key],
        out,
      });
    }
    return;
  }
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  const lastKey = path.split(".").at(-1) ?? path;
  const secret = SECRET_KEY_PATTERN.test(lastKey);
  out.push({
    path,
    before: secret ? REDACTED_VALUE : renderValue(before),
    after: secret ? REDACTED_VALUE : renderValue(after),
  });
}

type DiffableConfiguration = Pick<
  HealthCheckConfiguration,
  "name" | "strategyId" | "intervalSeconds" | "config" | "collectors" | "assignmentDefaults"
>;

/**
 * Pure: the field-level difference between two REDACTED configurations.
 * Collectors are compared by entry id (`collectors.<id>.config.<field>`), so
 * reordering is not a change. Capped at {@link MAX_CHANGE_ENTRIES}.
 */
export function buildConfigDiff({
  before,
  after,
}: {
  before: DiffableConfiguration;
  after: DiffableConfiguration;
}): ConfigChangeEntry[] {
  const out: ConfigChangeEntry[] = [];
  const collectorsById = (config: DiffableConfiguration) =>
    Object.fromEntries(
      (config.collectors ?? []).map((entry) => [
        entry.id,
        { collectorId: entry.collectorId, config: entry.config },
      ]),
    );
  diffValues({
    path: "",
    before: {
      name: before.name,
      strategyId: before.strategyId,
      intervalSeconds: before.intervalSeconds,
      config: before.config,
      collectors: collectorsById(before),
      assignmentDefaults: before.assignmentDefaults ?? {},
    },
    after: {
      name: after.name,
      strategyId: after.strategyId,
      intervalSeconds: after.intervalSeconds,
      config: after.config,
      collectors: collectorsById(after),
      assignmentDefaults: after.assignmentDefaults ?? {},
    },
    out,
  });
  return out.slice(0, MAX_CHANGE_ENTRIES);
}

/** Pure: the display name of whoever made a change. */
export function describeActor({
  user,
  source,
}: {
  user: AuthUser | undefined;
  source: ConfigChangeSource;
}): string | null {
  if (source === "gitops") return "GitOps";
  if (!user) return null;
  if (user.type === "service") return `${user.pluginId} (service)`;
  if (user.type === "application") return user.name;
  return user.name ?? user.email ?? unknownName({ thing: "user" });
}

/** Pure: a one-line summary of a change for the activity feed. */
export function describeConfigChange({
  action,
  configurationName,
  changes,
}: {
  action: ConfigChangeAction;
  configurationName: string;
  changes: ConfigChangeEntry[];
}): string {
  switch (action) {
    case "created": {
      return `Health check created: ${configurationName}`;
    }
    case "deleted": {
      return `Health check deleted: ${configurationName}`;
    }
    case "paused": {
      return `Health check paused: ${configurationName}`;
    }
    case "resumed": {
      return `Health check resumed: ${configurationName}`;
    }
    case "assigned": {
      return `Health check assigned: ${configurationName}`;
    }
    case "unassigned": {
      return `Health check unassigned: ${configurationName}`;
    }
    case "updated": {
      const fields = changes.map((change) => change.path);
      if (fields.length === 0) {
        return `Health check updated: ${configurationName}`;
      }
      const shown = fields.slice(0, 3).join(", ");
      const more = fields.length > 3 ? ` and ${fields.length - 3} more` : "";
      return `Health check updated: ${configurationName} (${shown}${more})`;
    }
  }
}

export interface ConfigChangeRecord {
  configurationId: string;
  configurationName: string;
  systemId?: string | null;
  action: ConfigChangeAction;
  source: ConfigChangeSource;
  actor: string | null;
  changes?: ConfigChangeEntry[];
}

/**
 * Append a change-log row. Best-effort by design: the log is an audit aid for
 * the hub, so a failure is reported to `onError` and never fails the write it
 * describes.
 */
export async function recordConfigChange({
  db,
  record,
  onError,
}: {
  db: SafeDatabase<typeof schema>;
  record: ConfigChangeRecord;
  onError?: (error: unknown) => void;
}): Promise<void> {
  try {
    await db.insert(schema.healthCheckConfigChanges).values({
      configurationId: record.configurationId,
      configurationName: record.configurationName,
      systemId: record.systemId ?? null,
      action: record.action,
      source: record.source,
      actor: record.actor,
      changes: record.changes ?? [],
    });
  } catch (error) {
    onError?.(error);
  }
}

export type ConfigChangeRow = typeof schema.healthCheckConfigChanges.$inferSelect;

/**
 * Changes relevant to one system, newest first: configuration-level changes of
 * the checks CURRENTLY assigned to it, plus its own assign/unassign rows. Only
 * rows of `visibleIds`, the checks the caller may see.
 * Indexed by (configuration_id, created_at) and (system_id, created_at).
 */
export async function listConfigChangesForSystem({
  db,
  systemId,
  assignedIds,
  visibleIds,
  before,
  limit,
}: {
  db: SafeDatabase<typeof schema>;
  systemId: string;
  assignedIds: string[];
  visibleIds: string[];
  before: Date;
  limit: number;
}): Promise<ConfigChangeRow[]> {
  const table = schema.healthCheckConfigChanges;
  const systemRows = and(
    eq(table.systemId, systemId),
    inArray(table.configurationId, visibleIds),
  );
  const scope =
    assignedIds.length === 0
      ? systemRows
      : or(
          systemRows,
          and(
            inArray(table.configurationId, assignedIds),
            // Configuration-level rows only: another system's assignment rows
            // are not this system's history.
            isNull(table.systemId),
          ),
        );
  return db
    .select()
    .from(table)
    .where(and(scope, lt(table.createdAt, before)))
    .orderBy(desc(table.createdAt), desc(table.id))
    .limit(limit);
}

/** Retention: delete rows older than the cutoff. Returns nothing. */
export async function pruneConfigChanges({
  db,
  olderThan,
}: {
  db: SafeDatabase<typeof schema>;
  olderThan: Date;
}): Promise<void> {
  await db
    .delete(schema.healthCheckConfigChanges)
    .where(lt(schema.healthCheckConfigChanges.createdAt, olderThan));
}
