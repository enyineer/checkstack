import type { ValidateFunction } from "ajv";
import type { z } from "zod";
import { isSecretClearSentinel } from "@checkstack/common";
import { isUnchangedStoredValue } from "@checkstack/common/host";

import type { JsonSchema } from "./types";
import { isFieldHiddenByCondition } from "./utils";
import { secretAtPath, withKeptSecretsOptional } from "./storedSecrets.logic";
import type { FieldErrorMap } from "./validation.logic";
import { getAjv } from "./ajv-loader";
import {
  errorsOfChosenBranch,
  problemFromAjv,
  problemFromIssue,
  type FieldProblem,
} from "./fieldMessages.logic";

export type { FieldProblem, FieldProblemKind } from "./fieldMessages.logic";

/** @perCopy a cache of compiled schemas. */
const compiled = new WeakMap<object, ValidateFunction | null>();

/** The validator of a schema, or null while Ajv is still loading (or cannot compile it). */
export function compileJsonSchema(schema: JsonSchema): ValidateFunction | null {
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

/** What was entered at a path (zod leaves the input out of its issues). */
function valueAt({ value, path }: { value: unknown; path: readonly PropertyKey[] }): unknown {
  let node = value;
  for (const segment of path) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<PropertyKey, unknown>)[segment];
  }
  return node;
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
  const validate = compileJsonSchema(
    withKeptSecretsOptional({ schema, stored: keepExistingSecretFields }),
  );
  if (!validate) return [];
  validate(prune(value));
  const problems: FieldProblem[] = [];
  for (const error of errorsOfChosenBranch(validate.errors ?? [])) {
    const problem = problemFromAjv({ schema, error });
    // A problem of the whole value has no field to stand at.
    if (!problem || problem.path === "") continue;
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
  const entered = prune(value);
  const result = schema.safeParse(entered);
  if (result.success) return [];
  const problems: FieldProblem[] = [];
  for (const issue of result.error.issues) {
    const path = issue.path.map(String).join(".");
    if (!path) continue;
    problems.push(problemFromIssue({ schema: jsonSchema, path, issue: { ...issue, input: valueAt({ value: entered, path: issue.path }) } }));
  }
  const keep = new Set(keepExistingSecretFields);
  return filterProblems({
    schema: jsonSchema,
    value,
    problems,
    isKept: (path) => keep.has(path),
  });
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
    // A stored secret that is being removed holds a marker, not a value.
    if (isSecretClearSentinel(valueAt({ value, path: problem.path.split(".") }))) continue;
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
