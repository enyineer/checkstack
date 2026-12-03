/**
 * Pure helpers for the "Run now" dialog: what payload to pre-fill, and
 * parsing what the operator typed.
 */

interface JsonSchemaNode {
  type?: string | string[];
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  items?: JsonSchemaNode;
  enum?: unknown[];
  default?: unknown;
  anyOf?: JsonSchemaNode[];
  oneOf?: JsonSchemaNode[];
}

/**
 * A skeleton payload from a trigger's JSON payload schema: every REQUIRED
 * field with a placeholder of the right type (enum -> first value, default ->
 * default). Used when the trigger has never fired, so the operator edits a
 * shape instead of a blank `{}`.
 */
export function samplePayloadFromSchema(schema: unknown): Record<string, unknown> {
  const value = sampleValue(schema as JsonSchemaNode | undefined);
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function sampleValue(node: JsonSchemaNode | undefined): unknown {
  if (!node) return null;
  if (node.default !== undefined) return node.default;
  if (node.enum && node.enum.length > 0) return node.enum[0];
  const variant = node.anyOf?.find((v) => v.type !== "null") ?? node.oneOf?.[0];
  if (variant) return sampleValue(variant);
  const type = Array.isArray(node.type) ? node.type.find((t) => t !== "null") : node.type;
  switch (type) {
    case "object": {
      const out: Record<string, unknown> = {};
      for (const key of node.required ?? []) {
        out[key] = sampleValue(node.properties?.[key]);
      }
      return out;
    }
    case "array": {
      return [];
    }
    case "string": {
      return "";
    }
    case "number":
    case "integer": {
      return 0;
    }
    case "boolean": {
      return false;
    }
    default: {
      return null;
    }
  }
}

/**
 * The payload to pre-fill for a trigger: the most recent run's payload for
 * that trigger (a real example), else a schema skeleton.
 */
export function initialRunNowPayload({
  triggerId,
  recentRuns,
  payloadSchema,
}: {
  triggerId: string;
  recentRuns: ReadonlyArray<{ triggerId: string; triggerPayload: Record<string, unknown> }>;
  payloadSchema: unknown;
}): { payload: Record<string, unknown>; source: "last-run" | "schema" } {
  const last = recentRuns.find((run) => run.triggerId === triggerId);
  if (last && Object.keys(last.triggerPayload).length > 0) {
    return { payload: last.triggerPayload, source: "last-run" };
  }
  return { payload: samplePayloadFromSchema(payloadSchema), source: "schema" };
}

/** Parse the payload text; an object is required. */
export function parseRunNowPayload(
  text: string,
): { ok: true; payload: Record<string, unknown> } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = text.trim() === "" ? {} : JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `Not valid JSON: ${(error as Error).message}` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "The payload must be a JSON object ({ ... })." };
  }
  return { ok: true, payload: parsed as Record<string, unknown> };
}
