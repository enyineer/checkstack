import {
  NumericOperators,
  StringOperators,
  BooleanOperators,
  ArrayOperators,
  DynamicOperators,
} from "@checkstack/backend-api";
import {
  assertablePathsOf,
  assertionFieldProblem,
  JSONPATH_FIELD_SUFFIX,
  type CollectorConfigEntry,
} from "@checkstack/healthcheck-common";

/**
 * Validate the `field`/`operator` of every collector assertion against the
 * collector's RESULT schema and the canonical operator vocabulary.
 *
 * WHY this exists: `CollectorAssertionSchema` types `field` and `operator` as
 * free-form `z.string()`, and `validateConfiguration` does not check them, so a
 * model that guesses (e.g. `field: "status", operator: "eq"` instead of
 * `field: "statusCode", operator: "equals"`) produces a config that saves but
 * renders as EMPTY dropdowns in the editor (the values are not in the options
 * derived from the result schema + operator set). This validator rejects such
 * assertions at propose/update time with a precise, self-correcting error that
 * lists the assertable fields and valid operators, so the model fixes it.
 *
 * The operator vocabulary is the SAME canonical set the runtime evaluator and
 * the editor's AssertionBuilder use (`@checkstack/backend-api` assertion enums).
 * The fields are the collector's assertable paths (`assertablePathsOf`): a
 * result field, or a JSONPath below a declared JSON root (e.g. HTTP `body`).
 *
 * Runs in `validateConfiguration` (so the editor, the AI propose dry run and
 * the GitOps health-check kind all apply it) and in `healthcheck.propose`.
 */

/** A structured validation issue, mirroring `validateConfiguration` errors. */
export interface AssertionIssue {
  path: Array<string | number>;
  message: string;
}

/** Every valid operator across all field types (for the "unknown operator" check). */
const ALL_OPERATORS: ReadonlySet<string> = new Set<string>([
  ...NumericOperators.options,
  ...StringOperators.options,
  ...BooleanOperators.options,
  ...ArrayOperators.options,
  ...DynamicOperators.options,
]);

/** Operators valid for a given JSON Schema `type` (boolean is value-less). */
const OPERATORS_BY_JSON_TYPE: Record<string, readonly string[]> = {
  number: NumericOperators.options,
  integer: NumericOperators.options,
  string: StringOperators.options,
  boolean: BooleanOperators.options,
  array: ArrayOperators.options,
};

const DYNAMIC_OPERATORS: ReadonlySet<string> = new Set<string>(
  DynamicOperators.options,
);

/** Sorted, comma-joined operator list for an error message. */
function listOperators(operators: ReadonlySet<string> | readonly string[]): string {
  return [...operators].toSorted().join(", ");
}

/**
 * Validate every assertion on every collector. `resultSchemasById` maps a
 * collector id to its result JSON Schema (from the collector DTO registry).
 * Returns one issue per problem; an empty array means all assertions are valid.
 */
export function validateCollectorAssertions({
  collectors,
  resultSchemasById,
}: {
  collectors: CollectorConfigEntry[] | undefined;
  resultSchemasById: ReadonlyMap<string, Record<string, unknown>>;
}): AssertionIssue[] {
  const issues: AssertionIssue[] = [];
  if (!collectors) return issues;

  for (const [collectorIndex, entry] of collectors.entries()) {
    const assertions = entry.assertions;
    if (!assertions?.length) continue;

    const resultSchema = resultSchemasById.get(entry.collectorId);
    const paths = assertablePathsOf(resultSchema);
    // Unknown result schema: the fields cannot be checked (operators still are).
    const knowsFields = paths.fields.length > 0;

    for (const [assertionIndex, assertion] of assertions.entries()) {
      const at: Array<string | number> = [
        "collectors",
        collectorIndex,
        "assertions",
        assertionIndex,
      ];
      const isJsonPath =
        (typeof assertion.jsonPath === "string" && assertion.jsonPath.length > 0) ||
        assertion.field.endsWith(JSONPATH_FIELD_SUFFIX);

      // Every assertion's operator must be a known operator.
      if (!ALL_OPERATORS.has(assertion.operator)) {
        issues.push({
          path: [...at, "operator"],
          message: `Unknown operator "${assertion.operator}". Valid operators: ${listOperators(ALL_OPERATORS)}.`,
        });
        continue;
      }

      // The field must be an assertable path: a result field, or a JSON root
      // for a JSONPath assertion (any JSONPath below that root is allowed).
      if (knowsFields) {
        const problem = assertionFieldProblem({
          field: assertion.field,
          isJsonPath,
          paths,
          collectorId: entry.collectorId,
        });
        if (problem) {
          issues.push({ path: [...at, "field"], message: problem });
          continue;
        }
      }

      // JSONPath assertions compare an extracted value: the dynamic operators.
      if (isJsonPath) {
        if (!DYNAMIC_OPERATORS.has(assertion.operator)) {
          issues.push({
            path: [...at, "operator"],
            message: `Operator "${assertion.operator}" is not valid for a JSONPath assertion. Valid: ${listOperators(DYNAMIC_OPERATORS)}.`,
          });
        }
        continue;
      }

      // The operator must be valid for the field's JSON type.
      const jsonType = paths.fields.find((f) => f.path === assertion.field)?.type;
      const allowed = jsonType ? OPERATORS_BY_JSON_TYPE[jsonType] : undefined;
      if (allowed && !allowed.includes(assertion.operator)) {
        issues.push({
          path: [...at, "operator"],
          message: `Operator "${assertion.operator}" is not valid for ${jsonType} field "${assertion.field}". Valid: ${allowed.join(", ")}.`,
        });
      }
    }
  }

  return issues;
}
