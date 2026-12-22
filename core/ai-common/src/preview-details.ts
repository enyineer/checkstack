import type { AiPreviewDetail } from "./tool";

/**
 * Human-readable rows for a confirm / applied card, derived from a proposal's
 * payload and (optionally) the JSON Schema of the tool's input.
 *
 * Every mutate card shows these rows instead of raw JSON (the raw payload
 * stays one click away behind "Raw"). Labels come from the schema's `title`
 * (the same label the UI form shows), else the humanized key; enum values use
 * the schema's `x-enum-labels`; secrets are masked; resource ids (`x-resource`
 * fields, or any id the caller resolved) show the resource's NAME. Pure and
 * total: never throws, and an unknown shape still renders as text.
 */
export interface JsonSchemaNode {
  type?: string | string[];
  title?: string;
  properties?: Record<string, JsonSchemaNode>;
  items?: JsonSchemaNode;
  anyOf?: JsonSchemaNode[];
  oneOf?: JsonSchemaNode[];
  allOf?: JsonSchemaNode[];
  additionalProperties?: boolean | JsonSchemaNode;
  /** `{ value: { label } }` (field.enum), or a plain `{ value: label }`. */
  "x-enum-labels"?: Record<string, { label?: unknown } | string>;
  "x-secret"?: boolean;
  "x-resource"?: { type?: string; multiple?: boolean };
  [key: string]: unknown;
}

/** Keys that never help a reviewer (display-only copies of the payload). */
const HIDDEN_KEYS = new Set(["yaml"]);

/** Longest single value shown inline before it is treated as a block. */
const INLINE_MAX = 120;

/**
 * "intervalSeconds" -> "Interval seconds", "assignToSystemId" -> "Assign to
 * system" (a trailing "id"/"ids" is dropped: the value shows the resolved name),
 * "id" -> "ID".
 */
export function humanizeKey({ key }: { key: string }): string {
  const words = key
    .replaceAll(/[_-]+/g, " ")
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  if (words.length > 1 && (words.at(-1) === "id" || words.at(-1) === "ids")) {
    words.pop();
  }
  if (words.length === 0) return key;
  const text = words.map((word) => (word === "id" ? "ID" : word)).join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The first object-ish branch of a union, so `x | null` still finds its fields. */
function unwrap(node: JsonSchemaNode | undefined): JsonSchemaNode | undefined {
  if (!node) return undefined;
  const branches = node.anyOf ?? node.oneOf;
  if (!branches) return node;
  const concrete = branches.find(
    (branch) => branch.type !== "null" && branch.type !== undefined,
  );
  return concrete ? { ...concrete, title: node.title ?? concrete.title } : node;
}

/**
 * The schema of one key, over EVERY branch of a union: a key that is a secret
 * in any of them is shown as one, whichever branch the value is meant for.
 */
function propertyNode({
  node,
  key,
}: {
  node: JsonSchemaNode | undefined;
  key: string;
}): JsonSchemaNode | undefined {
  if (!node) return undefined;
  const branches = node.anyOf ?? node.oneOf ?? node.allOf;
  if (branches) {
    const found = branches
      .map((branch) => propertyNode({ node: branch, key }))
      .filter((child): child is JsonSchemaNode => child !== undefined);
    return found.find((child) => isSecretNode(child)) ?? found[0];
  }
  const rest = node.additionalProperties;
  return node.properties?.[key] ?? (typeof rest === "object" ? rest : undefined);
}

/** Whether a node is a secret, itself or in one of its branches. */
function isSecretNode(node: JsonSchemaNode | undefined): boolean {
  if (!node) return false;
  if (node["x-secret"] === true) return true;
  return (node.anyOf ?? node.oneOf ?? node.allOf ?? []).some((branch) =>
    isSecretNode(branch),
  );
}

function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0) ||
    (isRecord(value) && Object.keys(value).length === 0)
  );
}

