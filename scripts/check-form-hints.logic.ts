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
 * - `optional-word`: a title, description or placeholder that says the field
 *   is "optional". The form writes that itself, once, after the label.
 *
 * Findings are stable ids (`<owner>#<path>:<rule>`); the guard is strict.
 */

export type FormHintRule = "label" | "enum-labels" | "duration" | "optional-word";

export interface FormHintFinding {
  /** `<owner>#<dotted path>:<rule>`, stable across runs. */
  id: string;
  rule: FormHintRule;
}

interface JsonNode {
  type?: string | string[];
  title?: string;
  description?: string;
  enum?: unknown[];
  properties?: Record<string, JsonNode>;
  items?: JsonNode;
  anyOf?: JsonNode[];
  oneOf?: JsonNode[];
  "x-enum-labels"?: unknown;
  "x-duration"?: unknown;
  "x-hidden"?: unknown;
  "x-placeholder"?: unknown;
  "x-sections"?: unknown;
}

/**
 * "Optional." / "(optional)" / "Optional when ...": a remark about the field
 * itself. "the optional component filter" describes something else and is fine.
 */
const OPTIONAL_REMARK = /\(optional\b|(?:^|[.!?]\s+)optional\b|\boptional\)?[.!]?$/i;

/** Whether a text says that its own field may stay empty. */
export function saysOptional(text: unknown): boolean {
  return typeof text === "string" && OPTIONAL_REMARK.test(text.trim());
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
      if ([child.title, child.description, child["x-placeholder"]].some((text) => saysOptional(text))) {
        push(childPath, "optional-word");
      }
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
  const root = jsonSchema as JsonNode;
  visit(root, "", 0);
  const sections: unknown[] = Array.isArray(root["x-sections"]) ? root["x-sections"] : [];
  for (const section of sections as { id?: string; title?: string; description?: string }[]) {
    if (saysOptional(section.title) || saysOptional(section.description)) {
      push(`section:${section.id ?? ""}`, "optional-word");
    }
  }
  return findings;
}
