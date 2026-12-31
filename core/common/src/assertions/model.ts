/**
 * Assertion model v2: the rules a health check grades a collector result with.
 *
 * Stored per collector entry as an ARRAY of items. The array itself is the
 * top-level "All of" group: every item must hold. An item is either a RULE or a
 * GROUP ("All of" / "Any of" / "None of", one nesting level, whose members are
 * rules). A legacy v1 assertion list (a flat array of `{ field, operator, value }`)
 * therefore already reads as a v2 set: each entry is a top-level rule with the
 * defaults below (required, severity unhealthy).
 *
 * Severity lives on top-level rules and on groups: when the item fails, the run
 * is marked with that severity. The run verdict is the worst failing severity
 * (`unhealthy` beats `degraded`), or a transport failure when the probe itself
 * could not complete.
 */
import { z } from "zod";
import { countLabel } from "../count-label";
import { stableHash } from "../stable-hash";

// ============================================================================
// OPERATORS
// ============================================================================

/** Operators that take no expected value. */
export const VALUELESS_OPERATORS = [
  "exists",
  "notExists",
  "isNull",
  "isNotNull",
  "isEmpty",
  "isNotEmpty",
  "isTrue",
  "isFalse",
] as const;

/** Ordering operators: the actual value must be a number. */
export const NUMERIC_OPERATORS = [
  "lessThan",
  "lessThanOrEqual",
  "greaterThan",
  "greaterThanOrEqual",
] as const;

/** Text operators: the actual value must be text (or a scalar in `any` mode). */
export const TEXT_OPERATORS = [
  "contains",
  "notContains",
  "startsWith",
  "endsWith",
  "matches",
  "notMatches",
] as const;

/** List operators: the actual value must be a list. */
export const LIST_OPERATORS = [
  "includes",
  "notIncludes",
  "lengthEquals",
  "lengthGreaterThan",
  "lengthLessThan",
] as const;

export const RULE_OPERATORS = [
  "equals",
  "notEquals",
  ...NUMERIC_OPERATORS,
  ...TEXT_OPERATORS,
  ...LIST_OPERATORS,
  ...VALUELESS_OPERATORS,
] as const;

export const RuleOperatorSchema = z.enum(RULE_OPERATORS);
export type RuleOperator = z.infer<typeof RuleOperatorSchema>;

/** Operators whose pattern value is a regular expression. */
export const PATTERN_OPERATORS: ReadonlySet<RuleOperator> = new Set([
  "matches",
  "notMatches",
]);

/** Operators whose expected value is a length (a non-negative integer). */
export const LENGTH_OPERATORS: ReadonlySet<RuleOperator> = new Set([
  "lengthEquals",
  "lengthGreaterThan",
  "lengthLessThan",
]);

const valueless: ReadonlySet<string> = new Set(VALUELESS_OPERATORS);
const numeric: ReadonlySet<string> = new Set(NUMERIC_OPERATORS);
const text: ReadonlySet<string> = new Set(TEXT_OPERATORS);
const list: ReadonlySet<string> = new Set(LIST_OPERATORS);

export function isValuelessOperator(op: RuleOperator): boolean {
  return valueless.has(op);
}
export function isNumericOperator(op: RuleOperator): boolean {
  return numeric.has(op);
}
export function isTextOperator(op: RuleOperator): boolean {
  return text.has(op);
}
export function isListOperator(op: RuleOperator): boolean {
  return list.has(op);
}

/**
 * Worded operator phrases, used in failure messages and the rule editor
 * ("Response time should be less than 500 ms"). Negation lives here, never in
 * a separate invert toggle.
 */