function scalarText({
  value,
  node,
  names,
}: {
  value: unknown;
  node: JsonSchemaNode | undefined;
  names: ReadonlyMap<string, string> | undefined;
}): string {
  if (isSecretNode(node)) return "(secret, hidden)";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const entry = node?.["x-enum-labels"]?.[value];
    const enumLabel = typeof entry === "string" ? entry : entry?.label;
    if (typeof enumLabel === "string" && enumLabel.length > 0) return enumLabel;
    return names?.get(value) ?? value;
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }
  return JSON.stringify(value) ?? String(value);
}

function isScalar(value: unknown): boolean {
  return !isRecord(value) && !Array.isArray(value);
}

function walk({
  value,
  node,
  label,
  names,
  rows,
}: {
  value: unknown;
  node: JsonSchemaNode | undefined;
  label: string;
  names: ReadonlyMap<string, string> | undefined;
  rows: AiPreviewDetail[];
}): void {
  const schema = unwrap(node);
  if (isEmpty(value)) return;
  if (isScalar(value)) {
    const text = scalarText({
      value,
      node: isSecretNode(node) ? { "x-secret": true } : schema,
      names,
    });
    rows.push({
      label,
      value: text,
      ...(text.includes("\n") || text.length > INLINE_MAX ? { multiline: true } : {}),
    });
    return;
  }
  if (Array.isArray(value)) {
    const itemSchema = unwrap(schema?.items);
    if (value.every((item) => isScalar(item))) {
      rows.push({
        label,
        value: value
          .map((item) =>
            scalarText({
              value: item,
              node: isSecretNode(schema?.items) ? { "x-secret": true } : itemSchema,
              names,
            }),
          )
          .join(", "),
      });
      return;
    }
    for (const [index, item] of value.entries()) {
      walk({
        value: item,
        node: schema?.items,
        label: value.length === 1 ? label : `${label} ${index + 1}`,
        names,
        rows,
      });
    }
    return;
  }
  if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (HIDDEN_KEYS.has(key)) continue;
      const childNode = propertyNode({ node, key });
      // A list of resources carries its label on the items (`field.resource`).
      const childLabel =
        childNode?.title ??
        unwrap(childNode)?.items?.title ??
        humanizeKey({ key });
      walk({
        value: child,
        node: childNode,
        label: label ? `${label} > ${childLabel}` : childLabel,
        names,
        rows,
      });
    }
  }
}

/**
 * Readable rows for a payload. `names` maps ids to display names (resolved
 * by the caller), `schema` is the tool input's JSON Schema when known.
 */
export function buildPreviewDetails({
  value,
  schema,
  names,
}: {
  value: unknown;
  schema?: JsonSchemaNode;
  names?: ReadonlyMap<string, string>;
}): AiPreviewDetail[] {
  const rows: AiPreviewDetail[] = [];
  walk({ value, node: schema, label: "", names, rows });
  return rows.map((row) => ({ ...row, label: row.label || "Value" }));
}

/**
 * Every resource id a payload names, grouped by resource type, from the
 * schema's `x-resource` hints. The caller resolves them to names (with the
 * caller's own access) and passes the result to {@link buildPreviewDetails}.
 */
export function collectResourceIds({
  value,
  schema,
}: {
  value: unknown;
  schema: JsonSchemaNode | undefined;
}): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (type: string, id: unknown) => {
    if (typeof id !== "string" || id === "") return;
    const set = out.get(type) ?? new Set<string>();
    set.add(id);
    out.set(type, set);
  };
  const visit = (current: unknown, node: JsonSchemaNode | undefined): void => {
    const schemaNode = unwrap(node);
    if (!schemaNode || current === undefined || current === null) return;
    const resourceType = schemaNode["x-resource"]?.type;
    if (resourceType) {
      for (const id of Array.isArray(current) ? current : [current]) {
        add(resourceType, id);
      }
      return;
    }
    if (Array.isArray(current)) {
      const itemNode = unwrap(schemaNode.items);
      const itemType = itemNode?.["x-resource"]?.type;
      for (const item of current) {
        if (itemType) add(itemType, item);
        else visit(item, itemNode);
      }
      return;
    }
    if (isRecord(current)) {
      for (const [key, child] of Object.entries(current)) {
        visit(child, schemaNode.properties?.[key]);
      }
    }
  };
  visit(value, schema);
  return out;
}
