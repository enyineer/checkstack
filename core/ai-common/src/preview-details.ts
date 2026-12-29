import {
  DURATION_UNIT_MS,
  formatDuration,
  type DurationStorageUnit,
} from "@checkstack/common";
import { maskAroundSecretReferences } from "@checkstack/secrets-common";
import { computeFieldDiff } from "./field-diff";
import type { AiChangeRow, AiFieldDiff, AiPreviewDetail } from "./tool";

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
  /** `{ storedAs: "s" }` (field.duration): the number is a duration. */
  "x-duration"?: boolean | { storedAs?: string };
  [key: string]: unknown;
}

/** Keys that never help a reviewer (display-only copies of the payload). */
const HIDDEN_KEYS = new Set(["yaml"]);

/** What a card shows for a field the call sets to nothing (an empty role list). */
const EMPTY_VALUE = "None";

/** Longest single value shown inline before it is treated as a block. */
const INLINE_MAX = 120;

/** Words that are written in capitals. */
const ACRONYMS = new Set(["api", "dns", "http", "https", "id", "ip", "sla", "slo", "tls", "url"]);

/** Containers of an update input that say nothing to a reader. */
const SILENT_CONTAINERS = new Set(["body", "config", "data", "definition"]);

/** What a value reads as when it is a secret. */
const HIDDEN_SECRET = "(secret, hidden)";

/** A secret for a reviewer: hidden, but naming the stored secrets it refers to. */
function secretText(value: unknown): string {
  return typeof value === "string"
    ? maskAroundSecretReferences({ value, mask: HIDDEN_SECRET }).text
    : HIDDEN_SECRET;
}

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
  const text = words
    .map((word) => (ACRONYMS.has(word) ? word.toUpperCase() : word))
    .join(" ");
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

function isDurationUnit(value: string): value is DurationStorageUnit {
  return value in DURATION_UNIT_MS;
}

