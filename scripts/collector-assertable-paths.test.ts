import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { toJsonSchemaWithChartMeta } from "../core/healthcheck-backend/src/schema-utils.ts";
import { assertablePathsOf } from "../core/healthcheck-common/src/assertable-paths.ts";

/**
 * Guard 7 (critic-3 section 5): every registered health-check collector's
 * assertable paths come from its RESULT schema (the one `getCollectors`
 * serves), and each of them is a path the run executor can actually grade.
 *
 * The executor compares `result[field]` for a plain assertion and parses a
 * JSON root (an `x-jsonpath` string field) for a JSONPath assertion. So:
 *
 * - every collector declares at least one assertable field;
 * - every plain assertable path is a TOP-LEVEL result field (a nested
 *   `a.b` / `a[*].b` path would be offered by the editor and accepted by the
 *   dry run, then never match at run time);
 * - every JSON root is a top-level string field.
 *
 * The same `assertablePathsOf` derivation gates the `healthcheck.propose` dry
 * run, `validateConfiguration` and the GitOps health-check kind.
 */

const ROOT = join(import.meta.dir, "..");

interface CollectorUnderTest {
  id: string;
  resultSchema: Record<string, unknown>;
}

let collectors: CollectorUnderTest[] = [];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A registered collector: a definition with a versioned result schema and `execute`. */
function resultSchemaOf(definition: unknown): z.ZodType | undefined {
  if (!isRecord(definition) || typeof definition.execute !== "function") return undefined;
  const result = definition.result;
  if (!isRecord(result) || !("aggregatedResult" in definition)) return undefined;
  return result.schema instanceof z.ZodType ? result.schema : undefined;
}

beforeAll(async () => {
  const captured = await captureRegistrations({ root: ROOT });
  collectors = captured.definitions.flatMap(({ pluginId, id, definition }) => {
    const schema = resultSchemaOf(definition);
    return schema
      ? [{ id: `${pluginId}.${id}`, resultSchema: toJsonSchemaWithChartMeta(schema) }]
      : [];
  });
}, 120_000);

describe("collector assertable paths", () => {
  test("the harness sees the collectors", () => {
    expect(collectors.length).toBeGreaterThan(25);
  });

  test("every collector declares at least one assertable field", () => {
    const empty = collectors
      .filter(({ resultSchema }) => assertablePathsOf(resultSchema).fields.length === 0)
      .map(({ id }) => `${id}: its result schema has no assertable field`);
    expect(empty).toEqual([]);
  });

  test("every assertable path is one the run executor can grade", () => {
    const problems: string[] = [];
    for (const { id, resultSchema } of collectors) {
      const paths = assertablePathsOf(resultSchema);
      const topLevel = isRecord(resultSchema.properties) ? resultSchema.properties : {};
      for (const { path } of paths.fields) {
        if (!(path in topLevel)) {
          problems.push(
            `${id}: "${path}" is nested; assertions read result[field], so flatten it into a top-level result field`,
          );
        }
      }
      for (const root of paths.jsonRoots) {
        const node = topLevel[root];
        if (!isRecord(node) || node.type !== "string") {
          problems.push(`${id}: JSON root "${root}" must be a top-level string field`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  test("the HTTP request body is a JSON root (JSONPath assertions stay allowed)", () => {
    const http = collectors.find(({ id }) => id === "healthcheck-http.request");
    expect(http && assertablePathsOf(http.resultSchema).jsonRoots).toEqual(["body"]);
  });
});
