import { countLabel } from "@checkstack/common";
import type {
  AnomalyCounts,
  AnomalyRule,
  AnomalySettings,
  PartialAnomalySettings,
} from "@checkstack/anomaly-common";

/**
 * Pure helpers behind the Anomalies page reads (`listAnomalyRules`,
 * `getAnomalyCounts`, `listAnomaliesPage`). No database access, so the
 * aggregation and cursor rules are unit-tested without Postgres.
 */

/** A short, readable summary of a check's anomaly settings. */
export function summarizeAnomalySettings({
  settings,
}: {
  settings: AnomalySettings;
}): string {
  if (!settings.enabled) return "Disabled";
  const parts = [
    "Enabled",
    `learns from ${describeLearningPeriod(settings.baselineWindow)}`,
    settings.notify ? "notifications on" : "notifications off",
  ];
  const fieldCount = Object.keys(settings.fieldOverrides ?? {}).length;
  if (fieldCount > 0) {
    parts.push(countLabel({ count: fieldCount, singular: "own value setting" }));
  }
  return parts.join(", ");
}

/** "7d" as people say it: "7 days". A form other than days stays as it is. */
function describeLearningPeriod(period: string): string {
  const days = /^(\d+)d$/.exec(period)?.[1];
  return days ? countLabel({ count: Number(days), singular: "day" }) : period;
}

/**
 * How many settings a per-system override changes: every defined top-level
 * key counts once, except `fieldOverrides`, which counts once per field.
 */
export function countOverriddenSettings({
  override,
}: {
  override: PartialAnomalySettings;
}): number {
  let count = 0;
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    if (key === "fieldOverrides") {
      count += Object.keys(value as Record<string, unknown>).length;
      continue;
    }
    count += 1;
  }
  return count;
}

/** The settings a check uses when it has no stored settings. */
export const DEFAULT_ANOMALY_SETTINGS: AnomalySettings = {
  enabled: true,
  baselineWindow: "7d",
  notify: true,
};

/**
 * One rule per health check that has stored settings, a per-system
 * exception, or an open anomaly. Checks with none of these run on the
 * defaults and have nothing to show, so they are left out. Keyed by
 * configuration id (the parent-scope post-filter strips the ones the caller
 * cannot read).
 */
/**
 * Narrow the system-attached inputs of {@link buildAnomalyRules} to the
 * systems the caller can read (`readable`; `undefined` = no restriction):
 * per-system exceptions of unreadable systems are dropped and open anomaly
 * counts are summed over readable systems only.
 */
export function scopeAnomalyRuleSystemParts<
  A extends { systemId: string },
>({
  assignments,
  activeRows,
  readable,
}: {
  assignments: ReadonlyArray<A>;
  activeRows: ReadonlyArray<{
    configurationId: string;
    systemId: string;
    count: number;
  }>;
  readable: ReadonlySet<string> | undefined;
}): { assignments: A[]; activeCounts: Map<string, number> } {
  const visible = (systemId: string) => !readable || readable.has(systemId);
  const activeCounts = new Map<string, number>();
  for (const row of activeRows) {
    if (!visible(row.systemId)) continue;
    activeCounts.set(
      row.configurationId,
      (activeCounts.get(row.configurationId) ?? 0) + row.count,
    );
  }
  return {
    assignments: assignments.filter((row) => visible(row.systemId)),
    activeCounts,
  };
}

export function buildAnomalyRules({
  templates,
  assignments,
  activeCounts,
}: {
  templates: ReadonlyArray<{ configurationId: string; settings: AnomalySettings }>;
  assignments: ReadonlyArray<{
    systemId: string;
    configurationId: string;
    override: PartialAnomalySettings;
  }>;
  activeCounts: ReadonlyMap<string, number>;
}): Record<string, AnomalyRule> {
  const templateById = new Map(
    templates.map((template) => [template.configurationId, template.settings]),
  );
  const exceptionsById = new Map<string, AnomalyRule["exceptions"]>();
  for (const assignment of assignments) {
    const list = exceptionsById.get(assignment.configurationId) ?? [];
    list.push({
      systemId: assignment.systemId,
      overriddenSettings: countOverriddenSettings({
        override: assignment.override,
      }),
    });
    exceptionsById.set(assignment.configurationId, list);
  }

  const ids = new Set<string>([
    ...templateById.keys(),
    ...exceptionsById.keys(),
    ...activeCounts.keys(),
  ]);
  const rules: Record<string, AnomalyRule> = {};
  for (const configurationId of [...ids].toSorted()) {
    const template = templateById.get(configurationId);
    const settings = template ?? DEFAULT_ANOMALY_SETTINGS;
    rules[configurationId] = {
      configurationId,
      hasTemplate: template !== undefined,
      enabled: settings.enabled,
      settingsSummary: summarizeAnomalySettings({ settings }),
      exceptions: (exceptionsById.get(configurationId) ?? []).toSorted((a, b) =>
        a.systemId.localeCompare(b.systemId),
      ),
      activeAnomalyCount: activeCounts.get(configurationId) ?? 0,
    };
  }
  return rules;
}

/**
 * Fold grouped count rows (state x suppressed) into the tab counts. Recovered
 * rows are never counted: they are history, not open work.
 */
export function foldAnomalyCounts({
  rows,
}: {
  rows: ReadonlyArray<{
    state: "suspicious" | "anomaly" | "recovered";
    suppressed: boolean;
    count: number;
  }>;
}): AnomalyCounts {
  const counts: AnomalyCounts = { active: 0, suspicious: 0, suppressed: 0 };
  for (const row of rows) {
    if (row.state === "recovered") continue;
    if (row.suppressed) {
      counts.suppressed += row.count;
    } else if (row.state === "anomaly") {
      counts.active += row.count;
    } else {
      counts.suspicious += row.count;
    }
  }
  return counts;
}

/**
 * Keyset cursor of the anomaly page: the last row's `started_at` exactly as
 * Postgres prints it (full microsecond precision, so no row is skipped or
 * repeated at a page boundary) and its id.
 */
export interface AnomalyPageCursor {
  startedAt: string;
  id: string;
}

const CURSOR_SEPARATOR = "|";

/** Encode a cursor as an opaque URL-safe token. */
export function encodeAnomalyCursor(cursor: AnomalyPageCursor): string {
  return Buffer.from(
    `${cursor.startedAt}${CURSOR_SEPARATOR}${cursor.id}`,
    "utf8",
  ).toString("base64url");
}

const PG_TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?$/;
const UUID =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

/**
 * Decode a cursor token. Returns undefined for anything malformed, so a
 * tampered token starts from the first page instead of reaching SQL.
 */
export function decodeAnomalyCursor(
  token: string,
): AnomalyPageCursor | undefined {
  let decoded: string;
  try {
    decoded = Buffer.from(token, "base64url").toString("utf8");
  } catch {
    return undefined;
  }
  const index = decoded.lastIndexOf(CURSOR_SEPARATOR);
  if (index <= 0) return undefined;
  const startedAt = decoded.slice(0, index);
  const id = decoded.slice(index + 1);
  if (!PG_TIMESTAMP.test(startedAt) || !UUID.test(id)) return undefined;
  return { startedAt, id };
}
