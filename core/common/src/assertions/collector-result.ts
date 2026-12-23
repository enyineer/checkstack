import { declaredId, type DeclaringPlugin } from "../qualified-id";
/**
 * `defineCollectorResult`: one declaration per collector of what its result
 * looks like to a user. It names the fields a rule may read (labels, units,
 * kinds), the default rules a new check starts with, and optionally which
 * result viewer renders it. The rule editor, the result viewer's value picks,
 * `healthcheck.propose`'s dry run, GitOps rule validation and the failure
 * messages all read this one declaration.
 *
 * The assertable map is typed from the result schema: a key that is not a
 * result field, or a kind that does not fit the field's type, is a compile
 * error.
 */
import { z } from "zod";
import {
  AssertionRuleInputSchema,
  type AssertionSet,
  AssertionSetSchema,
  flattenAssertionSet,
  normalizeAssertionSet,
  LIST_OPERATORS,
  NUMERIC_OPERATORS,
  RULE_OPERATORS,
  TEXT_OPERATORS,
  type RuleOperator,
} from "./model";
import { checkJsonPathSyntax } from "./json-path";

/** How a field is presented and which operators/values fit it. */
export const AssertableKindSchema = z.enum([
  "number",
  "duration",
  "bytes",
  "percent",
  "string",
  "enum",
  "boolean",
  "json",
  "list",
]);
export type AssertableKind = z.infer<typeof AssertableKindSchema>;

/** Kinds that fit a value of type `V`. */
export type AssertableKindFor<V> = [NonNullable<V>] extends [number]
  ? "number" | "duration" | "bytes" | "percent" | "enum"
  : [NonNullable<V>] extends [boolean]
    ? "boolean"
    : [NonNullable<V>] extends [string]
      ? "string" | "enum" | "json" | "duration"
      : [NonNullable<V>] extends [readonly unknown[]]
        ? "list" | "json"
        : "json";

/** One assertable field, as declared. */
export interface AssertableField<K extends AssertableKind = AssertableKind> {
  /** Sentence-case label, e.g. "Response time". */
  label: string;
  /**
   * REQUIRED. The short failure phrase for a rule on this field, said as a
   * predicate that follows the item's name in a problem story: "stopped
   * receiving samples", "returned an unexpected status code". Lower-case, no
   * trailing period, never the bare label. A field a rule can target but that
   * has no phrase does not compile.
   */
  symptom: string;
  kind: K;
  /** Display unit, e.g. "ms", "bytes", "%". */
  unit?: string;
  description?: string;
  /** Labels for enum values ("SERVING" -> "Serving"). */
  enumLabels?: Record<string, string>;
}

/** Serializable assertable field (served to the editor and agents). */
export const AssertableFieldDtoSchema = z.object({
  field: z.string(),
  label: z.string(),
  symptom: z.string().min(1),
  kind: AssertableKindSchema,
  unit: z.string().optional(),
  description: z.string().optional(),
  enumLabels: z.record(z.string(), z.string()).optional(),
});
export type AssertableFieldDto = z.infer<typeof AssertableFieldDtoSchema>;

/** Assertable declarations keyed by result field, typed from the result. */
export type AssertableMap<T> = {
  [P in keyof T & string]?: AssertableField<AssertableKindFor<T[P]>>;
};

/**
 * A branded result viewer kind. `TNeeds` is the result shape the viewer reads,
 * so a collector can only pick a viewer its result satisfies.
 */
export interface ResultViewerKind<TNeeds = unknown> {
  readonly id: string;
  /** Phantom: the result shape this viewer reads. */
  readonly __needs?: (value: TNeeds) => void;
}

/** Create a branded result viewer kind. */
export function defineResultViewerKind<TNeeds = unknown>({
  plugin,
  id,
}: {
  plugin: DeclaringPlugin;
  id: string;
}): ResultViewerKind<TNeeds> {
  return { id: declaredId({ plugin, id, what: "defineResultViewerKind" }) };
}

/**
 * The keys a declared assertable map names, i.e. the fields a rule may read.
 * `K` of a contract, so a default rule (or a {@link CollectorResultContract.rule})
 * on a field that is not declared assertable does not compile.
 */
