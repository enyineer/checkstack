import type { ErrorObject } from "ajv";
import {
  formatDuration,
  issueText,
  requiredMessage,
  storedDurationToMs,
  type FieldDurationHint,
} from "@checkstack/common";
import { midSentence, rangeMessage } from "@checkstack/common/host";

import type { JsonSchema, JsonSchemaProperty } from "./types";
import { fieldLabel, singularizeLabel } from "./utils";

/**
 * The ONE place that words a problem of a generated form field. Every source
 * of problems goes through it: the empty-field check, the JSON Schema
 * validator, the form's zod schema, the server's zod issues and the text
 * editor of a structured field. So a person never reads validator text such
 * as "Too big: expected number to be <=100".
 */

/**
 * Kinds of problems. `format` problems (a malformed URL, email or regular
 * expression) are shown as soon as the field loses focus; every other problem
 * waits for the first submit, then follows the value live.
 */
export type FieldProblemKind = "required" | "format" | "range" | "other";

/** One validation problem of a form value, on a dotted field path. */
export interface FieldProblem {
  path: string;
  message: string;
  kind: FieldProblemKind;
  /** DOM id of the field, when a form reports the problem (see `DynamicForm`). */
  fieldId?: string;
}

type Node = JsonSchemaProperty | undefined;

/** The node below `segment`: a list's item, a property (of any union variant) or a record's value. */
function childOf(node: Node, segment: string): Node {
  if (!node) return undefined;
  if (node.type === "array" || node.items) return node.items;
  const property = node.properties?.[segment];
  if (property) return property;
  for (const variant of node.oneOf ?? node.anyOf ?? []) {
    const child = childOf(variant, segment);
    if (child) return child;
  }
  return typeof node.additionalProperties === "object" ? node.additionalProperties : undefined;
}

/** The property node at a dotted path (through properties, list items and unions). */
export function nodeAt({ schema, path }: { schema: JsonSchema; path: string }): Node {
  let node: Node = schema as JsonSchemaProperty;
  for (const segment of path === "" ? [] : path.split(".")) node = childOf(node, segment);
  return node;
}

/** What one entry of a list is called: the item's title, else the singular of the list's label. */
export function listItemNoun({
  label,
  propSchema,
}: {
  label: string | undefined;
  propSchema: JsonSchemaProperty | undefined;
}): string {
  const title = propSchema?.items?.title?.trim();
  if (title) return title;
  return label ? singularizeLabel(label) : "Item";
}

/**
 * Where a problem is, in the words of the form: `[2, "url"]` -> "Step 3, URL".
 * Every part comes from the schema's titles, else from a readable form of the
 * key; a raw key is never shown.
 */
export function describePath({
  path,
  propSchema,
  label,
}: {
  path: ReadonlyArray<string | number>;
  /** The schema node the path starts at. */
  propSchema: JsonSchemaProperty | undefined;
  /** The label of that node (names the entries of a list). */
  label?: string;
}): string {
  const parts: string[] = [];
  let node: Node = propSchema;
  let nodeLabel = label;
  for (const segment of path) {
    const isEntry =
      typeof segment === "number" || (node?.type === "array" && /^\d+$/.test(segment));
    const child = childOf(node, String(segment));
    if (isEntry) {
      const noun = listItemNoun({ label: nodeLabel, propSchema: node });
      // "Steps" then "Step 3" would say it twice.
      if (parts.at(-1) === nodeLabel) parts.pop();
      nodeLabel = `${noun} ${Number(segment) + 1}`;
    } else {
      nodeLabel = fieldLabel({ key: String(segment), propSchema: child });
    }
    parts.push(nodeLabel);
    node = child;
  }
  return parts.join(", ");
}

const isPicked = (node: Node): boolean =>
  node !== undefined &&
  (node.enum !== undefined ||
    node["x-options-resolver"] !== undefined ||
    node["x-resource"] !== undefined ||
    node.items?.enum !== undefined ||
    node.oneOf !== undefined ||
    node.anyOf !== undefined);

/** "Headers" and "Credentials" are several things: "the headers", not "a headers". */
function withFirstWord(noun: string): string {
  return singularizeLabel(noun) === noun ? noun : `the ${noun}`;
}

