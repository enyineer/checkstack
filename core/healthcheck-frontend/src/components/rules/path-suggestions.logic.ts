/**
 * JSONPath autocomplete "seen in last test": the paths present in the last
 * test's value of a JSON / list field, plus a `[*]` form for lists of
 * objects (`$.items[*].status`). Only a hint: the sample is one response, not
 * a schema. See `path-suggestions.logic.test.ts`.
 */
import { childJsonPath, formatValue } from "@checkstack/common";

export interface PathSuggestion {
  path: string;
  /** Short preview of the value seen there ("200", "[3 items]"). */
  preview: string;
}

const MAX_DEPTH = 8;
const MAX_ARRAY_ITEMS = 3;

/** Parse a field's sample value: JSON text is parsed, other values used as-is. */
export function sampleJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

function previewOf(value: unknown): string {
  if (Array.isArray(value)) return `[${value.length} item${value.length === 1 ? "" : "s"}]`;
  if (value !== null && typeof value === "object") {
    const count = Object.keys(value).length;
    return `{${count} key${count === 1 ? "" : "s"}}`;
  }
  return formatValue({ value, max: 40 });
}

/**
 * Every path in a sample value, breadth-first (shallow paths first), capped
 * at `limit`. Lists contribute their first items and a `[*]` wildcard path
 * whose children are the union of the first items' keys.
 */
export function suggestJsonPaths({
  value,
  limit = 200,
}: {
  value: unknown;
  limit?: number;
}): PathSuggestion[] {
  const json = sampleJson(value);
  if (json === undefined || json === null || typeof json !== "object") return [];
  const out: PathSuggestion[] = [];
  const seen = new Set<string>();
  const queue: Array<{ path: string; value: unknown; depth: number }> = [{ path: "$", value: json, depth: 0 }];
  const add = (path: string, child: unknown, depth: number) => {
    if (seen.has(path) || out.length >= limit) return;
    seen.add(path);
    out.push({ path, preview: previewOf(child) });
    if (depth < MAX_DEPTH && child !== null && typeof child === "object") queue.push({ path, value: child, depth });
  };
  while (queue.length > 0 && out.length < limit) {
    const { path, value: current, depth } = queue.shift()!;
    if (Array.isArray(current)) {
      const head = current.slice(0, MAX_ARRAY_ITEMS);
      if (head.some((item) => item !== null && typeof item === "object" && !Array.isArray(item))) {
        // `[*]` children: the union of the first items' keys.
        const merged: Record<string, unknown> = {};
        for (const item of head) {
          if (item !== null && typeof item === "object" && !Array.isArray(item)) {
            for (const [key, child] of Object.entries(item)) if (!(key in merged)) merged[key] = child;
          }
        }
        const wildcard = `${path}[*]`;
        if (!seen.has(wildcard) && out.length < limit) {
          seen.add(wildcard);
          out.push({ path: wildcard, preview: `each of ${current.length}` });
          queue.push({ path: wildcard, value: merged, depth: depth + 1 });
        }
      }
      for (const [index, item] of head.entries()) add(childJsonPath({ parent: path, key: index }), item, depth + 1);
      continue;
    }
    if (current !== null && typeof current === "object") {
      for (const [key, child] of Object.entries(current)) add(childJsonPath({ parent: path, key }), child, depth + 1);
    }
  }
  return out;
}

/**
 * Suggestions matching what was typed: paths that start with the query rank
 * first, then paths containing it (case-insensitive). The exact current path
 * is left out.
 */
export function filterPathSuggestions({
  suggestions,
  query,
  limit = 8,
}: {
  suggestions: ReadonlyArray<PathSuggestion>;
  query: string;
  limit?: number;
}): PathSuggestion[] {
  const needle = query.trim().toLowerCase();
  if (needle === "" || needle === "$") return suggestions.slice(0, limit);
  const prefix: PathSuggestion[] = [];
  const contains: PathSuggestion[] = [];
  for (const suggestion of suggestions) {
    const path = suggestion.path.toLowerCase();
    if (path === needle) continue;
    if (path.startsWith(needle)) prefix.push(suggestion);
    else if (path.includes(needle)) contains.push(suggestion);
  }
  return [...prefix, ...contains].slice(0, limit);
}