export type AssertableKeys<A> = {
  [P in keyof A & string]-?: undefined extends A[P] ? never : P;
}[keyof A & string];

/** A rule input on one of the declared assertable fields `K`. */
export type AssertableRule<K extends string> = Omit<
  z.input<typeof AssertionRuleInputSchema>,
  "field"
> & { field: K };

/** A default rule: a rule input whose field is a declared assertable field. */
export type DefaultRule<K extends string> = AssertableRule<K>;

/**
 * The assertable keys assumed when a contract's `K` is not given: the result
 * keys, or any string for an erased result (`unknown`, as registries store it).
 */
export type DefaultAssertableKeys<T> = unknown extends T ? string : keyof T & string;

/**
 * The assertable field names of a contract (`AssertableFieldOf<typeof c>`).
 *
 * @public Types the fields a check may assert on, from a collector's result contract.
 */
export type AssertableFieldOf<C> =
  C extends CollectorResultContract<unknown, infer K> ? K : never;

/**
 * The operators that make sense for a field kind, in menu order. The editor's
 * operator menu, the AI capability schema and save-time validation hints all
 * read this one table.
 */
export function operatorsForKind(kind: AssertableKind): RuleOperator[] {
  const presence: RuleOperator[] = ["exists", "notExists", "isNull", "isNotNull"];
  switch (kind) {
    case "number":
    case "duration":
    case "bytes":
    case "percent": {
      return ["equals", "notEquals", ...NUMERIC_OPERATORS, ...presence];
    }
    case "string": {
      return ["equals", "notEquals", ...TEXT_OPERATORS, "isEmpty", "isNotEmpty", ...presence];
    }
    case "enum": {
      return ["equals", "notEquals", ...presence];
    }
    case "boolean": {
      return ["isTrue", "isFalse", "equals", ...presence];
    }
    case "list": {
      return [...LIST_OPERATORS, "isEmpty", "isNotEmpty", ...presence];
    }
    case "json": {
      return [...RULE_OPERATORS];
    }
  }
}

/** The erased, serializable form a registry stores and the frontend reads. */
export interface CollectorResultContractDto {
  assertable: AssertableFieldDto[];
  viewer?: string;
  defaults: AssertionSet;
}

export const CollectorResultContractDtoSchema = z.object({
  assertable: z.array(AssertableFieldDtoSchema),
  viewer: z.string().optional(),
  defaults: AssertionSetSchema,
});

/**
 * The typed declaration a collector carries. `K` is the set of fields the
 * contract EXPLICITLY declares assertable (a subset of the result keys);
 * a result field left out of `assertable` is not a rule target.
 */
export interface CollectorResultContract<
  T = Record<string, unknown>,
  K extends string = DefaultAssertableKeys<T>,
> {
  readonly schema: z.ZodType<T>;
  readonly assertable: AssertableMap<T>;
  /** The declared assertable fields, in declaration order. */
  readonly assertableFields: ReadonlyArray<K>;
  readonly viewer?: ResultViewerKind<never>;
  readonly defaults: AssertionSet;
  /** Serializable view (labels, kinds, viewer id, default rules). */
  toDto(): CollectorResultContractDto;
  /** Label + unit of a field, for failure messages. */
  describeField(field: string): { label: string; unit?: string } | undefined;
  /**
   * Author a rule against this contract where the field is statically known
   * (tests, seeded checks, code-defined defaults): a field that is not
   * declared assertable is a compile error. Identity at run time.
   */
  rule(rule: AssertableRule<K>): AssertableRule<K>;
}

/**
 * Declare a collector's result contract.
 *
 * @example
 * ```ts
 * export const requestResult = defineCollectorResult({
 *   schema: z.object({
 *     statusCode: z.number(),
 *     responseTimeMs: z.number(),
 *     body: z.string(),
 *   }),
 *   assertable: {
 *     statusCode: { label: "Status code", symptom: "returned an unexpected status code", kind: "number" },
 *     responseTimeMs: { label: "Response time", symptom: "responded slowly", kind: "duration", unit: "ms" },
 *     body: { label: "Response body", symptom: "returned an unexpected body", kind: "json" },
 *   },
 *   defaults: [{ field: "statusCode", operator: "lessThan", value: 400, expectedType: "number" }],
 * });
 * ```
 */