export const OPERATOR_PHRASES: Record<RuleOperator, string> = {
  equals: "be",
  notEquals: "not be",
  lessThan: "be less than",
  lessThanOrEqual: "be at most",
  greaterThan: "be greater than",
  greaterThanOrEqual: "be at least",
  contains: "contain",
  notContains: "not contain",
  startsWith: "start with",
  endsWith: "end with",
  matches: "match the pattern",
  notMatches: "not match the pattern",
  includes: "include",
  notIncludes: "not include",
  lengthEquals: "have this many items:",
  lengthGreaterThan: "have more items than",
  lengthLessThan: "have fewer items than",
  exists: "exist",
  notExists: "not exist",
  isNull: "be null",
  isNotNull: "not be null",
  isEmpty: "be empty",
  isNotEmpty: "not be empty",
  isTrue: "be true",
  isFalse: "be false",
};

/** Short operator labels for pickers ("is", "is not", "contains", ...). */
export const OPERATOR_LABELS: Record<RuleOperator, string> = {
  equals: "is",
  notEquals: "is not",
  lessThan: "is less than",
  lessThanOrEqual: "is at most",
  greaterThan: "is greater than",
  greaterThanOrEqual: "is at least",
  contains: "contains",
  notContains: "does not contain",
  startsWith: "starts with",
  endsWith: "ends with",
  matches: "matches pattern",
  notMatches: "does not match pattern",
  includes: "includes",
  notIncludes: "does not include",
  lengthEquals: "has length",
  lengthGreaterThan: "has more items than",
  lengthLessThan: "has fewer items than",
  exists: "exists",
  notExists: "does not exist",
  isNull: "is null",
  isNotNull: "is not null",
  isEmpty: "is empty",
  isNotEmpty: "is not empty",
  isTrue: "is true",
  isFalse: "is false",
};

// ============================================================================
// RULE / GROUP SCHEMAS
// ============================================================================

/** What a failing rule or group does to the run. */
export const RuleSeveritySchema = z
  .enum(["unhealthy", "degraded"])
  .describe(
    "What a failure of this rule or group does to the run: unhealthy (default) or degraded.",
  );
export type RuleSeverity = z.infer<typeof RuleSeveritySchema>;

/**
 * The type the expected value is compared as. `any` compares leniently (a
 * number equals its numeric text) but never coerces non-numbers into numbers;
 * a concrete type demands the actual value has exactly that JSON type.
 */
export const RuleExpectedTypeSchema = z
  .enum(["any", "string", "number", "boolean"])
  .describe(
    "Type to compare as: string, number, boolean, or any (lenient: 200 equals \"200\"). A value of another type fails the rule.",
  );
export type RuleExpectedType = z.infer<typeof RuleExpectedTypeSchema>;

/**
 * How a rule treats several values (a JSONPath that can match many values, or
 * a list field): every value must hold, at least one, none, or one by index.
 */
export const RuleMatchModeSchema = z
  .enum(["every", "any", "none", "index"])
  .describe(
    "For a path that can match several values (e.g. $.items[*].status) or a list: every, any, none, or index (with `index`).",
  );
export type RuleMatchMode = z.infer<typeof RuleMatchModeSchema>;

/** Group modes: All of / Any of / None of. */
export const GroupModeSchema = z
  .enum(["all", "any", "none"])
  .describe("all: every rule must hold. any: at least one. none: no rule may hold.");
export type GroupMode = z.infer<typeof GroupModeSchema>;

export const RULE_ID_MAX = 64;
export const MAX_RULES_PER_SET = 100;
export const MAX_RULES_PER_GROUP = 50;

/*
 * Limits of a rule the API takes and returns. 0.x stored rules without limits:
 * those are read with the `Stored*` schemas below, run as they are, and are cut
 * by `rulesForApi` when a check leaves the server.
 */
export const RULE_FIELD_MAX = 200;
export const RULE_JSON_PATH_MAX = 500;
export const RULE_VALUE_MAX = 2000;
export const RULE_UNREADABLE_MAX = 500;

/** A stored expected value. */
export const RuleValueSchema = z.union([
  z.string().max(RULE_VALUE_MAX),
  z.number(),
  z.boolean(),
  z.null(),
]);
export type RuleValue = z.infer<typeof RuleValueSchema>;

