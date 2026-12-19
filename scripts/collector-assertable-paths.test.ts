import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { toJsonSchemaWithChartMeta } from "../core/healthcheck-backend/src/schema-utils.ts";
import {
  auditCollectorResultContract,
  validateAssertionSet,
  type AssertableKind,
  type CollectorResultContract,
} from "../core/common/src/assertions/index.ts";

/**
 * Guard 7 (critic-3 section 5): every registered health-check collector
 * declares its assertable fields EXPLICITLY in its result contract
 * (`defineCollectorResult({ assertable })`, served by `getCollectors` as
 * `result.assertable`), and each declared field is one the run executor can
 * actually grade.
 *
 * The executor reads `result[field]` for a rule and parses a JSON field for a
 * JSONPath rule. So:
 *
 * - every collector declares at least one assertable field;
 * - every assertable field is a TOP-LEVEL result field and every default rule
 *   reads a declared field (`auditCollectorResultContract`);
 * - every declared kind fits the field's type in the served result schema
 *   (a `json` field is a string holding JSON or a structured value, a `list`
 *   an array, a numeric kind a number, ...);
 * - the default rules pass the same save-time validation (`validateAssertionSet`)
 *   the editor, `validateConfiguration`, `healthcheck.propose` and the GitOps
 *   `Healthcheck` kind run, so a new check never starts invalid.
 *
 * The compile-time half (a key that is not a result field, a kind that does
 * not fit, a default rule on an undeclared field) is pinned by the
 * `@ts-expect-error` tests in `core/common/src/assertions/validate.test.ts`.
 */

const ROOT = join(import.meta.dir, "..");

interface CollectorUnderTest {
  id: string;
  contract: CollectorResultContract<unknown, string>;
  resultSchema: Record<string, unknown>;
}

let collectors: CollectorUnderTest[] = [];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A result contract as `defineCollectorResult` builds it (erased registry form). */
function isContract(value: unknown): value is CollectorResultContract<unknown, string> {
  return (
    isRecord(value) &&
    value.schema instanceof z.ZodType &&
    typeof value.toDto === "function" &&
    typeof value.describeField === "function" &&
    Array.isArray(value.assertableFields)
  );
}

/** A registered collector: a definition with a versioned result schema and `execute`. */
function collectorOf(
  definition: unknown,
): { resultSchema: z.ZodType; contract: unknown } | undefined {
  if (!isRecord(definition) || typeof definition.execute !== "function") return undefined;
  const result = definition.result;
  if (!isRecord(result) || !("aggregatedResult" in definition)) return undefined;
  if (!(result.schema instanceof z.ZodType)) return undefined;
  return { resultSchema: result.schema, contract: definition.resultContract };
}

const missingContracts: string[] = [];

beforeAll(async () => {
  const captured = await captureRegistrations({ root: ROOT });
  collectors = captured.definitions.flatMap(({ pluginId, id, definition }) => {
    const found = collectorOf(definition);
    if (!found) return [];
    const qualified = `${pluginId}.${id}`;
    if (!isContract(found.contract)) {
      missingContracts.push(qualified);
      return [];
    }
    return [
      {
        id: qualified,
        contract: found.contract,
        resultSchema: toJsonSchemaWithChartMeta(found.resultSchema),
      },
    ];
  });
}, 120_000);

/** JSON Schema types (of the served result schema) each kind may sit on. */
const TYPES_BY_KIND: Record<AssertableKind, readonly string[]> = {
  number: ["number", "integer"],
  duration: ["number", "integer", "string"],
  bytes: ["number", "integer"],
  percent: ["number", "integer"],
  string: ["string"],
  enum: ["string", "number", "integer"],
  boolean: ["boolean"],
  json: ["string", "object", "array"],
  list: ["array"],
};

/** The JSON Schema type of a top-level result property (`enum` counts as its values' type). */
function typesOf(node: unknown): string[] {
  if (!isRecord(node)) return [];
  if (typeof node.type === "string") return [node.type];
  if (Array.isArray(node.type)) return node.type.filter((t) => typeof t === "string");
  if (Array.isArray(node.enum)) {
    return [...new Set(node.enum.map((value) => typeof value))];
  }
  for (const key of ["anyOf", "oneOf"]) {
    const options = node[key];
    if (Array.isArray(options)) return options.flatMap((option) => typesOf(option));
  }
  return [];
}

describe("collector assertable paths (result contracts)", () => {
  test("the harness sees the collectors, each with a result contract", () => {
    expect(missingContracts).toEqual([]);
    expect(collectors.length).toBeGreaterThan(25);
  });

  test("every collector declares at least one assertable field", () => {
    const empty = collectors
      .filter(({ contract }) => contract.toDto().assertable.length === 0)
      .map(({ id }) => `${id}: its result contract declares no assertable field`);
    expect(empty).toEqual([]);
  });

  test("every assertable field is a top-level result field; defaults read declared fields", () => {
    const problems = collectors.flatMap(({ id, contract }) =>
      auditCollectorResultContract(contract).map((issue) => `${id}: ${issue.message}`),
    );
    expect(problems).toEqual([]);
  });

  test("the contract is declared over the collector's served result schema", () => {
    const problems: string[] = [];
    for (const { id, contract, resultSchema } of collectors) {
      const served = isRecord(resultSchema.properties) ? resultSchema.properties : {};
      for (const field of contract.assertableFields) {
        if (!(field in served)) {
          problems.push(`${id}: assertable "${field}" is not in the served result schema`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  test("every declared kind fits the field's type", () => {
    const problems: string[] = [];
    for (const { id, contract, resultSchema } of collectors) {
      const served = isRecord(resultSchema.properties) ? resultSchema.properties : {};
      for (const entry of contract.toDto().assertable) {
        const types = typesOf(served[entry.field]);
        // An untyped node (z.unknown()) can hold anything: nothing to compare.
        if (types.length === 0) continue;
        const allowed = TYPES_BY_KIND[entry.kind];
        if (!types.some((type) => allowed.includes(type))) {
          problems.push(
            `${id}: "${entry.field}" is declared ${entry.kind} but the result field is ${types.join("|")}`,
          );
        }
      }
    }
    expect(problems).toEqual([]);
  });

  test("every collector's default rules pass save-time validation", () => {
    const problems = collectors.flatMap(({ id, contract }) => {
      const dto = contract.toDto();
      return validateAssertionSet({ set: dto.defaults, assertable: dto.assertable }).map(
        (issue) => `${id}: defaults ${issue.path.join(".")}: ${issue.message}`,
      );
    });
    expect(problems).toEqual([]);
  });

  test("the HTTP response body is a JSON field (JSONPath rules stay allowed)", () => {
    const http = collectors.find(({ id }) => id === "healthcheck-http.request");
    const json = http?.contract
      .toDto()
      .assertable.filter((entry) => entry.kind === "json")
      .map((entry) => entry.field);
    expect(json).toContain("body");
  });
});
