import type { ErrorObject, ValidateFunction } from "ajv";
import type { z } from "zod";
import {
  formatDuration,
  isUnchangedStoredValue,
  storedDurationToMs,
  type FieldDurationHint,
} from "@checkstack/common";

import type { JsonSchema, JsonSchemaProperty } from "./types";
import { fieldLabel, isFieldHiddenByCondition } from "./utils";
import { secretAtPath, withKeptSecretsOptional } from "./storedSecrets.logic";
import type { FieldErrorMap } from "./validation.logic";
import { getAjv } from "./ajv-loader";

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
}

/** @perCopy a cache of compiled schemas. */
const compiled = new WeakMap<object, ValidateFunction | null>();

function compile(schema: JsonSchema): ValidateFunction | null {
  const cached = compiled.get(schema);
  if (cached !== undefined) return cached;
  // Ajv loads lazily (see ajv-loader.ts); not ready yet means "not compiled",
  // and is deliberately NOT cached so the next call compiles.
  const ajv = getAjv();
  if (!ajv) return null;
  let fn: ValidateFunction | null = null;
  try {
    // Zod emits a draft 2020-12 `$schema`; validate the content, not the dialect.
    const { $schema: _dialect, ...rest } = schema as JsonSchema & { $schema?: string };
    fn = ajv.compile(rest);
  } catch {
    fn = null;
  }
  compiled.set(schema, fn);
  return fn;
}

/** The property node at a dotted path (through object properties and array items). */
function nodeAt(schema: JsonSchema, path: string): JsonSchemaProperty | undefined {
  let node: JsonSchemaProperty | undefined = schema as JsonSchemaProperty;
  for (const segment of path.split(".")) {
    if (!node) return undefined;
    node = node.type === "array" ? node.items : node.properties?.[segment];
  }
  return node;
}

function labelAt(schema: JsonSchema, path: string): string {
  const key = path.split(".").at(-1) ?? path;
  const node = nodeAt(schema, path);
  return node ? fieldLabel({ key, propSchema: node }) : key;
}

function durationHint(node: JsonSchemaProperty | undefined): FieldDurationHint | undefined {
  const hint = node?.["x-duration"];
  return typeof hint === "object" ? hint : undefined;
}

function boundMessage({
  node,
  limit,
  direction,
}: {
  node: JsonSchemaProperty | undefined;
  limit: number;
  direction: "min" | "max";
}): string {
  const hint = durationHint(node);
  const word = direction === "min" ? "at least" : "at most";
  if (hint && hint.storedAs !== "object") {
    const ms = storedDurationToMs({ value: limit, storedAs: hint.storedAs });
    if (ms !== undefined) return `Must be ${word} ${formatDuration({ ms })}.`;
  }
  const unit = node?.["x-unit"];
  return `Must be ${word} ${limit}${unit ? (unit === "%" ? "%" : ` ${unit}`) : ""}.`;
}

function formatMessage(format: string): string {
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
      return "Enter a valid id.";
    }
    default: {
      return `Enter a valid ${format}.`;
    }
  }
}

function toPath(instancePath: string): string {
  return instancePath
    .split("/")
    .filter(Boolean)
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
    .join(".");
}

