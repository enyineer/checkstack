import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import {
  isAssertionGroup,
  normalizeAssertionSet,
  readAssertionSet,
  type AssertionRule,
} from "@checkstack/common";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import {
  validateCollectorAssertions,
  type AssertionIssue,
  type EntryWithAssertions,
} from "./ai/assertion-validation";

/** A save-time problem with a collector's rules. */
export type AssertionSetIssue = AssertionIssue;

/**
 * Assign stable ids and defaults to every collector entry's rule set. Every
 * write path (editor, AI, GitOps) runs this so stored sets are always the
 * full v2 shape with ids the runs viewer and analytics key on.
 */
export function normalizeCollectorEntries<T extends EntryWithAssertions>(
  collectors: ReadonlyArray<T> | undefined,
): T[] | undefined {
  if (!collectors) return undefined;
  return collectors.map((entry) =>
    entry.assertions === undefined
      ? entry
      : { ...entry, assertions: normalizeAssertionSet(entry.assertions) },
  );
}

/** What makes two rules the same rule, whoever wrote them down. */
function ruleIdentity({
  field,
  jsonPath,
  operator,
  value,
}: {
  field: string;
  jsonPath?: string;
  operator: string;
  value?: unknown;
}): string {
  // 0.x wrote a JSONPath rule's field as `body.$`, and any value as text.
  return JSON.stringify([
    field.replace(/\.\$$/, ""),
    jsonPath?.trim() ?? "",
    operator,
    value === undefined ? null : String(value),
  ]);
}

/** The keys a rule written for 0.x can have. */
const LEGACY_RULE_KEYS = new Set(["field", "jsonPath", "operator", "value"]);

/**
 * Let a rule written for 0.x keep its comparison when it is sent again. A Git
 * manifest or an API script from before the upgrade still says
 * `{ field, operator, value }`; when the stored check holds that very rule with
 * `legacyComparison`, it is the same rule and keeps its id and its result. A
 * rule that uses any 1.0 key, or that is not stored, is a new rule.
 */
export function carryLegacyRules<T extends EntryWithAssertions>({
  collectors,
  stored,
}: {
  collectors: ReadonlyArray<T> | undefined;
  stored: ReadonlyArray<EntryWithAssertions> | null | undefined;
}): T[] | undefined {
  if (!collectors) return undefined;
  const legacyByCollector = new Map<string, Map<string, AssertionRule>>();
  for (const entry of stored ?? []) {
    for (const item of readAssertionSet(entry.assertions)) {
      if (isAssertionGroup(item) || !item.legacyComparison) continue;
      const rules = legacyByCollector.get(entry.collectorId) ?? new Map<string, AssertionRule>();
      rules.set(ruleIdentity(item), item);
      legacyByCollector.set(entry.collectorId, rules);
    }
  }
  if (legacyByCollector.size === 0) return [...collectors];
  return collectors.map((entry) => {
    const legacy = legacyByCollector.get(entry.collectorId);
    if (!legacy || !Array.isArray(entry.assertions)) return entry;
    return {
      ...entry,
      assertions: entry.assertions.map((rule) => {
        if (!Object.keys(rule).every((key) => LEGACY_RULE_KEYS.has(key))) return rule;
        const parsed = LegacyRuleSchema.safeParse(rule);
        return (parsed.success && legacy.get(ruleIdentity(parsed.data))) || rule;
      }),
    };
  });
}

const LegacyRuleSchema = z.object({
  field: z.string(),
  jsonPath: z.string().optional(),
  operator: z.string(),
  value: z.unknown().optional(),
});

/**
 * Validate every collector's rules against its result contract: the field
 * must be assertable, the JSONPath must parse, a pattern must compile and be
 * safe, values must fit the expected type. Returns every issue at once.
 */
export function collectAssertionSetIssues({
  collectors,
  collectorRegistry,
}: {
  collectors: ReadonlyArray<EntryWithAssertions> | undefined;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): AssertionSetIssue[] {
  return validateCollectorAssertions({
    collectors,
    contractsById: {
      get: (collectorId) =>
        collectorRegistry.getCollector(collectorId)?.collector.resultContract.toDto(),
    },
  });
}

/** Throw a BAD_REQUEST listing every rule issue (create/update paths). */
export function assertValidAssertionSets(args: {
  collectors: ReadonlyArray<EntryWithAssertions> | undefined;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): void {
  const issues = collectAssertionSetIssues(args);
  if (issues.length === 0) return;
  throw new ORPCError("BAD_REQUEST", {
    message: `Invalid rules: ${issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ")}`,
    data: { issues },
  });
}

/** Re-type normalized entries for storage. */
export function normalizedEntries(
  collectors: CollectorConfigEntry[] | undefined,
): CollectorConfigEntry[] | undefined {
  return normalizeCollectorEntries(collectors);
}
