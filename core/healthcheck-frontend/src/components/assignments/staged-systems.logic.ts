/**
 * "Where it runs": the assigned systems as the editor stages them (pure).
 *
 * The server rows (`getConfigurationAssignments`) are the baseline. The page
 * stages additions, removals and per-system edits; nothing is written until
 * the page's ONE Save. A per-system setting either follows the check's
 * defaults ("Use check default": the field is in `inherited`) or is an
 * override with the row's own value. The effective value of an inherited
 * setting always comes from the CURRENT draft defaults, so editing "For all
 * systems" updates every following row live. See `staged-systems.logic.test.ts`.
 */
import {
  DEFAULT_NOTIFICATION_POLICY,
  DEFAULT_RETENTION_CONFIG,
  DEFAULT_STATE_THRESHOLDS,
  INHERITABLE_ASSIGNMENT_FIELDS,
  applyInheritedValues,
  describeThresholds,
  type AssignmentDefaults,
  type AssociateHealthCheck,
  type InheritableAssignmentField,
  type NotificationPolicy,
  type RetentionConfig,
  type StateThresholds,
} from "@checkstack/healthcheck-common";
import { isDeepEqual } from "@checkstack/ui";

/** One system's assignment as the editor holds it. */
export interface AssignmentRow {
  systemId: string;
  systemName: string;
  enabled: boolean;
  stateThresholds: StateThresholds | null;
  recoverySeconds: number | null;
  includeLocal: boolean;
  satelliteIds: string[];
  /** Per-satellite environment scoping (not a check default). */
  satelliteEnvironmentIds: Record<string, string[] | null>;
  environmentIds: string[] | null;
  notificationPolicy: NotificationPolicy | null;
  retentionConfig: RetentionConfig | null;
  /** The settings that follow the check's defaults. */
  inherited: InheritableAssignmentField[];
}

/** A `getConfigurationAssignments` row. */
export interface ServerAssignmentRow {
  systemId: string;
  systemName: string;
  enabled: boolean;
  stateThresholds?: StateThresholds;
  recoverySeconds: number | null;
  satelliteIds?: string[];
  satelliteEnvironmentIds?: Record<string, string[] | null>;
  environmentIds?: string[] | null;
  includeLocal: boolean;
  notificationPolicy?: NotificationPolicy;
  retentionConfig: RetentionConfig | null;
  inheritedFields: InheritableAssignmentField[];
}

export function rowFromServer(row: ServerAssignmentRow): AssignmentRow {
  return {
    systemId: row.systemId,
    systemName: row.systemName,
    enabled: row.enabled,
    stateThresholds: row.stateThresholds ?? null,
    recoverySeconds: row.recoverySeconds ?? null,
    includeLocal: row.includeLocal,
    satelliteIds: row.satelliteIds ?? [],
    satelliteEnvironmentIds: row.satelliteEnvironmentIds ?? {},
    environmentIds: row.environmentIds ?? null,
    notificationPolicy: row.notificationPolicy ?? null,
    retentionConfig: row.retentionConfig,
    inherited: [...row.inheritedFields],
  };
}

/** A newly added system: enabled, following every check default. */
export function newRow({ systemId, systemName }: { systemId: string; systemName: string }): AssignmentRow {
  return {
    systemId,
    systemName,
    enabled: true,
    stateThresholds: null,
    recoverySeconds: null,
    includeLocal: true,
    satelliteIds: [],
    satelliteEnvironmentIds: {},
    environmentIds: null,
    notificationPolicy: null,
    retentionConfig: null,
    inherited: [...INHERITABLE_ASSIGNMENT_FIELDS],
  };
}

/** The staged changes, keyed by system id. */
export interface StagedSystems {
  /** New or edited rows (an added system has no server row). */
  rows: Record<string, AssignmentRow>;
  /** Server rows staged for removal. */
  removed: string[];
}

export const NO_STAGED_SYSTEMS: StagedSystems = { rows: {}, removed: [] };