function problemFromAjv(schema: JsonSchema, error: ErrorObject): FieldProblem | undefined {
  const base = toPath(error.instancePath);
  const params = error.params as Record<string, unknown>;
  if (error.keyword === "required") {
    const missing = String(params.missingProperty);
    const path = base ? `${base}.${missing}` : missing;
    return { path, kind: "required", message: `${labelAt(schema, path)} is required.` };
  }
  if (!base) return undefined;
  const node = nodeAt(schema, base);
  switch (error.keyword) {
    case "minimum":
    case "exclusiveMinimum": {
      return { path: base, kind: "range", message: boundMessage({ node, limit: Number(params.limit), direction: "min" }) };
    }
    case "maximum":
    case "exclusiveMaximum": {
      return { path: base, kind: "range", message: boundMessage({ node, limit: Number(params.limit), direction: "max" }) };
    }
    case "minLength": {
      const limit = Number(params.limit);
      return limit <= 1
        ? { path: base, kind: "required", message: `${labelAt(schema, base)} is required.` }
        : { path: base, kind: "range", message: `Must be at least ${limit} characters.` };
    }
    case "maxLength": {
      return { path: base, kind: "range", message: `Must be at most ${String(params.limit)} characters.` };
    }
    case "minItems": {
      return { path: base, kind: "range", message: `Pick at least ${String(params.limit)}.` };
    }
    case "maxItems": {
      return { path: base, kind: "range", message: `Pick at most ${String(params.limit)}.` };
    }
    case "format": {
      return { path: base, kind: "format", message: formatMessage(String(params.format)) };
    }
    case "pattern": {
      return { path: base, kind: "format", message: "Use the expected format." };
    }
    case "enum":
    case "const": {
      return { path: base, kind: "other", message: "Pick one of the options." };
    }
    case "type": {
      const type = String(params.type);
      if (type === "integer") return { path: base, kind: "format", message: "Enter a whole number." };
      if (type === "number") return { path: base, kind: "format", message: "Enter a number." };
      return { path: base, kind: "other", message: "Enter a valid value." };
    }
    case "additionalProperties":
    case "anyOf":
    case "oneOf":
    case "if": {
      // Stale extra keys are dropped on save; union errors repeat a branch error.
      return undefined;
    }
    default: {
      return { path: base, kind: "other", message: error.message ?? "Enter a valid value." };
    }
  }
}

/** Remove `undefined` and empty-string leaves so "not filled" reads as missing. */
function prune(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => prune(item));
  if (typeof value !== "object" || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined || entry === "") continue;
    out[key] = prune(entry);
  }
  return out;
}

/** `hooks.0.token` -> `hooks.*.token` */
const anyItem = (path: string) => path.replaceAll(/\.\d+(?=\.|$)/g, ".*");

/**
 * Validate a form value against its JSON Schema (every bound, format and
 * required field), returning problems with people-readable messages. The
 * FIRST problem per path wins. Fields hidden by `x-hidden-when` / `x-hidden`
 * and keep-existing secrets are never reported. Neither is a range or format
 * problem of a field that still holds its `stored` value: a limit applies to
 * new values, and the server accepts the unchanged one.
 */
export function validateAgainstJsonSchema({
  schema,
  value,
  stored,
  keepExistingSecretFields = [],
}: {
  schema: JsonSchema;
  value: Record<string, unknown>;
  /** The saved value being edited; leave out for a new config. */
  stored?: Record<string, unknown>;
  keepExistingSecretFields?: readonly string[];
}): FieldProblem[] {
  const validate = compile(
    withKeptSecretsOptional({ schema, stored: keepExistingSecretFields }),
  );
  if (!validate) return [];
  validate(prune(value));
  const problems: FieldProblem[] = [];
  for (const error of validate.errors ?? []) {
    const problem = problemFromAjv(schema, error);
    if (!problem) continue;
    if (
      (problem.kind === "range" || problem.kind === "format") &&
      isUnchangedStoredValue({ data: value, stored, path: problem.path.split(".") })
    ) {
      continue;
    }
    problems.push(problem);
  }
  // A page validates against the paths it LOADED, while a list item may have
  // moved since. Which item keeps its secret is the form's (and the server's)
  // call, so any item of that list counts here.
  const keep = new Set(keepExistingSecretFields.map((path) => anyItem(path)));
  return filterProblems({
    schema,
    value,
    problems,
    isKept: (path) => keep.has(anyItem(path)),
  });
}

/**
 * Validate a form value with the form's zod schema (all refinements and
 * cross-field rules), worded like {@link validateAgainstJsonSchema}.
 */
