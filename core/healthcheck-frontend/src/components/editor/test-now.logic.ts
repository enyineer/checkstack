/**
 * Pure logic of the editor's Test now: which custom viewer each draft
 * collector entry uses, and turning a value picked in the result into a rule
 * on the right collector entry. See `test-now.logic.test.ts`.
 */
import {
  RuleValueSchema,
  type RuleOperator,
} from "@checkstack/common";
import type { CollectorDto } from "@checkstack/healthcheck-common";
import type { RuleInput } from "../assertion-builder.logic";

/** entry id -> viewer kind for the draft's collector entries. */
export function draftViewerKinds({
  entries,
  collectors,
}: {
  entries: ReadonlyArray<{ id: string; collectorId: string }>;
  collectors: ReadonlyArray<CollectorDto>;
}): Map<string, string> {
  const kinds = new Map<string, string>();
  for (const entry of entries) {
    const viewer = collectors.find((collector) => collector.id === entry.collectorId)?.result.viewer;
    if (viewer) kinds.set(entry.id, viewer);
  }
  return kinds;
}

/** Split `$.a.b[0]` into its first key and the JSONPath of the rest. */
function splitPath(path: string): { head: string; rest?: string } | undefined {
  const match = /^\$\.([A-Za-z_][\w-]*)((?:[.[].*)?)$/.exec(path) ?? /^\$\['([^']+)'\](.*)$/.exec(path);
  if (!match) return undefined;
  const rest = match[2] ?? "";
  return { head: match[1]!, ...(rest ? { rest: `$${rest}` } : {}) };
}

/**
 * The rule a pick adds. A pick in a collector's result section (id = entry
 * id) reads that field; a pick inside a captured body (`<entry>:<field>`)
 * becomes a JSONPath rule on that field. Undefined for a pick that is not on
 * a draft entry.
 */
export function ruleFromPick({
  pick,
  entryIds,
  ruleId,
}: {
  pick: { sectionId: string; path: string; value: unknown; suggestedOperator?: RuleOperator };
  entryIds: ReadonlyArray<string>;
  ruleId: string;
}): { entryId: string; rule: RuleInput } | undefined {
  const value = RuleValueSchema.safeParse(pick.value);
  const operator: RuleOperator = pick.suggestedOperator ?? "equals";
  const withValue = (rule: RuleInput): RuleInput =>
    value.success && (operator === "equals" || operator === "notEquals") ? { ...rule, value: value.data } : rule;

  const separator = pick.sectionId.indexOf(":");
  if (separator > 0) {
    const entryId = pick.sectionId.slice(0, separator);
    const field = pick.sectionId.slice(separator + 1);
    if (!entryIds.includes(entryId) || !field) return undefined;
    return {
      entryId,
      rule: withValue({ id: ruleId, field, jsonPath: pick.path === "$" ? "$" : pick.path, operator, severity: "unhealthy" }),
    };
  }

  if (!entryIds.includes(pick.sectionId)) return undefined;
  const split = splitPath(pick.path);
  if (!split) return undefined;
  return {
    entryId: pick.sectionId,
    rule: withValue({
      id: ruleId,
      field: split.head,
      ...(split.rest ? { jsonPath: split.rest } : {}),
      operator,
      severity: "unhealthy",
    }),
  };
}
