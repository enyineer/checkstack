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

/**
 * Work left for one or several queries. A short path can visit the same values
 * over and over (`$..*..*..*` on nested objects, `$[*,*][*,*]`), so what counts
 * is the work done, not how the path looks.
 */
export interface JsonPathBudget {
  steps: number;
}

/** Enough for `$..name` over megabytes of JSON; far below what stalls a process. */
const JSON_PATH_STEPS = 5_000_000;

export function createJsonPathBudget(): JsonPathBudget {
  return { steps: JSON_PATH_STEPS };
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
 * Run jsonpath-plus with a limit on its work. The library has no such limit and
 * no way to stop it, so its recursion (`_trace`) and its iteration over children
 * (`_walk`) are counted on this one instance.
 */
function runJsonPath({
  path,
  json,
  wrap,
  resultType,
  budget,
}: {
  path: string;
  json: JsonInput;
  wrap: boolean;
  resultType: "all" | "value";
  budget: JsonPathBudget;
}): unknown {
  const query = JSONPath({ path, json, wrap, eval: false, resultType, autostart: false });
  const spend = (steps: number) => {
    budget.steps -= steps;
    if (budget.steps < 0) {
      throw new Error(
        "this path reads too many values; make it more specific, for example with one .. instead of several",
      );
    }
  };
  const replaceMethod = (name: string, replace: (original: LibraryMethod) => LibraryMethod) => {
    const original: unknown = Reflect.get(query, name);
    if (!isLibraryMethod(original)) throw new TypeError(`jsonpath-plus has no ${name}`);
    Object.defineProperty(query, name, { value: replace(original) });
  };
  replaceMethod("_trace", (original) => (...args) => {
    const location = args[2];
    spend(1 + (Array.isArray(location) ? location.length : 0));
    const found = Reflect.apply(original, query, args);
    if (Array.isArray(found)) spend(found.length); // copied once per level
    return found;
  });
  replaceMethod("_walk", (original) => (value, visit) =>
    Reflect.apply(original, query, [
      value,
      (key: unknown) => {
        spend(1);
        if (isLibraryMethod(visit)) visit(key);
      },
    ]),
  );
  const result: unknown = query.evaluate({
    path,
    json,
    callback: undefined,
    otherTypeCallback: undefined,
  });
  return result;
}

type LibraryMethod = (...args: unknown[]) => unknown;

function isLibraryMethod(value: unknown): value is LibraryMethod {
  return typeof value === "function";
}

/**
 * jsonpath-plus answers nothing at all for a falsy document and reads into a
 * string as if it were an object. `$` is the document whatever it is, and no
 * deeper path matches inside a value that is not an object or array.
 */
function isLeafDocument(json: JsonInput): boolean {
  return json === null || typeof json !== "object";
}

/**
 * Evaluate a JSONPath against parsed JSON. Throws on a malformed path, a
 * blocked script/filter expression (eval is disabled) or a path that needs too
 * much work on this document.
 */
export function queryJsonPath({
  path,
  json,
  budget = createJsonPathBudget(),
}: {
  path: string;
  json: unknown;
  /** Pass one budget to several queries to limit them together. */
  budget?: JsonPathBudget;
}): JsonPathMatch[] {
  if (!isJsonInput(json)) return [];
  if (path === "$") return [{ path: "$", value: json }];
  const leaf = isLeafDocument(json);
  // An empty document still reports a malformed or blocked path.
  const raw = runJsonPath({
    path,
    json: leaf ? {} : json,
    wrap: true,
    resultType: "all",
    budget,
  });
  if (leaf) return [];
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
export function extractJsonPathValue({
  path,
  json,
  budget = createJsonPathBudget(),
}: {
  path: string;
  json: unknown;
  budget?: JsonPathBudget;
}): unknown {
  if (!isJsonInput(json)) return undefined;
  if (path === "$") return json;
  const leaf = isLeafDocument(json);
  const value = runJsonPath({
    path,
    json: leaf ? {} : json,
    wrap: false,
    resultType: "value",
    budget,
  });
  if (!leaf) return value;
  return isIndefiniteJsonPath(path) ? [] : undefined;
}
