/**
 * The assertable paths of a collector, derived from its RESULT JSON schema
 * (the one `getCollectors` serves, with chart annotations). The paths are the
 * ones stored in `CollectorAssertion.field`, spelled exactly as the editor's
 * assertion builder offers them:
 *
 * - a result field by name (`statusCode`), a nested one with dots
 *   (`tls.daysRemaining`) and array items with `[*]` (`nodes[*].online`);
 * - a JSON root (a string field marked `x-jsonpath`, e.g. HTTP `body`) as
 *   `<field>.$`, with any JSONPath below it in `CollectorAssertion.jsonPath`.
 *
 * One derivation serves the AI propose dry run, `validateConfiguration` and
 * the GitOps health-check kind, so a draft is held to the same fields the
 * editor offers.
 */

/** The suffix that names a JSON root as an assertable field (`body.$`). */
export const JSONPATH_FIELD_SUFFIX = ".$";

/** One assertable field: its stored path and its JSON type. */
export interface AssertablePath {
  path: string;
  /** JSON Schema type (`number`, `string`, ...); `enum` for an enum. */
  type: string;
}

export interface AssertablePaths {
  /** Plain field paths (compared directly). */
  fields: AssertablePath[];
  /** JSON roots: result fields a JSONPath may reach below. */
  jsonRoots: string[];
}

interface JsonSchemaNode {
  type?: unknown;
  enum?: unknown;
  properties?: Record<string, JsonSchemaNode>;
  items?: unknown;
  "x-jsonpath"?: unknown;
}

function isNode(value: unknown): value is JsonSchemaNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collect({
  properties,
  prefix,
  out,
}: {
  properties: Record<string, JsonSchemaNode>;
  prefix: string;
  out: AssertablePaths;
}): void {
  for (const [key, node] of Object.entries(properties)) {
    if (!isNode(node)) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(node.enum) && node.enum.length > 0) {
      out.fields.push({ path, type: "enum" });
      continue;
    }
    const type = typeof node.type === "string" ? node.type : undefined;
    if (type === undefined) continue;
    if (type === "object") {
      if (node.properties) collect({ properties: node.properties, prefix: path, out });
      continue;
    }
    out.fields.push({ path, type });
    if (type === "string" && node["x-jsonpath"] === true) out.jsonRoots.push(path);
    if (type === "array" && isNode(node.items) && node.items.properties) {
      collect({ properties: node.items.properties, prefix: `${path}[*]`, out });
    }
  }
}

/** Every assertable path of a collector result JSON schema. */
export function assertablePathsOf(resultSchema: unknown): AssertablePaths {
  const out: AssertablePaths = { fields: [], jsonRoots: [] };
  if (isNode(resultSchema) && resultSchema.properties) {
    collect({ properties: resultSchema.properties, prefix: "", out });
  }
  return out;
}

/** The JSON root a JSONPath assertion reads (`body.$` and legacy `body` -> `body`). */
export function jsonRootOfField(field: string): string {
  return field.endsWith(JSONPATH_FIELD_SUFFIX)
    ? field.slice(0, -JSONPATH_FIELD_SUFFIX.length)
    : field;
}

/**
 * Why an assertion's `field` is not one of the collector's assertable paths,
 * with the fix; `undefined` when it is. `isJsonPath` is an assertion with a
 * JSONPath (`jsonPath` set, or a `.$` field): its field must be a JSON root,
 * and any JSONPath below that root is allowed.
 */
export function assertionFieldProblem({
  field,
  isJsonPath,
  paths,
  collectorId,
}: {
  field: string;
  isJsonPath: boolean;
  paths: AssertablePaths;
  collectorId: string;
}): string | undefined {
  if (isJsonPath) {
    const root = jsonRootOfField(field);
    if (paths.jsonRoots.includes(root)) return undefined;
    return paths.jsonRoots.length === 0
      ? `Collector "${collectorId}" has no JSON field to query with a JSONPath. Remove jsonPath and assert on one of: ${listOf(paths.fields.map((f) => f.path))}.`
      : `"${field}" is not a JSON field of collector "${collectorId}". Query one of: ${listOf(paths.jsonRoots.map((root) => `${root}${JSONPATH_FIELD_SUFFIX}`))}.`;
  }
  if (paths.fields.some((f) => f.path === field)) return undefined;
  const jsonHint =
    paths.jsonRoots.length > 0
      ? ` To read inside a JSON field, use field "${paths.jsonRoots[0]}${JSONPATH_FIELD_SUFFIX}" with a jsonPath.`
      : "";
  return `Unknown assertable field "${field}" for collector "${collectorId}". Assertable fields: ${listOf(paths.fields.map((f) => f.path))}.${jsonHint}`;
}

function listOf(values: readonly string[]): string {
  return values.length === 0 ? "(none)" : values.join(", ");
}