/** The row with inherited settings resolved against the current defaults. */
export function effectiveRow({
  row,
  defaults,
}: {
  row: AssignmentRow;
  defaults: AssignmentDefaults;
}): AssignmentRow {
  const values = applyInheritedValues({
    current: {
      stateThresholds: row.stateThresholds,
      recoverySeconds: row.recoverySeconds,
      includeLocal: row.includeLocal,
      satelliteIds: row.satelliteIds,
      environmentIds: row.environmentIds,
      notificationPolicy: row.notificationPolicy,
      retentionConfig: row.retentionConfig,
    },
    defaults,
    inherited: row.inherited,
  });
  return { ...row, ...values, satelliteIds: values.satelliteIds ?? [] };
}

/** What the systems table shows for one system. */
export interface SystemRowView {
  /** The row as it RUNS: inherited settings resolved against the defaults (display only). */
  row: AssignmentRow;
  /**
   * The row as staged, with the system's OWN values. Edits start from this,
   * never from `row`: an inherited setting must keep its own (unused) value,
   * or a no-op edit would look like a change.
   */
  raw: AssignmentRow;
  /** Not on the server yet. */
  isNew: boolean;
  /** Differs from the server (or new). */
  unsaved: boolean;
  /** Settings this system overrides. */
  overrides: InheritableAssignmentField[];
}

/** The assigned systems after staging, sorted by name. */
export function stagedSystemRows({
  server,
  staged,
  defaults,
  dirtySystemIds,
}: {
  server: ReadonlyArray<AssignmentRow>;
  staged: StagedSystems;
  defaults: AssignmentDefaults;
  /** Systems whose sheet holds unsaved plugin sections (e.g. anomaly exceptions). */
  dirtySystemIds?: ReadonlySet<string>;
}): SystemRowView[] {
  const removed = new Set(staged.removed);
  const serverIds = new Set(server.map((row) => row.systemId));
  const views: SystemRowView[] = [];
  for (const base of server) {
    if (removed.has(base.systemId)) continue;
    const row = staged.rows[base.systemId] ?? base;
    views.push({
      row: effectiveRow({ row, defaults }),
      raw: row,
      isNew: false,
      unsaved: !isDeepEqual(row, base) || (dirtySystemIds?.has(base.systemId) ?? false),
      overrides: overridesOf(row),
    });
  }
  for (const row of Object.values(staged.rows)) {
    if (serverIds.has(row.systemId)) continue;
    views.push({ row: effectiveRow({ row, defaults }), raw: row, isNew: true, unsaved: true, overrides: overridesOf(row) });
  }
  return views.toSorted((a, b) =>
    a.row.systemName.localeCompare(b.row.systemName, undefined, { sensitivity: "base" }),
  );
}

export function overridesOf(row: AssignmentRow): InheritableAssignmentField[] {
  return INHERITABLE_ASSIGNMENT_FIELDS.filter((field) => !row.inherited.includes(field));
}

/** "Same as check" or "2 overrides". */
export function overrideLabel(overrides: ReadonlyArray<InheritableAssignmentField>): string {
  if (overrides.length === 0) return "Same as check";
  return `${overrides.length} override${overrides.length === 1 ? "" : "s"}`;
}

// --- Staging operations -------------------------------------------------------

export function stageAdd({
  staged,
  server,
  systemId,
  systemName,
}: {
  staged: StagedSystems;
  server: ReadonlyArray<AssignmentRow>;
  systemId: string;
  systemName: string;
}): StagedSystems {
  if (staged.removed.includes(systemId)) {
    return { ...staged, removed: staged.removed.filter((id) => id !== systemId) };
  }
  if (staged.rows[systemId] || server.some((row) => row.systemId === systemId)) return staged;
  return { ...staged, rows: { ...staged.rows, [systemId]: newRow({ systemId, systemName }) } };
}

export function stageRemove({
  staged,
  server,
  systemId,
}: {
  staged: StagedSystems;
  server: ReadonlyArray<AssignmentRow>;
  systemId: string;
}): StagedSystems {
  const rows = { ...staged.rows };
  delete rows[systemId];
  const onServer = server.some((row) => row.systemId === systemId);
  return {
    rows,
    removed: onServer && !staged.removed.includes(systemId) ? [...staged.removed, systemId] : staged.removed,
  };
}