export function defineCollectorResult<
  T,
  const A extends AssertableMap<T>,
  TNeeds = T,
>(def: {
  schema: z.ZodType<T>;
  /** Exactly the declared fields: a key that is not a result field is rejected. */
  assertable: A & { [P in Exclude<keyof A, keyof T>]: never };
  viewer?: ResultViewerKind<TNeeds> & ([T] extends [TNeeds] ? unknown : never);
  defaults?: ReadonlyArray<DefaultRule<AssertableKeys<A>>>;
}): CollectorResultContract<T, AssertableKeys<A>> {
  const defaults = normalizeAssertionSet(def.defaults ?? []);
  const assertable = def.assertable;
  const entries = Object.entries(assertable) as Array<
    [string, AssertableField | undefined]
  >;
  const dto: CollectorResultContractDto = {
    assertable: entries.flatMap(([field, value]) =>
      value
        ? [
            {
              field,
              label: value.label,
              symptom: value.symptom,
              kind: value.kind,
              ...(value.unit ? { unit: value.unit } : {}),
              ...(value.description ? { description: value.description } : {}),
              ...(value.enumLabels ? { enumLabels: value.enumLabels } : {}),
            },
          ]
        : [],
    ),
    ...(def.viewer ? { viewer: def.viewer.id } : {}),
    defaults,
  };
  const assertableFields = dto.assertable.map(
    (entry) => entry.field,
  ) as Array<AssertableKeys<A>>;
  return {
    schema: def.schema,
    assertable,
    assertableFields,
    ...(def.viewer ? { viewer: def.viewer as ResultViewerKind<never> } : {}),
    defaults,
    toDto: () => dto,
    describeField: (field) => {
      const entry = (assertable as Record<string, AssertableField | undefined>)[
        field
      ];
      return entry ? { label: entry.label, unit: entry.unit } : undefined;
    },
    rule: (rule) => rule,
  };
}

/** One problem with a contract (runtime sweep, for erased registries). */
export interface ContractIssue {
  field: string;
  message: string;
}

/** The top-level keys of a zod object schema (unwrapping optional/default). */
function objectKeysOf(schema: z.ZodType): string[] | undefined {
  let current: z.ZodType = schema;
  for (let i = 0; i < 5; i++) {
    if (current instanceof z.ZodObject) return Object.keys(current.shape);
    if (
      current instanceof z.ZodOptional ||
      current instanceof z.ZodNullable ||
      current instanceof z.ZodDefault
    ) {
      current = current.unwrap() as z.ZodType;
      continue;
    }
    if (current instanceof z.ZodPipe) {
      current = current.in as z.ZodType;
      continue;
    }
    return undefined;
  }
  return undefined;
}

/**
 * Runtime sweep of a contract: every assertable path and every default rule's
 * field exists in the result schema, default JSONPaths parse, defaults only
 * read declared fields. The compile-time types catch this for literal
 * declarations; the sweep covers the erased registry form.
 */
export function auditCollectorResultContract(
  contract: CollectorResultContract<unknown, string>,
): ContractIssue[] {
  const issues: ContractIssue[] = [];
  const keys = objectKeysOf(contract.schema);
  if (!keys) {
    return [{ field: "", message: "the result schema is not an object" }];
  }
  const declared = new Set<string>();
  for (const entry of contract.toDto().assertable) {
    declared.add(entry.field);
    if (!keys.includes(entry.field)) {
      issues.push({
        field: entry.field,
        message: `assertable field "${entry.field}" is not in the result schema`,
      });
    }
  }
  for (const { rule } of flattenAssertionSet(contract.defaults)) {
    {
      if (!declared.has(rule.field)) {
        issues.push({
          field: rule.field,
          message: `default rule reads "${rule.field}", which is not declared assertable`,
        });
      }
      if (rule.jsonPath) {
        const problem = checkJsonPathSyntax(rule.jsonPath);
        if (problem) issues.push({ field: rule.field, message: problem });
      }
    }
  }
  return issues;
}