/** What an empty required field says: "Enter a URL.", "Choose a system.", "Add at least one namespace." */
export function emptyFieldMessage({
  label,
  propSchema,
}: {
  label: string;
  propSchema: Node;
}): string {
  if (propSchema?.type === "array") {
    return listLimitMessage({ label, propSchema, limit: 1, direction: "min" });
  }
  return requiredMessage({
    field: withFirstWord(midSentence({ text: label })),
    verb: isPicked(propSchema) ? "choose" : "enter",
  });
}

/** Too few or too many entries, naming what an entry is. */
export function listLimitMessage({
  label,
  propSchema,
  limit,
  direction,
}: {
  label: string;
  propSchema: Node;
  limit: number;
  direction: "min" | "max";
}): string {
  const noun = midSentence({ text: listItemNoun({ label, propSchema }) });
  const verb = isPicked(propSchema) ? "Choose" : "Add";
  if (direction === "min") {
    return limit === 1 ? `${verb} at least one ${noun}.` : `${verb} at least ${limit} ${midSentence({ text: label })}.`;
  }
  return limit === 1 ? `${verb} only one ${noun}.` : `${verb} at most ${limit} ${midSentence({ text: label })}.`;
}

const explicitBound = (bound: number | undefined): number | undefined =>
  // zod adds the safe-integer bounds to every integer; nobody chose those.
  bound === undefined || Math.abs(bound) >= Number.MAX_SAFE_INTEGER ? undefined : bound;

/** The limits of a number or time field, both named: "Enter a number from 0 to 100." */
export function numberLimitMessage({
  propSchema,
  limit,
  direction,
}: {
  propSchema: Node;
  limit: number;
  direction: "min" | "max";
}): string {
  const whole = propSchema?.type === "integer";
  const exclusiveMin = explicitBound(propSchema?.exclusiveMinimum);
  const min =
    explicitBound(propSchema?.minimum) ??
    (exclusiveMin !== undefined && whole ? exclusiveMin + 1 : undefined) ??
    (direction === "min" && exclusiveMin === undefined ? limit : undefined);
  const max = explicitBound(propSchema?.maximum) ?? (direction === "max" ? limit : undefined);
  const hint = propSchema?.["x-duration"];
  const duration: FieldDurationHint | undefined = typeof hint === "object" ? hint : undefined;
  const { storedAs } = duration ?? {};
  if (storedAs !== undefined && storedAs !== "object") {
    const inWords = (bound: number | undefined): string | undefined => {
      const ms = bound === undefined ? undefined : storedDurationToMs({ value: bound, storedAs });
      return ms === undefined ? undefined : formatDuration({ ms });
    };
    const text = rangeMessage({ min: inWords(min), max: inWords(max), thing: "a time" });
    if (text) return text;
  }
  if (min === undefined && max === undefined) {
    return `Enter a number above ${exclusiveMin ?? limit}.`;
  }
  return (
    rangeMessage({
      min: min?.toLocaleString("en-US"),
      max: max?.toLocaleString("en-US"),
      unit: propSchema?.["x-unit"],
    }) ?? "Enter another number."
  );
}

/** A text that is too short or too long. */
export function lengthMessage({ limit, direction }: { limit: number; direction: "min" | "max" }): string {
  return direction === "min"
    ? `Enter at least ${limit} characters.`
    : `Enter at most ${limit} characters.`;
}

/** A text in the wrong form. */
export function formatMessage({ format }: { format: string }): string {
  switch (format) {
    case "uri":
    case "url": {
      return "Enter a full URL, e.g. https://example.com.";
    }
    case "email": {
      return "Enter an email address, e.g. name@example.com.";
    }
    case "regex": {
      return "Enter a valid regular expression.";
    }
    case "uuid": {
      return "Enter a valid ID.";
    }
    case "date-time":
    case "datetime": {
      return "Enter a date and time.";
    }
    case "date": {
      return "Enter a date.";
    }
    case "time": {
      return "Enter a time.";
    }
    default: {
      return "This does not have the expected form.";
    }
  }
}

const WRONG_TYPE: Readonly<Record<string, FieldProblem["message"]>> = {
  integer: "Enter a whole number.",
  int: "Enter a whole number.",
  number: "Enter a number.",
  string: "Enter a text.",
  boolean: "Choose yes or no.",
  array: "Enter a list.",
  object: "Enter a group of fields.",
};