/** Replace one system's staged row (a sheet edit); a row equal to the server is unstaged. */
export function stageRow({
  staged,
  server,
  row,
}: {
  staged: StagedSystems;
  server: ReadonlyArray<AssignmentRow>;
  row: AssignmentRow;
}): StagedSystems {
  const base = server.find((candidate) => candidate.systemId === row.systemId);
  const rows = { ...staged.rows };
  if (base && isDeepEqual(base, row)) delete rows[row.systemId];
  else rows[row.systemId] = row;
  return { ...staged, rows };
}

/** Follow the check default for a setting again, or start overriding it with the current effective value. */
export function setInherited({
  row,
  field,
  inherit,
  defaults,
  strategyThresholds,
  platformNotificationPolicy = DEFAULT_NOTIFICATION_POLICY,
}: {
  row: AssignmentRow;
  field: InheritableAssignmentField;
  inherit: boolean;
  defaults: AssignmentDefaults;
  /** The thresholds of the check type while none are set; omitted, the platform's. */
  strategyThresholds?: StateThresholds | undefined;
  /** The platform notification defaults (seed of a notifications override). */
  platformNotificationPolicy?: NotificationPolicy;
}): AssignmentRow {
  if (inherit) {
    return row.inherited.includes(field)
      ? row
      : { ...row, inherited: INHERITABLE_ASSIGNMENT_FIELDS.filter((f) => f === field || row.inherited.includes(f)) };
  }
  // Seed ONLY the overridden setting with what the system runs with today (a
  // platform default reads as the concrete default value, so the override is
  // explicit); the other settings keep the row's own values.
  const effective = effectiveRow({ row, defaults });
  const inherited = row.inherited.filter((f) => f !== field);
  switch (field) {
    case "thresholds": {
      return { ...row, inherited, stateThresholds: effective.stateThresholds ?? strategyThresholds ?? DEFAULT_STATE_THRESHOLDS };
    }
    case "recovery": {
      return { ...row, inherited, recoverySeconds: effective.recoverySeconds };
    }
    case "locations": {
      return { ...row, inherited, includeLocal: effective.includeLocal, satelliteIds: effective.satelliteIds };
    }
    case "environments": {
      return { ...row, inherited, environmentIds: effective.environmentIds };
    }
    case "notifications": {
      return { ...row, inherited, notificationPolicy: effective.notificationPolicy ?? platformNotificationPolicy };
    }
    case "retention": {
      return { ...row, inherited, retentionConfig: effective.retentionConfig ?? DEFAULT_RETENTION_CONFIG };
    }
  }
}

/**
 * The staged changes after a save: what was written is gone from the list, and
 * what the person changed while it ran stays staged. `server` is the baseline
 * the save started from.
 */
export function unstageSaved({
  current,
  sent,
  server,
  savedSystemIds,
}: {
  current: StagedSystems;
  sent: StagedSystems;
  server: ReadonlyArray<AssignmentRow>;
  savedSystemIds: ReadonlySet<string>;
}): StagedSystems {
  /** What a set of staged changes makes of one system; `undefined` = not assigned. */
  const wanted = (staged: StagedSystems, id: string): AssignmentRow | undefined =>
    staged.removed.includes(id)
      ? undefined
      : (staged.rows[id] ?? server.find((row) => row.systemId === id));
  const rows = Object.fromEntries(
    Object.entries(current.rows).filter(([id]) => !savedSystemIds.has(id)),
  );
  const removed = current.removed.filter((id) => !savedSystemIds.has(id));
  for (const id of savedSystemIds) {
    const now = wanted(current, id);
    if (isDeepEqual(now, wanted(sent, id))) continue;
    if (now) rows[id] = now;
    else removed.push(id);
  }
  return { rows, removed };
}

// --- Writes -----------------------------------------------------------------------