/** A stored duration in words ("2 minutes"), when the schema says it is one. */
function durationText({
  value,
  node,
}: {
  value: number;
  node: JsonSchemaNode | undefined;
}): string | undefined {
  const hint = node?.["x-duration"];
  if (typeof hint !== "object" || !hint.storedAs || !isDurationUnit(hint.storedAs)) {
    return undefined;
  }
  return formatDuration({ ms: value * DURATION_UNIT_MS[hint.storedAs] });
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
  if (isSecretNode(node)) return secretText(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const entry = node?.["x-enum-labels"]?.[value];
    const enumLabel = typeof entry === "string" ? entry : entry?.label;
    if (typeof enumLabel === "string" && enumLabel.length > 0) return enumLabel;
    return names?.get(value) ?? value;
  }
  if (typeof value === "number") {
    return durationText({ value, node }) ?? String(value);
  }
  if (typeof value === "bigint") {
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
  if (value === undefined) return;
  if (isEmpty(value)) {
    // Sent on purpose: it clears the field, which a reviewer has to see. Only
    // the payload itself (a call without arguments) has nothing to say.
    if (label !== "") rows.push({ label, value: EMPTY_VALUE });
    return;
  }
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

type PathSegment = { key: string } | { index: number };

/** `collectors[0].config.url` -> its keys and indexes. */
function parsePath({ path }: { path: string }): PathSegment[] {
  return [...path.matchAll(/\[(\d+)\]|([^.[\]]+)/g)].map((match) =>
    match[1] === undefined ? { key: match[2] ?? "" } : { index: Number(match[1]) },
  );
}

interface SchemaStep {
  segment: PathSegment;
  node: JsonSchemaNode;
}

/** Walk the schema along the path; undefined when it does not describe it. */
function schemaSteps({
  segments,
  root,
}: {
  segments: readonly PathSegment[];
  root: JsonSchemaNode | undefined;
}): SchemaStep[] | undefined {
  const steps: SchemaStep[] = [];
  let node = root;
  for (const segment of segments) {
    let child: JsonSchemaNode | undefined;
    if ("key" in segment) {
      child = propertyNode({ node, key: segment.key });
    } else {
      const list = unwrap(node);
      child = list?.items && {
        "x-resource": list["x-resource"],
        ...(isSecretNode(node) ? { "x-secret": true } : {}),
        ...list.items,
      };
    }
    if (!child) return undefined;
    steps.push({ segment, node: child });
    node = child;
  }
  return steps;
}

/**
 * The schema along a diff path. A diff names the fields of the OBJECT, while a
 * tool's input may wrap them (`{ id, body: { intervalSeconds } }`) or leave out
 * the outer name (`objective.target` is sent as `target`), so those are tried too.
 */
function locate({
  segments,
  schema,
}: {
  segments: readonly PathSegment[];
  schema: JsonSchemaNode | undefined;
}): SchemaStep[] | undefined {
  if (!schema) return undefined;
  const roots = [schema, ...Object.values(schema.properties ?? {})];
  for (const root of roots) {
    const steps = schemaSteps({ segments, root });
    if (steps) return steps;
  }
  return segments.length > 1
    ? schemaSteps({ segments: segments.slice(1), root: schema })
    : undefined;
}

/** "Triggers 2 > Behavior" for `definition.triggers[1].behavior`. */
function pathLabel({
  segments,
  steps,
}: {
  segments: readonly PathSegment[];
  steps: readonly SchemaStep[] | undefined;
}): string {
  const parts: string[] = [];
  const known = steps?.map((step) => step.node) ?? [];
  const skipped = segments.length - known.length;
  for (const [position, segment] of segments.entries()) {
    if ("index" in segment) {
      const last = parts.pop();
      if (last !== undefined) parts.push(`${last} ${segment.index + 1}`);
      continue;
    }
    const isLeaf = position === segments.length - 1;
    if (!isLeaf && SILENT_CONTAINERS.has(segment.key)) continue;
    const node = steps ? known[position - skipped] : undefined;
    parts.push(
      node?.title ?? unwrap(node)?.items?.title ?? humanizeKey({ key: segment.key }),
    );
  }
  return parts.join(" > ") || "Value";
}

function sideText({
  value,
  node,
  names,
}: {
  value: unknown;
  node: JsonSchemaNode | undefined;
  names: ReadonlyMap<string, string> | undefined;
}): string | undefined {
  if (isEmpty(value)) return undefined;
  if (isSecretNode(node)) return secretText(value);
  const rows: AiPreviewDetail[] = [];
  walk({ value, node, label: "", names, rows });
  if (rows.length === 0) return undefined;
  return rows
    .map((row) => (row.label ? `${row.label}: ${row.value}` : row.value))
    .join("\n");
}

/**
 * The changes of an update in plain words: labels and values as the UI form
 * shows them (schema titles, durations with their unit, names for ids, no
 * secrets). A `label` a tool set on the diff wins. Pure and total.
 */
export function buildChangeRows({
  diff,
  schema,
  names,
}: {
  diff: readonly AiFieldDiff[];
  schema?: JsonSchemaNode;
  names?: ReadonlyMap<string, string>;
}): AiChangeRow[] {
  const rows = diff.map((entry): AiChangeRow => {
    const segments = parsePath({ path: entry.path });
    const steps = locate({ segments, schema });
    const node = entry.schema ?? steps?.at(-1)?.node;
    const before = sideText({ value: entry.before, node, names });
    const after = sideText({ value: entry.after, node, names });
    const long = [before, after].some(
      (text) => text !== undefined && (text.includes("\n") || text.length > INLINE_MAX),
    );
    return {
      label:
        entry.label ??
        (entry.path === "(root)" ? "Value" : pathLabel({ segments, steps })),
      ...(before === undefined ? {} : { before }),
      ...(after === undefined ? {} : { after }),
      ...(long ? { multiline: true } : {}),
    };
  });
  // Two sources of a diff can report the same change; a reader sees it once.
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = JSON.stringify([row.label, row.before, row.after]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The changes inside a config bag that has its own JSON Schema (a check item, a
 * widget), labelled from that schema: "HTTP request > Timeout".
 */
export function diffConfig({
  before,
  after,
  schema,
  path,
  label,
}: {
  before: unknown;
  after: unknown;
  schema: JsonSchemaNode | undefined;
  /** Where the config sits in the changed object. */
  path: string;
  /** What a person calls the owner of the config. */
  label?: string;
}): AiFieldDiff[] {
  return computeFieldDiff({ before, after }).map((entry) => {
    const segments = parsePath({ path: entry.path });
    const steps = locate({ segments, schema });
    const field = entry.path === "(root)" ? "" : pathLabel({ segments, steps });
    const node = entry.path === "(root)" ? schema : steps?.at(-1)?.node;
    return {
      path: entry.path === "(root)" ? path : `${path}.${entry.path}`,
      label: [label, field].filter(Boolean).join(" > ") || "Settings",
      before: entry.before,
      after: entry.after,
      ...(node ? { schema: node } : {}),
    };
  });
}

/** The resource ids both sides of a diff name, for {@link buildChangeRows}. */
export function collectDiffResourceIds({
  diff,
  schema,
}: {
  diff: readonly AiFieldDiff[];
  schema: JsonSchemaNode | undefined;
}): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const entry of diff) {
    const node =
      entry.schema ??
      locate({ segments: parsePath({ path: entry.path }), schema })?.at(-1)?.node;
    for (const value of [entry.before, entry.after]) {
      for (const [type, ids] of collectResourceIds({ value, schema: node })) {
        out.set(type, new Set([...(out.get(type) ?? []), ...ids]));
      }
    }
  }
  return out;
}
