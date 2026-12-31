import { pluginError } from "@checkstack/common/host";
import { z } from "zod";

interface JsonNode {
  type?: string | string[];
  description?: string;
  maxLength?: number;
  format?: string;
  enum?: unknown[];
  const?: unknown;
  minimum?: number;
  maximum?: number;
  maxItems?: number;
  properties?: Record<string, JsonNode>;
  items?: JsonNode;
  anyOf?: JsonNode[];
  oneOf?: JsonNode[];
  additionalProperties?: JsonNode | boolean;
}

/** Numbers at or beyond this magnitude are zod's default safe-integer range, i.e. unbounded. */
const UNBOUNDED_MAGNITUDE = 1e15;

function hasType({ node, type }: { node: JsonNode; type: string }): boolean {
  return Array.isArray(node.type)
    ? node.type.includes(type)
    : node.type === type;
}

function auditNode({
  node,
  path,
  issues,
}: {
  node: JsonNode;
  path: string;
  issues: string[];
}): void {
  const isLeaf = !node.properties && !node.items && !node.additionalProperties;
  const hasVariants = Boolean(node.anyOf ?? node.oneOf);
  if (path && !node.description && isLeaf && !hasVariants) {
    issues.push(`${path}: missing .describe()`);
  }
  if (
    hasType({ node, type: "string" }) &&
    node.maxLength === undefined &&
    !node.enum &&
    node.const === undefined &&
    node.format !== "uuid"
  ) {
    issues.push(`${path}: string without .max()`);
  }
  if (
    (hasType({ node, type: "number" }) || hasType({ node, type: "integer" })) &&
    (node.minimum === undefined ||
      node.maximum === undefined ||
      node.maximum >= UNBOUNDED_MAGNITUDE ||
      node.minimum <= -UNBOUNDED_MAGNITUDE)
  ) {
    issues.push(`${path}: number without .min() and .max()`);
  }
  if (hasType({ node, type: "array" }) && node.maxItems === undefined) {
    issues.push(`${path}: array without .max()`);
  }
  for (const [name, child] of Object.entries(node.properties ?? {})) {
    auditNode({ node: child, path: path ? `${path}.${name}` : name, issues });
  }
  if (node.items) auditNode({ node: node.items, path: `${path}[]`, issues });
  // Records have no JSON-schema size bound; their entry count is capped with
  // `maxEntries`, and their keys and values are audited here.
  if (node.additionalProperties && typeof node.additionalProperties === "object") {
    const value = node.additionalProperties;
    if (value.maxLength === undefined && hasType({ node: value, type: "string" })) {
      issues.push(`${path}{}: string without .max()`);
    }
  }
  for (const variant of [...(node.anyOf ?? []), ...(node.oneOf ?? [])]) {
    auditNode({ node: variant, path, issues });
  }
}

/**
 * Audit a strategy or collector CONFIG schema for the 1.0 contract: every field
 * is described (the AI and GitOps surface reads the descriptions) and every
 * string, number and array is bounded. Returns one readable issue per problem;
 * an empty list means the schema is clean. Records are checked for bounded
 * values only (use {@link maxEntries} to cap their size).
 *
 * @example
 * ```ts
 * const configSchema = z.object({
 *   host: z.string().max(253).describe("Host name"),
 * });
 * expect(auditConfigBounds({ schema: configSchema })).toEqual([]);
 * ```
 */
export function auditConfigBounds({
  schema,
}: {
  schema: z.ZodType;
}): string[] {
  const json = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
  }) as JsonNode;
  const issues: string[] = [];
  auditNode({ node: json, path: "", issues });
  return issues;
}

/**
 * Registration-time guard for a definition's config schema: in development and
 * test (`NODE_ENV !== "production"`) a schema with an undescribed field or an
 * unbounded string / number / array fails the CONTRIBUTING plugin's boot with
 * every issue at once. Production skips the audit (the check is static, so it
 * has already passed in CI). Replaces the per-package copied
 * `config-bounds` audit tests.
 */
export function enforceConfigBounds({
  label,
  schema,
}: {
  /** What is being registered, e.g. `strategy:healthcheck-http.http`. */
  label: string;
  schema: z.ZodType;
}): void {
  if (process.env.NODE_ENV === "production") return;
  const issues = auditConfigBounds({ schema });
  if (issues.length > 0) {
    throw pluginError({ code: "CSP307", message: `Config schema of ${label} breaks the 1.0 bounds contract:\n` +
        issues.map((issue) => `  - ${issue}`).join("\n") });
  }
}