/** One system write of the Save, in order. */
export type SystemWrite =
  | { kind: "associate"; systemId: string; systemName: string; body: AssociateHealthCheck; retention?: RetentionConfig | null }
  | { kind: "retention"; systemId: string; systemName: string; retention: RetentionConfig | null }
  | { kind: "disassociate"; systemId: string; systemName: string };

/**
 * The `associateSystem` body of a row: overrides as values, the rest by
 * `inherit`. An unchanged satellite scope is left out, so the stored one stays.
 */
export function associateBody({
  row,
  base,
  configurationId,
}: {
  row: AssignmentRow;
  /** The row as stored; omitted for a new assignment. */
  base?: AssignmentRow;
  configurationId: string;
}): AssociateHealthCheck {
  const inherited = new Set(row.inherited);
  const body: AssociateHealthCheck = {
    configurationId,
    enabled: row.enabled,
    includeLocal: row.includeLocal,
    ...(base && isDeepEqual(base.satelliteEnvironmentIds, row.satelliteEnvironmentIds)
      ? {}
      : { satelliteEnvironmentIds: row.satelliteEnvironmentIds }),
    inherit: [...row.inherited],
  };
  if (!inherited.has("thresholds") && row.stateThresholds) body.stateThresholds = row.stateThresholds;
  if (!inherited.has("recovery")) body.recoverySeconds = row.recoverySeconds;
  if (!inherited.has("locations")) body.satelliteIds = row.satelliteIds;
  if (!inherited.has("environments")) body.environmentIds = row.environmentIds;
  if (!inherited.has("notifications") && row.notificationPolicy) body.notificationPolicy = row.notificationPolicy;
  return body;
}

/**
 * The writes that bring the server to the staged state: removals, then each
 * new or changed system as a full `associateSystem` upsert (with `inherit`),
 * followed by its retention override when that changed (retention has its own
 * procedure). Unchanged systems write nothing.
 */
export function systemWrites({
  server,
  staged,
  configurationId,
}: {
  server: ReadonlyArray<AssignmentRow>;
  staged: StagedSystems;
  configurationId: string;
}): SystemWrite[] {
  const writes: SystemWrite[] = [];
  for (const systemId of staged.removed) {
    const base = server.find((row) => row.systemId === systemId);
    if (!base) continue;
    writes.push({ kind: "disassociate", systemId, systemName: base.systemName });
  }
  const rows = Object.values(staged.rows).toSorted((a, b) =>
    a.systemName.localeCompare(b.systemName, undefined, { sensitivity: "base" }),
  );
  for (const row of rows) {
    const base = server.find((candidate) => candidate.systemId === row.systemId);
    if (base && isDeepEqual(base, row)) continue;
    const retentionOverridden = !row.inherited.includes("retention");
    const retentionChanged =
      retentionOverridden &&
      row.retentionConfig !== null &&
      (!base || !isDeepEqual(base.retentionConfig, row.retentionConfig) || base.inherited.includes("retention"));
    writes.push({
      kind: "associate",
      systemId: row.systemId,
      systemName: row.systemName,
      body: associateBody({ row, base, configurationId }),
      ...(retentionChanged ? { retention: row.retentionConfig } : {}),
    });
  }
  return writes;
}

/**
 * What a system sets for itself instead of the check's defaults, in plain
 * words ("own alerting (Degraded after 3 failed runs in a row ...)"), in
 * field order. Empty when it follows every default.
 */