export function validateWithZod({
  schema,
  jsonSchema,
  value,
  keepExistingSecretFields = [],
}: {
  schema: z.ZodType;
  jsonSchema: JsonSchema;
  value: Record<string, unknown>;
  keepExistingSecretFields?: readonly string[];
}): FieldProblem[] {
  const result = schema.safeParse(prune(value));
  if (result.success) return [];
  const problems: FieldProblem[] = [];
  for (const issue of result.error.issues) {
    const path = issue.path.map(String).join(".");
    if (!path) continue;
    const node = nodeAt(jsonSchema, path);
    const label = labelAt(jsonSchema, path);
    const code = issue.code;
    if (code === "invalid_type" && issue.input === undefined) {
      problems.push({ path, kind: "required", message: `${label} is required.` });
    } else if (code === "too_small" && issue.origin === "string" && Number(issue.minimum) <= 1) {
      problems.push({ path, kind: "required", message: `${label} is required.` });
    } else if (code === "too_small" && (issue.origin === "number" || issue.origin === "int")) {
      problems.push({ path, kind: "range", message: customOr(issue.message, boundMessage({ node, limit: Number(issue.minimum), direction: "min" })) });
    } else if (code === "too_big" && (issue.origin === "number" || issue.origin === "int")) {
      problems.push({ path, kind: "range", message: customOr(issue.message, boundMessage({ node, limit: Number(issue.maximum), direction: "max" })) });
    } else switch (code) {
 case "invalid_format": {
      problems.push({ path, kind: "format", message: formatMessage(String(issue.format)) });
    
 break;
 }
 case "invalid_value": {
      problems.push({ path, kind: "other", message: "Pick one of the options." });
    
 break;
 }
 case "custom": {
      problems.push({ path, kind: "format", message: issue.message });
    
 break;
 }
 default: {
      problems.push({ path, kind: "other", message: issue.message });
    }
 }
  }
  const keep = new Set(keepExistingSecretFields);
  return filterProblems({
    schema: jsonSchema,
    value,
    problems,
    isKept: (path) => keep.has(path),
  });
}

/** Zod's default messages start with "Too small" / "Too big"; keep an author's own. */
function customOr(message: string, fallback: string): string {
  return /^(Too small|Too big|Invalid)/.test(message) ? fallback : message;
}

function filterProblems({
  schema,
  value,
  problems,
  isKept,
}: {
  schema: JsonSchema;
  value: Record<string, unknown>;
  problems: FieldProblem[];
  /** Whether a stored secret is kept at this path, so it may stay blank. */
  isKept: (path: string) => boolean;
}): FieldProblem[] {
  const seen = new Set<string>();
  const out: FieldProblem[] = [];
  for (const problem of problems) {
    if (seen.has(problem.path)) continue;
    const root = problem.path.split(".")[0];
    const node = schema.properties?.[root];
    if (node?.["x-hidden"]) continue;
    const hiddenWhen = node?.["x-hidden-when"];
    if (hiddenWhen && isFieldHiddenByCondition(hiddenWhen, value)) continue;
    if (
      problem.kind === "required" &&
      isKept(problem.path) &&
      secretAtPath({ schema, value, path: problem.path }) !== undefined
    ) {
      continue;
    }
    seen.add(problem.path);
    out.push(problem);
  }
  return out;
}

/**
 * Which problems a form SHOWS: before the first submit only format problems
 * of fields the person has left (blurred); after a submit every problem, live.
 */
export function visibleProblems({
  problems,
  submitted,
  blurred,
}: {
  problems: readonly FieldProblem[];
  submitted: boolean;
  blurred: ReadonlySet<string>;
}): FieldErrorMap {
  const out: FieldErrorMap = {};
  for (const problem of problems) {
    const root = problem.path.split(".")[0];
    const show = submitted || (problem.kind === "format" && (blurred.has(root) || blurred.has(problem.path)));
    if (show && out[problem.path] === undefined) out[problem.path] = problem.message;
  }
  return out;
}
