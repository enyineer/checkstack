/**
 * Form-hint audit of a config schema served as JSON Schema (critic-3 guard 1).
 *
 * Every config schema a plugin registers on an extension point is rendered by
 * the shared `SchemaForm`; this audit flags the fields that render badly:
 *
 * - `label`: a field with no `title` whose key cannot be humanized either.
 * - `enum-labels`: a string enum of two or more values without `x-enum-labels`
 *   (the picker would show raw ids).
 * - `duration`: a number whose key reads as a time span (`...Ms`, `...Seconds`,
 *   `...Interval`, `...Timeout` and so on) without the `x-duration` hint, so
 *   the form shows a bare number instead of the unit-aware duration input.
 *
 * Findings are ids (`<owner>#<path>:<rule>`) so the guard can ratchet against
 * a recorded baseline: new findings fail, fixed ones must leave the baseline.
 */

export type FormHintRule = "label" | "enum-labels" | "duration";

export interface FormHintFinding {
  /** `<owner>#<dotted path>:<rule>`, stable across runs. */
  id: string;
  rule: FormHintRule;
}

interface JsonNode {
  type?: string | string[];
  title?: string;
  enum?: unknown[];
  properties?: Record<string, JsonNode>;
  items?: JsonNode;
  anyOf?: JsonNode[];
  oneOf?: JsonNode[];
  "x-enum-labels"?: unknown;
  "x-duration"?: unknown;
  "x-hidden"?: unknown;
}

/** Key suffixes that mean "this number is a time span". */
const TIME_KEY = /(?:Ms|Millis|Seconds|Secs|Minutes|Mins|Hours|Days|Interval|Timeout)$/;

/** A key the form can turn into a readable label (`retryCount` -> "Retry count"). */
export function isHumanizableKey(key: string): boolean {
  return /^[a-z][a-zA-Z0-9]+$/.test(key);
}

function isNumberNode(node: JsonNode): boolean {
  const types = Array.isArray(node.type) ? node.type : [node.type];
  return types.includes("number") || types.includes("integer");
}

/** The node with a nullable/optional wrapper (`anyOf: [X, null]`) removed. */
function unwrapNullable(node: JsonNode): JsonNode {
  const variants = node.anyOf ?? node.oneOf;
  if (!variants) return node;
  const real = variants.filter((variant) => variant.type !== "null");
  if (real.length !== 1) return node;
  const [inner] = real;
  return { ...inner, ...node, anyOf: undefined, oneOf: undefined, type: inner.type };
}

export function auditFormSchema({
  owner,
  jsonSchema,
}: {
  owner: string;
  jsonSchema: Record<string, unknown>;
}): FormHintFinding[] {
  const findings: FormHintFinding[] = [];
  const push = (path: string, rule: FormHintRule) =>
    findings.push({ id: `${owner}#${path}:${rule}`, rule });

  const visit = (node: JsonNode, path: string, depth: number): void => {
    if (depth > 6) return;
    for (const [key, rawChild] of Object.entries(node.properties ?? {})) {
      const child = unwrapNullable(rawChild);
      const childPath = path ? `${path}.${key}` : key;
      if (child["x-hidden"] === true) continue;
      if (!child.title && !isHumanizableKey(key)) push(childPath, "label");
      const values = child.enum ?? [];
      if (
        values.length >= 2 &&
        values.every((value) => typeof value === "string") &&
        child["x-enum-labels"] === undefined
      ) {
        push(childPath, "enum-labels");
      }
      if (isNumberNode(child) && TIME_KEY.test(key) && child["x-duration"] === undefined) {
        push(childPath, "duration");
      }
      if (child.properties) visit(child, childPath, depth + 1);
      if (child.items?.properties) visit(child.items, `${childPath}[]`, depth + 1);
    }
  };
  visit(jsonSchema as JsonNode, "", 0);
  return findings;
}

/** The ratchet verdict of the current findings against the recorded baseline. */
export function compareWithBaseline({
  findings,
  baseline,
}: {
  findings: readonly string[];
  baseline: readonly string[];
}): { added: string[]; fixed: string[] } {
  const current = new Set(findings);
  const recorded = new Set(baseline);
  return {
    added: [...current].filter((id) => !recorded.has(id)).toSorted(),
    fixed: [...recorded].filter((id) => !current.has(id)).toSorted(),
  };
}