export function describeOverrides({
  row,
  intervalSeconds,
  strategyThresholds,
  satelliteName,
}: {
  row: AssignmentRow;
  intervalSeconds: number;
  /** The thresholds of the check type while none are set; omitted, the platform's. */
  strategyThresholds?: StateThresholds | undefined;
  satelliteName?: (id: string) => string | undefined;
}): string[] {
  const out: string[] = [];
  for (const field of INHERITABLE_ASSIGNMENT_FIELDS) {
    if (row.inherited.includes(field)) continue;
    switch (field) {
      case "thresholds": {
        out.push(`own alerting (${describeThresholds({ thresholds: row.stateThresholds ?? strategyThresholds, intervalSeconds })})`);
        break;
      }
      case "recovery": {
        out.push("own recovery time");
        break;
      }
      case "locations": {
        const names = [
          ...(row.includeLocal ? ["the Checkstack server"] : []),
          ...row.satelliteIds.map((id) => satelliteName?.(id) ?? "a satellite"),
        ];
        out.push(names.length > 0 ? `runs from ${names.join(", ")}` : "runs from no location");
        break;
      }
      case "environments": {
        out.push(
          row.environmentIds === null
            ? "every environment"
            : row.environmentIds.length === 0
              ? "no environment"
              : `${row.environmentIds.length} chosen environment${row.environmentIds.length === 1 ? "" : "s"}`,
        );
        break;
      }
      case "notifications": {
        out.push("own notifications");
        break;
      }
      case "retention": {
        out.push("own data retention");
        break;
      }
    }
  }
  return out;
}

/**
 * Plain-language lines of the staged system changes, by name (review
 * summary), with what each added or changed system sets for itself.
 */
export function describeStagedSystems({
  server,
  staged,
  intervalSeconds = 0,
  strategyThresholds,
  satelliteName,
}: {
  server: ReadonlyArray<AssignmentRow>;
  staged: StagedSystems;
  intervalSeconds?: number;
  /** The thresholds of the check type while none are set; omitted, the platform's. */
  strategyThresholds?: StateThresholds | undefined;
  satelliteName?: (id: string) => string | undefined;
}): string[] {
  const lines: string[] = [];
  for (const write of systemWrites({ server, staged, configurationId: "" })) {
    if (write.kind === "disassociate") {
      lines.push(`Remove ${write.systemName}.`);
      continue;
    }
    if (write.kind !== "associate") continue;
    const isNew = !server.some((row) => row.systemId === write.systemId);
    const row = staged.rows[write.systemId];
    const details = row
      ? [
          ...(row.enabled ? [] : ["paused"]),
          ...describeOverrides({ row, intervalSeconds, strategyThresholds, ...(satelliteName ? { satelliteName } : {}) }),
        ]
      : [];
    const head = isNew ? `Add ${write.systemName}` : `Change the settings of ${write.systemName}`;
    lines.push(details.length > 0 ? `${head}: ${details.join("; ")}.` : `${head}.`);
  }
  return lines;
}

// --- Cost inputs --------------------------------------------------------------

/** Environment slices one system runs: its own environments, filtered by the selector (min 1). */
export function environmentSlices({
  environmentIds,
  systemEnvironmentIds,
}: {
  environmentIds: string[] | null;
  systemEnvironmentIds: ReadonlyArray<string>;
}): number {
  if (environmentIds === null) return Math.max(1, systemEnvironmentIds.length);
  if (environmentIds.length === 0) return 1;
  return Math.max(1, environmentIds.filter((id) => systemEnvironmentIds.includes(id)).length);
}

/** Locations one row runs from. */
export function locationCount(row: Pick<AssignmentRow, "includeLocal" | "satelliteIds">): number {
  return (row.includeLocal ? 1 : 0) + row.satelliteIds.length;
}

/**
 * The cost inputs of the systems a check runs on (enabled rows only): each
 * system's environment slices and locations, for `runCost`.
 */
export function costSystems({
  rows,
  systemEnvironmentIds,
}: {
  rows: ReadonlyArray<Pick<AssignmentRow, "systemId" | "enabled" | "environmentIds" | "includeLocal" | "satelliteIds">>;
  systemEnvironmentIds: (systemId: string) => ReadonlyArray<string>;
}): Array<{ environmentSlices: number; locations: number }> {
  return rows
    .filter((row) => row.enabled)
    .map((row) => ({
      environmentSlices: environmentSlices({
        environmentIds: row.environmentIds,
        systemEnvironmentIds: systemEnvironmentIds(row.systemId),
      }),
      locations: locationCount(row),
    }));
}