function wrongTypeProblem({ path, type }: { path: string; type: string }): FieldProblem {
  const isNumber = type === "integer" || type === "number" || type === "int";
  return { path, kind: isNumber ? "format" : "other", message: WRONG_TYPE[type] ?? "This value does not fit here." };
}

function toPath(instancePath: string): string {
  return instancePath
    .split("/")
    .filter(Boolean)
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
    .join(".");
}

/** The label of the field at a path, for its messages. */
function labelAt({ schema, path, rootLabel }: { schema: JsonSchema; path: string; rootLabel?: string }): string {
  if (path === "") return rootLabel ?? "value";
  const segments = path.split(".");
  const key = segments.at(-1) ?? path;
  const node = nodeAt({ schema, path });
  if (/^\d+$/.test(key)) {
    const parent = nodeAt({ schema, path: segments.slice(0, -1).join(".") });
    const label = segments.length === 1 ? rootLabel : fieldLabel({ key: segments.at(-2) ?? "", propSchema: parent });
    return listItemNoun({ label, propSchema: parent });
  }
  return fieldLabel({ key, propSchema: node });
}

/** One JSON Schema validator error in people's words; `undefined` for one that repeats another. */
export function problemFromAjv({
  schema,
  error,
  rootLabel,
}: {
  schema: JsonSchema;
  error: ErrorObject;
  /** Names the whole value, when the schema is one field and not a form. */
  rootLabel?: string;
}): FieldProblem | undefined {
  const base = toPath(error.instancePath);
  const params = error.params as Record<string, unknown>;
  if (error.keyword === "required") {
    const missing = String(params.missingProperty);
    const path = base ? `${base}.${missing}` : missing;
    return {
      path,
      kind: "required",
      message: emptyFieldMessage({
        label: labelAt({ schema, path }),
        propSchema: nodeAt({ schema, path }),
      }),
    };
  }
  const node = nodeAt({ schema, path: base });
  const label = labelAt({ schema, path: base, rootLabel });
  const limit = Number(params.limit);
  switch (error.keyword) {
    case "minimum":
    case "exclusiveMinimum": {
      return { path: base, kind: "range", message: numberLimitMessage({ propSchema: node, limit, direction: "min" }) };
    }
    case "maximum":
    case "exclusiveMaximum": {
      return { path: base, kind: "range", message: numberLimitMessage({ propSchema: node, limit, direction: "max" }) };
    }
    case "minLength": {
      return limit <= 1
        ? { path: base, kind: "required", message: emptyFieldMessage({ label, propSchema: node }) }
        : { path: base, kind: "range", message: lengthMessage({ limit, direction: "min" }) };
    }
    case "maxLength": {
      return { path: base, kind: "range", message: lengthMessage({ limit, direction: "max" }) };
    }
    case "minItems": {
      return { path: base, kind: "range", message: listLimitMessage({ label, propSchema: node, limit, direction: "min" }) };
    }
    case "maxItems": {
      return { path: base, kind: "range", message: listLimitMessage({ label, propSchema: node, limit, direction: "max" }) };
    }
    case "format": {
      return { path: base, kind: "format", message: formatMessage({ format: String(params.format) }) };
    }
    case "pattern": {
      return { path: base, kind: "format", message: formatMessage({ format: "pattern" }) };
    }
    case "enum":
    case "const": {
      return { path: base, kind: "other", message: "Choose one of the options." };
    }
    case "type": {
      return wrongTypeProblem({ path: base, type: String(params.type) });
    }
    case "additionalProperties":
    case "anyOf":
    case "oneOf":
    case "if": {
      // Stale extra keys are dropped on save; union errors repeat a branch error.
      return undefined;
    }
    default: {
      return { path: base, kind: "other", message: "This value does not fit here." };
    }
  }
}

const UNION_BRANCH = /^(.*?\/(?:oneOf|anyOf)\/)(\d+)\//;

/**
 * Keep only the errors of the union branch a value belongs to. The validator
 * reports every branch, so a value of one kind would also be told to fill the
 * fields of the others. A branch whose fixed key (`const`) does not match is
 * not the value's branch, unless none matches.
 */
