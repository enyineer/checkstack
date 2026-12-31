import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import {
  flattenAssertionSet,
  normalizeAssertionSet,
  readAssertionSet,
  rulesForApi,
  type GroupMemberRule,
} from "@checkstack/common";
import type {
  CollectorConfigEntry,
  HealthCheckConfiguration,
} from "@checkstack/healthcheck-common";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import {
  keptRulesOf,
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

interface RuleIdentityParts {
  field: string;
  jsonPath?: string;
  operator: string;
  value?: unknown;
}

/** What makes two rules the same rule, whoever wrote them down. */
function ruleIdentity({ field, jsonPath, operator, value }: RuleIdentityParts): string {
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

type AuthoredItem = NonNullable<EntryWithAssertions["assertions"]>[number];
/** Both name the same field, path and comparison; the expected value may differ. */
function sameComparison(a: RuleIdentityParts, b: RuleIdentityParts): boolean {
  return ruleIdentity({ ...a, value: undefined }) === ruleIdentity({ ...b, value: undefined });
}

/**
 * A check as the API answers with it: rules stored beyond today's limits are
 * cut and marked (`rulesForApi`). For answers only; everything inside the
 * server works on the full rules.
 */
export function configurationForApi(
  configuration: HealthCheckConfiguration,
): HealthCheckConfiguration {
  return {
    ...configuration,
    collectors: configuration.collectors?.map((entry) =>
      entry.assertions === undefined
        ? entry
        : { ...entry, assertions: rulesForApi(entry.assertions) },
    ),
  };
}

/**
 * Decide which incoming rules compare as 0.x did. That is a property of a
 * STORED rule, never something a writer can ask for: `legacyComparison` skips
 * the checks a new rule has to pass.
 *
 * - A rule that says `legacyComparison` keeps it only when the stored check
 *   holds that rule.
 * - A Git manifest or an API script from before the upgrade still says
 *   `{ field, operator, value }`. When the stored check holds that very rule
 *   with `legacyComparison`, it is the same rule and keeps its id and result.
 * - Any other rule is a new rule.
 *
 * Rules the API had to cut and that come back unchanged are the stored rules:
 * the item gets those, in full, so renaming a check never shortens them.
 */
export function carryLegacyRules<T extends EntryWithAssertions>({
  collectors,
  stored,
}: {
  collectors: ReadonlyArray<T> | undefined;
  stored: ReadonlyArray<EntryWithAssertions> | null | undefined;
}): T[] | undefined {
  if (!collectors) return undefined;
  const legacyByCollector = new Map<string, GroupMemberRule[]>();
  for (const entry of stored ?? []) {
    for (const { rule } of flattenAssertionSet(readAssertionSet(entry.assertions))) {
      if (!rule.legacyComparison) continue;
      const rules = legacyByCollector.get(entry.collectorId) ?? [];
      rules.push(rule);
      legacyByCollector.set(entry.collectorId, rules);
    }
  }
  return collectors.map((entry) => {
    if (!Array.isArray(entry.assertions)) return entry;
    const kept = keptRulesOf({ entry, stored });
    if (kept) return { ...entry, assertions: kept };
    const legacy = legacyByCollector.get(entry.collectorId) ?? [];
    const storedAs = (rule: RuleIdentityParts) =>
      legacy.find((known) => ruleIdentity(known) === ruleIdentity(rule));
    const checkFlag = <R extends RuleIdentityParts & { id?: string; legacyComparison?: boolean }>(
      rule: R,
    ): R => {
      if (rule.legacyComparison === undefined) return rule;
      // Editing only the expected value keeps the rule, and how it compares.
      const known =
        storedAs(rule) ?? legacy.find(({ id }) => id === rule.id);
      return known && sameComparison(known, rule) ? rule : { ...rule, legacyComparison: undefined };
    };
    return {
      ...entry,
      assertions: entry.assertions.map((item): AuthoredItem => {
        if ("kind" in item) return { ...item, rules: item.rules.map((rule) => checkFlag(rule)) };
        if (!Object.keys(item).every((key) => LEGACY_RULE_KEYS.has(key))) {
          return checkFlag(item);
        }
        const parsed = LegacyRuleSchema.safeParse(item);
        return (parsed.success && storedAs(parsed.data)) || item;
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
  stored,
  collectorRegistry,
}: {
  collectors: ReadonlyArray<EntryWithAssertions> | undefined;
  /** The stored check items, when validating an edit. */
  stored?: ReadonlyArray<EntryWithAssertions> | null;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): AssertionSetIssue[] {
  return validateCollectorAssertions({
    collectors,
    stored,
    contractsById: {
      get: (collectorId) =>
        collectorRegistry.getCollector(collectorId)?.collector.resultContract.toDto(),
    },
  });
}

/** Throw a BAD_REQUEST listing every rule issue (create/update paths). */
export function assertValidAssertionSets(args: {
  collectors: ReadonlyArray<EntryWithAssertions> | undefined;
  stored?: ReadonlyArray<EntryWithAssertions> | null;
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

/**
 * The collectors of a check that does not exist yet, ready to store: no rule
 * is a legacy rule, every rule is valid (else BAD_REQUEST), and every rule has
 * an id. Every path that inserts a check runs this.
 */
export function newCollectorEntries({
  collectors,
  collectorRegistry,
}: {
  collectors: CollectorConfigEntry[] | undefined;
  collectorRegistry: Pick<CollectorRegistry, "getCollector">;
}): CollectorConfigEntry[] | undefined {
  const entries = carryLegacyRules({ collectors, stored: undefined });
  assertValidAssertionSets({ collectors: entries, collectorRegistry });
  return normalizedEntries(entries);
}
