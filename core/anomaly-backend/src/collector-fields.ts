import type { z } from "zod";
import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import { getHealthResultMeta } from "@checkstack/healthcheck-common";
import {
  resolveEffectiveConfig,
  sharedFieldPath,
  type AnomalyDirection,
  type AnomalyKind,
  type AnomalySettings,
  type EffectiveConfig,
  type PartialAnomalySettings,
  type SchemaDefaults,
} from "@checkstack/anomaly-common";

/** A result value the anomaly engine can learn. */
export type FieldValue = number | string | boolean;

/** The learnable values one check item reported in one run. */
export interface CollectorFields {
  /** Id of the item in its check. */
  instanceId: string;
  /** Type of the item, e.g. `healthcheck-http.request`. */
  collectorId: string;
  values: { fieldName: string; value: FieldValue }[];
}

/**
 * Read the `collectors` part of a run result: `{ [item id]: { _collectorId,
 * ...fields } }`. Lenient, because stored results span every past version: an
 * entry of another shape is left out.
 */
export function readCollectorFields(collectors: Record<string, unknown>): CollectorFields[] {
  const items: CollectorFields[] = [];
  for (const [instanceId, data] of Object.entries(collectors)) {
    if (typeof data !== "object" || data === null) continue;
    const fields = new Map(Object.entries(data));
    const collectorId: unknown = fields.get("_collectorId");
    if (typeof collectorId !== "string") continue;
    const values: CollectorFields["values"] = [];
    for (const [fieldName, value] of fields) {
      if (fieldName.startsWith("_")) continue;
      if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") {
        values.push({ fieldName, value });
      }
    }
    items.push({ instanceId, collectorId, values });
  }
  return items;
}

/** The item ids of each type in one run. */
export function instancesByType(items: readonly CollectorFields[]): Map<string, Set<string>> {
  const byType = new Map<string, Set<string>>();
  for (const { collectorId, instanceId } of items) {
    const instances = byType.get(collectorId) ?? new Set<string>();
    instances.add(instanceId);
    byType.set(collectorId, instances);
  }
  return byType;
}

/** What the collector's result schema says about one field. */
export type SchemaInfo = SchemaDefaults & { direction?: AnomalyDirection };

export function lookupSchemaInfo({
  collectorRegistry,
  collectorId,
  fieldName,
}: {
  collectorRegistry: CollectorRegistry;
  collectorId: string;
  fieldName: string;
}): SchemaInfo {
  const collector = collectorRegistry.getCollector(collectorId);
  if (!collector) return {};
  const collectorSchema = collector.collector.result.schema;
  if (!("shape" in collectorSchema)) return {};
  const shape = collectorSchema.shape as Record<string, z.ZodTypeAny>;
  const fieldSchema = shape[fieldName];
  if (!fieldSchema) return {};
  const meta = getHealthResultMeta(fieldSchema);
  return {
    direction: meta?.["x-anomaly-direction"],
    sensitivity: meta?.["x-anomaly-sensitivity"],
    confirmationWindow: meta?.["x-anomaly-confirmation-window"],
    driftEnabled: meta?.["x-anomaly-drift-enabled"],
    driftThreshold: meta?.["x-anomaly-drift-threshold"],
    minAbsoluteDelta: meta?.["x-anomaly-min-absolute-delta"],
    minRelativeDelta: meta?.["x-anomaly-min-relative-delta"],
  };
}

/** The direction to watch for this kind of anomaly; `undefined` when detection is off. */
export function watchedDirection({
  kind,
  config,
  schemaDirection,
}: {
  kind: AnomalyKind;
  config: EffectiveConfig;
  schemaDirection: AnomalyDirection | undefined;
}): AnomalyDirection | undefined {
  if (!config.enabled) return undefined;
  const direction = config.direction ?? schemaDirection;
  if (kind === "drift" && (!config.driftEnabled || direction === "dominance")) return undefined;
  return direction;
}

/**
 * Whether the current settings still watch the field of a stored anomaly.
 * `true` when that cannot be told (the collector's plugin is not installed), so
 * an anomaly is never closed on a guess.
 */
export function isStoredFieldWatched({
  fieldPath,
  kind,
  collectorRegistry,
  templateConfig,
  assignmentConfig,
}: {
  fieldPath: string;
  kind: AnomalyKind;
  collectorRegistry: CollectorRegistry;
  templateConfig: AnomalySettings | undefined;
  assignmentConfig: PartialAnomalySettings | undefined;
}): boolean {
  const match = /^collectors\.(.+)\.([^.]+)$/.exec(sharedFieldPath({ fieldPath }));
  const [, collectorId, fieldName] = match ?? [];
  if (!collectorId || !fieldName || !collectorRegistry.getCollector(collectorId)) return true;
  const { direction, ...schemaDefaults } = lookupSchemaInfo({
    collectorRegistry,
    collectorId,
    fieldName,
  });
  const config = resolveEffectiveConfig(
    fieldPath,
    templateConfig,
    assignmentConfig,
    schemaDefaults,
  );
  return watchedDirection({ kind, config, schemaDirection: direction }) !== undefined;
}