/** Rule fields shared by top-level rules and group members. */
const ruleShape = {
  id: z
    .string()
    .min(1)
    .max(RULE_ID_MAX)
    .describe(
      "Stable rule id. Keep it when editing so the rule's history continues; omit for a new rule (one is assigned).",
    ),
  field: z
    .string()
    .min(1)
    .max(RULE_FIELD_MAX)
    .describe("Result field the rule reads, e.g. statusCode or body."),
  jsonPath: z
    .string()
    .max(RULE_JSON_PATH_MAX)
    .optional()
    .describe("JSONPath into a JSON field (e.g. a response body), e.g. $.status."),
  operator: RuleOperatorSchema.describe(
    "Worded comparison: equals (is), notEquals (is not), lessThan, contains, notContains, matches, exists, notExists, isNull, ...",
  ),
  value: RuleValueSchema.optional().describe(
    "Expected value. Omit for operators without one (exists, isTrue, isEmpty, ...).",
  ),
  expectedType: RuleExpectedTypeSchema.default("any"),
  match: RuleMatchModeSchema.optional(),
  index: z
    .number()
    .int()
    .min(0)
    .max(100_000)
    .optional()
    .describe("Item index for match: index."),
  optional: z
    .boolean()
    .default(false)
    .describe(
      "Optional rule: when the field is not present the rule is skipped instead of failing.",
    ),
  legacyComparison: z
    .boolean()
    .optional()
    .describe(
      "Set by the upgrade on a rule written before 1.0: it keeps comparing as it did (a missing or null field counts as empty, a list is compared as a whole). Leave it out for a new rule.",
    ),
  unreadable: z
    .string()
    .max(RULE_UNREADABLE_MAX)
    .optional()
    .describe(
      "Set by the server on a stored rule it cannot return as it is: what is wrong with it. Send all rules of the item back unchanged to keep what is stored; to change any of them, correct or remove this rule first. Leave it out when writing a rule.",
    ),
};

/** A rule inside a group: the group's severity applies. */
export const GroupMemberRuleSchema = z.object(ruleShape);
export type GroupMemberRule = z.infer<typeof GroupMemberRuleSchema>;

/** A top-level rule (carries its own severity). */
export const AssertionRuleSchema = z.object({
  ...ruleShape,
  severity: RuleSeveritySchema.default("unhealthy"),
});
export type AssertionRule = z.infer<typeof AssertionRuleSchema>;

/** A group of rules: All of / Any of / None of. */
export const AssertionGroupSchema = z.object({
  kind: z.literal("group"),
  id: z.string().min(1).max(RULE_ID_MAX).describe("Stable group id."),
  mode: GroupModeSchema,
  label: z.string().max(200).optional().describe("Optional name shown in results."),
  severity: RuleSeveritySchema.default("unhealthy"),
  rules: z.array(GroupMemberRuleSchema).min(1).max(MAX_RULES_PER_GROUP),
});
export type AssertionGroup = z.infer<typeof AssertionGroupSchema>;

/** One top-level item. Groups are discriminated by `kind: "group"`. */
export const AssertionItemSchema = z.union([
  AssertionGroupSchema,
  AssertionRuleSchema,
]);
export type AssertionItem = z.infer<typeof AssertionItemSchema>;

/** A stored assertion set (top level = All of). */
export const AssertionSetSchema = z
  .array(AssertionItemSchema)
  .max(MAX_RULES_PER_SET)
  .describe(
    "Rules the collector result must satisfy (all must hold). An item is a rule or a group { kind: group, mode: all|any|none, rules }.",
  );
export type AssertionSet = z.infer<typeof AssertionSetSchema>;

export function isAssertionGroup(item: AssertionItem): item is AssertionGroup {
  return "kind" in item && item.kind === "group";
}

// ============================================================================
// INPUT FORM (ids optional) + normalization
// ============================================================================

/**
 * A rule as authored: the id and every defaulted field are optional
 * (assigned / filled on normalize). Its parsed type keeps them optional, so a
 * legacy `{ field, operator, value }` literal is a valid authored rule.
 */
