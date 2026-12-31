/**
 * The viewer's filter bar: a query starting with `$` is a JSONPath (the same
 * jsonpath-plus dialect the rule engine uses, so what matches here is exactly
 * what a rule would extract); anything else is a plain text search.
 */
import { extractErrorMessage, queryJsonPath } from "@checkstack/common";
import { countNodes, isContainer, type TreeRow } from "./tree.logic";

/**
 * Nodes (root included) at which a value is big enough to need the filter
 * bar. Below it every field is in view at a glance, and an empty "Filter:
 * $.data.items[*].id" box over five numbers is noise.
 */
export const FILTER_MIN_NODES = 16;

/**
 * Offer the filter bar only for a LARGE or NESTED value: at least
 * {@link FILTER_MIN_NODES} nodes, or a non-empty container inside a
 * container (a list of objects, an object of objects). A flat handful of
 * fields never gets one.
 */
export function shouldOfferFilter({ value }: { value: unknown }): boolean {
  if (!isContainer(value) || typeof value !== "object" || value === null) return false;
  if (countNodes({ value, cap: FILTER_MIN_NODES }) >= FILTER_MIN_NODES) return true;
  return Object.values(value).some(
    (child) => isContainer(child) && typeof child === "object" && child !== null && Object.keys(child).length > 0,
  );
}

export type FilterResult =
  | { kind: "none" }
  | { kind: "jsonPath"; paths: string[]; error?: string }
  | { kind: "text"; needle: string };

/** Interpret a filter query against a parsed value. */
export function runFilter({
  query,
  value,
  hasTree,
}: {
  query: string;
  value: unknown;
  hasTree: boolean;
}): FilterResult {
  const trimmed = query.trim();
  if (trimmed === "") return { kind: "none" };
  if (trimmed.startsWith("$") && hasTree) {
    try {
      return {
        kind: "jsonPath",
        paths: queryJsonPath({ path: trimmed, json: value }).map((match) => match.path),
      };
    } catch (error) {
      return {
        kind: "jsonPath",
        paths: [],
        error: extractErrorMessage(error),
      };
    }
  }
  return { kind: "text", needle: trimmed.toLowerCase() };
}

/** Human summary: "matches 3 values", "invalid JSONPath: ...", "4 matches". */
export function filterSummary({
  filter,
  textMatches,
}: {
  filter: FilterResult;
  textMatches?: number;
}): string | undefined {
  if (filter.kind === "none") return undefined;
  if (filter.kind === "jsonPath") {
    if (filter.error) return `Invalid JSONPath: ${filter.error}`;
    const count = filter.paths.length;
    return `This path matches ${count} value${count === 1 ? "" : "s"}`;
  }
  const count = textMatches ?? 0;
  return `${count} match${count === 1 ? "" : "es"}`;
}

/** Row indexes whose key or scalar value contains the needle. */
export function textMatchRows({
  rows,
  needle,
}: {
  rows: ReadonlyArray<TreeRow>;
  needle: string;
}): number[] {
  const out: number[] = [];
  for (const [index, row] of rows.entries()) {
    const key = row.key === undefined ? "" : String(row.key).toLowerCase();
    const value =
      row.value !== null && typeof row.value === "object"
        ? ""
        : String(row.value).toLowerCase();
    if (key.includes(needle) || value.includes(needle)) out.push(index);
  }
  return out;
}

/** Line indexes containing the needle (Pretty / Raw / streams). */
export function textMatchLines({
  lines,
  needle,
}: {
  lines: ReadonlyArray<string>;
  needle: string;
}): number[] {
  const out: number[] = [];
  for (const [index, line] of lines.entries()) {
    if (line.toLowerCase().includes(needle)) out.push(index);
  }
  return out;
}

/** Step through matches: Enter = next, Shift+Enter = previous (wrapping). */
export function stepMatch({
  matches,
  current,
  backwards,
}: {
  matches: ReadonlyArray<number>;
  current: number;
  backwards: boolean;
}): number {
  if (matches.length === 0) return -1;
  if (current < 0) return backwards ? matches.length - 1 : 0;
  return backwards
    ? (current - 1 + matches.length) % matches.length
    : (current + 1) % matches.length;
}