export function errorsOfChosenBranch(errors: readonly ErrorObject[]): ErrorObject[] {
  const unions = new Map<string, { all: Set<string>; other: Set<string> }>();
  for (const error of errors) {
    const match = UNION_BRANCH.exec(error.schemaPath);
    if (!match) continue;
    const union = unions.get(match[1]) ?? { all: new Set<string>(), other: new Set<string>() };
    union.all.add(match[2]);
    if (error.keyword === "const") union.other.add(match[2]);
    unions.set(match[1], union);
  }
  return errors.filter((error) => {
    const match = UNION_BRANCH.exec(error.schemaPath);
    const union = match ? unions.get(match[1]) : undefined;
    if (!match || !union) return true;
    return union.other.size === union.all.size || !union.other.has(match[2]);
  });
}

/** The parts of a zod issue the messages use. A server sends them as JSON. */
export interface IssueLike {
  message: string;
  code?: string;
  origin?: string;
  format?: string;
  expected?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  /** Absent on a server's issue. */
  input?: unknown;
}

/** zod's own sentences. Anything else was written by the author of the schema and stays. */
const VALIDATOR_TEXT = /^(?:Too (?:small|big)|Invalid |Unrecognized key|Required$|Expected )/;

/** One zod issue (of the form's schema, or sent by the server) in people's words. */
export function problemFromIssue({
  schema,
  path,
  issue,
}: {
  schema: JsonSchema;
  path: string;
  issue: IssueLike;
}): FieldProblem {
  const node = nodeAt({ schema, path });
  const label = labelAt({ schema, path });
  const own = VALIDATOR_TEXT.test(issue.message) ? undefined : issue.message;
  const { code, origin } = issue;
  const isNumber = origin === "number" || origin === "int";
  if (code === "invalid_type") {
    const missing = "input" in issue ? issue.input === undefined : /received undefined/.test(issue.message);
    if (missing || issue.message === "Required") {
      return { path, kind: "required", message: own ?? emptyFieldMessage({ label, propSchema: node }) };
    }
    const wrong = wrongTypeProblem({ path, type: issue.expected ?? "" });
    return own ? { ...wrong, message: own } : wrong;
  }
  if (code === "too_small" || code === "too_big") {
    const direction = code === "too_small" ? "min" : "max";
    const limit = Number(direction === "min" ? issue.minimum : issue.maximum);
    if (origin === "string" && direction === "min" && limit <= 1) {
      return { path, kind: "required", message: own ?? emptyFieldMessage({ label, propSchema: node }) };
    }
    const text = isNumber
      ? numberLimitMessage({ propSchema: node, limit, direction })
      : origin === "string"
        ? lengthMessage({ limit, direction })
        : origin === "array" || origin === "set"
          ? listLimitMessage({ label, propSchema: node, limit, direction })
          : undefined;
    return { path, kind: "range", message: own ?? text ?? "This value does not fit here." };
  }
  if (code === "invalid_format") {
    return { path, kind: "format", message: own ?? formatMessage({ format: issue.format ?? "" }) };
  }
  if (code === "invalid_value") {
    return { path, kind: "other", message: own ?? "Choose one of the options." };
  }
  if (code === "unrecognized_keys") {
    return { path, kind: "other", message: "This has settings that do not exist (any more)." };
  }
  // Only an author writes the text of a `custom` issue.
  if (code === "custom") return { path, kind: "format", message: issue.message };
  return { path, kind: "other", message: own ?? "This value does not fit here." };
}

/**
 * A problem as one line away from its field (a save bar, an error summary).
 * A message that names its field stands alone ("Enter a bot token"); any other
 * gets its place: "Step 2, URL: enter a full URL".
 */
export function problemSentence({
  schema,
  path,
  message,
}: {
  schema: JsonSchema;
  path: string;
  message: string;
}): string {
  const places = path
    .split(".")
    .map((_, index, all) => all.slice(0, index + 1))
    .map((segments) => describePath({ path: segments, propSchema: schema as JsonSchemaProperty }));
  const own = labelAt({ schema, path });
  const named = message.toLowerCase().includes(own.toLowerCase());
  // The message names the field itself, so the place is what is around it.
  const place = named ? places.at(-2) : places.at(-1);
  if (place) return issueText({ place, message });
  const oneSentence = !/[.!?]\s/.test(message);
  return oneSentence ? message.replace(/\.$/, "") : message;
}