export const AssertionRuleInputSchema = AssertionRuleSchema.extend({
  id: ruleShape.id.optional(),
  expectedType: RuleExpectedTypeSchema.optional(),
  optional: z.boolean().optional(),
  severity: RuleSeveritySchema.optional(),
});
export const GroupMemberRuleInputSchema = GroupMemberRuleSchema.extend({
  id: ruleShape.id.optional(),
  expectedType: RuleExpectedTypeSchema.optional(),
  optional: z.boolean().optional(),
});
export const AssertionGroupInputSchema = AssertionGroupSchema.extend({
  id: ruleShape.id.optional(),
  severity: RuleSeveritySchema.optional(),
  rules: z.array(GroupMemberRuleInputSchema).min(1).max(MAX_RULES_PER_GROUP),
});

/**
 * An authored assertion set: ids and defaults optional. Accepts a legacy flat
 * list too (each entry is a top-level rule). Use
 * {@link normalizeAssertionSet} to obtain the stored form.
 */
export const AssertionSetInputSchema = z
  .array(z.union([AssertionGroupInputSchema, AssertionRuleInputSchema]))
  .max(MAX_RULES_PER_SET)
  .describe(AssertionSetSchema.description ?? "");

/** The parts of a rule that have no limit when it is read from storage. */
const storedTextShape = {
  field: z.string(),
  jsonPath: z.string().optional(),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  unreadable: z.string().optional(),
};

const StoredRuleSchema = AssertionRuleInputSchema.extend(storedTextShape);

/**
 * An authored set without the limits on text and on the number of rules. For
 * rules that do not cross the API: what 0.x stored, and Git manifests, which may
 * still hold such a rule. `validateAssertionSet` applies the limits to every
 * rule that is not kept from before 1.0.
 */
export const StoredAssertionSetSchema = z
  .array(
    z.union([
      AssertionGroupInputSchema.extend({
        rules: z
          .array(GroupMemberRuleInputSchema.extend(storedTextShape))
          .min(1)
          .max(MAX_RULES_PER_GROUP),
      }),
      StoredRuleSchema,
    ]),
  )
  .describe(AssertionSetSchema.description ?? "");

/** Internal: the stored form with defaults FILLED (ids still optional). */
const DefaultedSetSchema = z.array(
  z.union([
    AssertionGroupSchema.extend({
      id: ruleShape.id.optional(),
      rules: z
        .array(
          GroupMemberRuleSchema.extend({ ...storedTextShape, id: ruleShape.id.optional() }),
        )
        .min(1)
        .max(MAX_RULES_PER_GROUP),
    }),
    AssertionRuleSchema.extend({ ...storedTextShape, id: ruleShape.id.optional() }),
  ]),
);
export type AssertionSetInput = z.input<typeof AssertionSetInputSchema>;

/**
 * Deterministic id for a rule or group authored without one: derived from its
 * position and content, so re-applying the same manifest (GitOps) yields the
 * same id instead of a new one each sync.
 */
export function deriveRuleId({
  position,
  content,
}: {
  position: string;
  content: unknown;
}): string {
  return `r${stableHash({ text: `${position}|${JSON.stringify(content)}` })}`;
}

/**
 * Parse an authored set (or a legacy flat list) into the stored form: defaults
 * filled, every rule and group carrying a unique id. Ids that collide are
 * re-derived so ids stay unique within the set.
 */
