/**
 * Which result fields of a check the anomaly engine can learn: the numeric and
 * boolean leaves of the strategy's result JSON Schema. Text such as a response
 * body or a trace id has no baseline, so it is never offered as an override.
 */
import {
  AnomalyDirectionSchema,
  sensitivityFromMultiplier,
} from "@checkstack/anomaly-common";
import { humanizeKey } from "@checkstack/ui";
import type { AnomalyFieldMeta } from "./fieldOverrideRow.logic";

/**
 * What the editor knows about one check item type, to name its fields in
 * words: its display name and its declared field labels (`field` -> label).
 */
export interface AnomalyCollectorInfo {
  displayName: string;
  fieldLabels: Readonly<Record<string, string>>;
}

const LEARNABLE_TYPES = new Set(["number", "integer", "boolean"]);

interface JsonSchemaNode {
  type?: unknown;
  properties?: Record<string, JsonSchemaNode>;
  [key: string]: unknown;
}

/** The node's non-null JSON type (`["number", "null"]` gives "number"). */
function leafType(node: JsonSchemaNode): string | undefined {
  if (typeof node.type === "string") return node.type;
  if (Array.isArray(node.type)) {
    return node.type.find(
      (entry): entry is string => typeof entry === "string" && entry !== "null",
    );
  }
  return undefined;
}

const num = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;

function isNode(value: unknown): value is JsonSchemaNode {
  return typeof value === "object" && value !== null;
}

/**
 * The label a person reads for a result field: the check item's declared
 * label, else the schema's chart label or title, else the humanized key.
 */
function fieldLabelOf({
  key,
  value,
  collector,
}: {
  key: string;
  value: JsonSchemaNode;
  collector: AnomalyCollectorInfo | undefined;
}): string {
  const declared = collector?.fieldLabels[key];
  if (declared) return declared;
  const chartLabel = value["x-chart-label"];
  if (typeof chartLabel === "string" && chartLabel.trim()) return chartLabel;
  if (typeof value.title === "string" && value.title.trim()) return value.title;
  return humanizeKey(key);
}

export function anomalyFieldsFromResultSchema({
  schema,
  collectors = {},
}: {
  schema: unknown;
  /** Check item id (`healthcheck-http.request`) -> its names, for labels. */
  collectors?: Readonly<Record<string, AnomalyCollectorInfo>>;
}): AnomalyFieldMeta[] {
  const walk = (
    node: JsonSchemaNode,
    prefix: string,
    collectorId?: string,
  ): AnomalyFieldMeta[] => {
    const out: AnomalyFieldMeta[] = [];
    for (const [key, value] of Object.entries(node.properties ?? {})) {
      if (!isNode(value)) continue;
      const path = prefix ? `${prefix}.${key}` : key;
      if (value.type === "object" || value.properties) {
        // `collectors.<item id>.<field>`: the key under `collectors` names
        // the check item the nested fields belong to.
        out.push(...walk(value, path, prefix === "collectors" ? key : collectorId));
        continue;
      }
      const collector = collectorId === undefined ? undefined : collectors[collectorId];
      const type = leafType(value);
      if (path === "error" || !type || !LEARNABLE_TYPES.has(type)) continue;
      const direction = AnomalyDirectionSchema.safeParse(value["x-anomaly-direction"]);
      const sensitivity = num(value["x-anomaly-sensitivity"]);
      const drift = value["x-anomaly-drift-enabled"];
      out.push({
        path,
        label: fieldLabelOf({ key, value, collector }),
        source: collector?.displayName,
        type,
        unit: typeof value["x-chart-unit"] === "string" ? value["x-chart-unit"] : undefined,
        defaultEnabled: value["x-anomaly-enabled"] !== false,
        defaultDirection: direction.success ? direction.data : undefined,
        defaultSensitivity:
          sensitivity === undefined ? undefined : sensitivityFromMultiplier(sensitivity),
        defaultConfirmationWindow: num(value["x-anomaly-confirmation-window"]),
        defaultDriftEnabled: typeof drift === "boolean" ? drift : undefined,
        defaultDriftThreshold: num(value["x-anomaly-drift-threshold"]),
        defaultMinAbsoluteDelta: num(value["x-anomaly-min-absolute-delta"]),
        defaultMinRelativeDelta: num(value["x-anomaly-min-relative-delta"]),
      });
    }
    return out;
  };
  return isNode(schema) ? walk(schema, "") : [];
}
