/**
 * The ONE JSONPath dialect of the platform: jsonpath-plus with script/filter
 * evaluation disabled (`eval: false`). The assertion engine, the result viewer's
 * filter bar and the "this path matches N values" hint all go through here, so
 * what the viewer highlights is exactly what a rule extracts.
 */
import { extractErrorMessage } from "../error-utils";
import { JSONPath } from "jsonpath-plus";

/** One matched value with its canonical, readable path. */
export interface JsonPathMatch {
  /** Readable path of the match, e.g. `$.items[3].status`. */
  path: string;
  value: unknown;
}

type JsonInput = string | number | boolean | object | null;

function isJsonInput(value: unknown): value is JsonInput {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "object"
  );
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * Turn jsonpath-plus's bracket form (`$['items'][3]['status']`) into the
 * dotted form users write (`$.items[3].status`).
 */
export function prettifyJsonPath(bracketPath: string): string {
  const parts = JSONPath.toPathArray(bracketPath);
  let out = "$";
  for (const part of parts) {
    if (part === "$") continue;
    if (/^\d+$/.test(part)) out += `[${part}]`;
    else if (IDENTIFIER.test(part)) out += `.${part}`;
    else out += `[${JSON.stringify(part)}]`;
  }
  return out;
}

/** Build the readable path of a key under a parent path. */
export function childJsonPath({
  parent,
  key,
}: {
  parent: string;
  key: string | number;
}): string {
  if (typeof key === "number") return `${parent}[${key}]`;
  return IDENTIFIER.test(key)
    ? `${parent}.${key}`
    : `${parent}[${JSON.stringify(key)}]`;
}

/**
 * Whether a path can match more than one value (wildcard, recursive descent,
 * filter, slice or union). Such a path needs an explicit match mode
 * (every / any / none / index) on a rule.
 */
export function isIndefiniteJsonPath(path: string): boolean {
  if (path.includes("*") || path.includes("..")) return true;
  // Bracket selectors: filters `[?(...)]`, slices `[1:3]`, unions `[0,1]`.
  // Quoted keys may contain ':' or ',' themselves, so strip quoted text first.
  const unquoted = path.replaceAll(/'[^']*'|"[^"]*"/g, "''");
  let depth = 0;
  for (let i = 0; i < unquoted.length; i++) {
    const ch = unquoted[i];
    if (ch === "[") {
      depth += 1;
      if (unquoted.slice(i + 1).trimStart().startsWith("?")) return true;
    } else if (ch === "]") {
      depth = Math.max(0, depth - 1);
    } else if (depth > 0 && (ch === ":" || ch === ",")) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluate a JSONPath against parsed JSON. Throws on a malformed path or a
 * blocked script/filter expression (eval is disabled).
 */
export function queryJsonPath({
  path,
  json,
}: {
  path: string;
  json: unknown;
}): JsonPathMatch[] {
  if (!isJsonInput(json)) return [];
  const raw: unknown = JSONPath({
    path,
    json,
    wrap: true,
    eval: false,
    resultType: "all",
  });
  if (!Array.isArray(raw)) return [];
  const matches: JsonPathMatch[] = [];
  for (const entry of raw) {
    if (entry && typeof entry === "object" && "path" in entry) {
      const record = entry as { path: unknown; value: unknown };
      matches.push({
        path:
          typeof record.path === "string"
            ? prettifyJsonPath(record.path)
            : path,
        value: record.value,
      });
    }
  }
  return matches;
}

/** Validate a JSONPath without data: returns an error message or undefined. */
export function checkJsonPathSyntax(path: string): string | undefined {
  const trimmed = path.trim();
  if (trimmed === "") return "Enter a JSONPath, for example $.status";
  if (!trimmed.startsWith("$")) {
    return "A JSONPath starts with $, for example $.status";
  }
  try {
    JSONPath({ path: trimmed, json: {}, wrap: true, eval: false });
    return undefined;
  } catch (error) {
    return `Invalid JSONPath: ${extractErrorMessage(error)}`;
  }
}

/**
 * The value(s) of a path unwrapped: a definite path yields its value
 * (`undefined` when absent), a path that can match several yields a list.
 * Throws like {@link queryJsonPath}.
 */
export function extractJsonPathValue({ path, json }: { path: string; json: unknown }): unknown {
  if (!isJsonInput(json)) return undefined;
  const value: unknown = JSONPath({ path, json, wrap: false, eval: false });
  return value;
}