export function normalizeAssertionSet(input: unknown): AssertionSet {
  // Defaults are filled BEFORE ids are derived, so an id never depends on
  // whether a default was written out.
  const parsed = DefaultedSetSchema.parse(input ?? []);
  const used = new Set<string>();
  const claim = ({
    id,
    position,
    content,
  }: {
    id: string | undefined;
    position: string;
    content: unknown;
  }): string => {
    let candidate = id ?? deriveRuleId({ position, content });
    let salt = 0;
    while (used.has(candidate)) {
      salt += 1;
      candidate = deriveRuleId({ position: `${position}#${salt}`, content });
    }
    used.add(candidate);
    return candidate;
  };

  type ParsedItem = (typeof parsed)[number];
  type ParsedGroup = Extract<ParsedItem, { kind: "group" }>;
  const isGroupInput = (item: ParsedItem): item is ParsedGroup =>
    "kind" in item && item.kind === "group";
  return parsed.map((item, index): AssertionItem => {
    if (isGroupInput(item)) {
      const { id, rules, ...rest } = item;
      const group: AssertionGroup = {
        ...rest,
        id: claim({ id, position: `g${index}`, content: rest }),
        rules: rules.map((rule, memberIndex): GroupMemberRule => {
          const { id: ruleId, ...ruleRest } = rule;
          return {
            ...ruleRest,
            id: claim({
              id: ruleId,
              position: `g${index}.${memberIndex}`,
              content: ruleRest,
            }),
          };
        }),
      };
      return group;
    }
    const { id, ...rest } = item;
    const rule: AssertionRule = {
      ...rest,
      id: claim({ id, position: `${index}`, content: rest }),
    };
    return rule;
  });
}

type AuthoredItem = z.infer<typeof AssertionSetInputSchema>[number];

/** The parts of a stored rule beside its field, operator and value. */
const OPTIONAL_RULE_KEYS = [
  "id",
  "jsonPath",
  "expectedType",
  "match",
  "index",
  "optional",
  "severity",
  "legacyComparison",
  "unreadable",
] as const;

/**
 * Read a stored rule that does not fit the schema. 0.x accepted any value and
 * any operator. A value that is no scalar becomes its text, which is what 0.x
 * compared; a rule whose operator does not exist stays visible and reports an
 * error, so the check never passes because a rule was left out.
 */
function readBrokenRule(stored: unknown): AuthoredItem {
  const source = z.record(z.string(), z.unknown()).catch({}).parse(stored);
  const kept: Record<string, unknown> = {};
  for (const key of OPTIONAL_RULE_KEYS) {
    const part = StoredRuleSchema.shape[key].safeParse(source[key]);
    if (part.success && part.data !== undefined) kept[key] = part.data;
  }
  const value = StoredRuleSchema.shape.value.safeParse(source.value);
  const operator = RuleOperatorSchema.safeParse(source.operator);
  let unreadable: string | undefined;
  if ("kind" in source) unreadable = "this group cannot be read; remove it and add its rules again";
  else if (!operator.success) {
    unreadable = `${JSON.stringify(source.operator) ?? "nothing"} is not a comparison; choose one or remove the rule`;
  }
  return StoredRuleSchema.parse({
    ...kept,
    field: typeof source.field === "string" ? source.field : "",
    operator: operator.success ? operator.data : "exists",
    ...(value.success ? { value: value.data } : { value: String(source.value) }),
    ...(unreadable ? { unreadable } : {}),
  });
}

/**
 * A stored set in the authored form, item by item: what fits the schema is
 * returned as it is, anything else through {@link readBrokenRule}. Every read
 * of a stored check goes through here, so one odd rule never makes a check, or
 * the list it is in, unreadable.
 */
export function readStoredRules(stored: unknown): AuthoredItem[] {
  if (!Array.isArray(stored)) return [];
  return stored.map((entry: unknown) => {
    const parsed = StoredAssertionSetSchema.element.safeParse(entry);
    return parsed.success ? parsed.data : readBrokenRule(entry);
  });
}

/**
 * Leniently read a stored set (see {@link readStoredRules}) with ids and
 * defaults filled. Pair with {@link normalizeAssertionSet} on every write path.
 */
export function readAssertionSet(stored: unknown): AssertionSet {
  return normalizeAssertionSet(readStoredRules(stored));
}

/** Stands in for the field of a returned rule that has none. */
const NO_FIELD = "(none)";

/** A stored rule within the limits of the API: a rule beyond one is cut and marked. */
function ruleForApi<R extends z.infer<typeof GroupMemberRuleInputSchema>>(rule: R): R {
  const problems: string[] = [];
  const cut = ({ what, text, max }: { what: string; text: string; max: number }): string => {
    if (text.length <= max) return text;
    problems.push(
      `${what} has ${countLabel({ count: text.length, singular: "character" })} and is shown cut (the most is ${max})`,
    );
    return text.slice(0, max);
  };
  if (rule.unreadable) problems.push(rule.unreadable);
  if (rule.field === "") problems.push("it names no field; choose one or remove the rule");
  const field = rule.field === "" ? NO_FIELD : cut({ what: "its field", text: rule.field, max: RULE_FIELD_MAX });
  const jsonPath =
    rule.jsonPath && cut({ what: "its JSONPath", text: rule.jsonPath, max: RULE_JSON_PATH_MAX });
  const value =
    typeof rule.value === "string"
      ? cut({ what: "its expected value", text: rule.value, max: RULE_VALUE_MAX })
      : rule.value;
  if (problems.length === 0) return rule;
  return {
    ...rule,
    field,
    ...(jsonPath === undefined ? {} : { jsonPath }),
    ...(value === undefined ? {} : { value }),
    unreadable: problems.join("; ").slice(0, RULE_UNREADABLE_MAX),
  };
}

/**
 * Stored rules as the API returns them. The contract limits texts and the
 * number of rules; what 0.x stored beyond that is cut and marked `unreadable`,
 * so it is neither hidden nor able to make a check unreadable. For answers only:
 * a run grades with the full rules ({@link readAssertionSet}).
 */
export function rulesForApi(stored: unknown): AuthoredItem[] {
  const rules = readStoredRules(stored).map((item): AuthoredItem =>
    "kind" in item ? { ...item, rules: item.rules.map((rule) => ruleForApi(rule)) } : ruleForApi(item),
  );
  if (rules.length <= MAX_RULES_PER_SET) return rules;
  const shown = rules.slice(0, MAX_RULES_PER_SET - 1);
  const missing = countLabel({ count: rules.length - shown.length, singular: "more rule" });
  return [
    ...shown,
    {
      id: "rules-not-shown",
      field: NO_FIELD,
      operator: "exists",
      unreadable: `${missing} stored here and not shown (the most is ${MAX_RULES_PER_SET}); changing or removing this entry deletes them`,
    },
  ];
}

function hasUnreadableRule(items: ReadonlyArray<AuthoredItem>): boolean {
  return items.some((item) =>
    "kind" in item ? item.rules.some((rule) => rule.unreadable) : item.unreadable,
  );
}

/** Text to compare two sets by: the normalized form writes keys and defaults the same way every time. */
function textOf(rules: unknown): string {
  return JSON.stringify(readAssertionSet(rules));
}

/**
 * The stored rules a save leaves alone although the API cannot return them in
 * full: `incoming` is what {@link rulesForApi} answered (or the stored rules
 * themselves), unchanged. Undefined for every other set, which has to be valid.
 */
export function keptStoredRules({
  incoming,
  stored,
}: {
  incoming: unknown;
  stored: unknown;
}): AuthoredItem[] | undefined {
  const full = readStoredRules(stored);
  const returned = rulesForApi(full);
  if (!hasUnreadableRule(returned)) return undefined;
  const text = textOf(incoming);
  return text === textOf(returned) || text === textOf(full) ? full : undefined;
}

/** Every rule of a set, flattened (group members included), with its group. */
export function flattenAssertionSet(set: AssertionSet): Array<{
  rule: GroupMemberRule & { severity?: RuleSeverity };
  group?: AssertionGroup;
}> {
  const out: Array<{
    rule: GroupMemberRule & { severity?: RuleSeverity };
    group?: AssertionGroup;
  }> = [];
  for (const item of set) {
    if (isAssertionGroup(item)) {
      for (const rule of item.rules) out.push({ rule, group: item });
    } else {
      out.push({ rule: item });
    }
  }
  return out;
}
