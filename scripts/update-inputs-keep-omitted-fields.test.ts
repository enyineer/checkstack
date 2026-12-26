import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { contractProcedures, loadApiContracts } from "./lib/api-contracts";
import { partialUpdate, wholeValue } from "../core/common/src/index";
import { isWholeValue } from "../core/common/src/partial-update";

/**
 * An update that omits a field must leave the field untouched. A `.default()`
 * reachable in an update input breaks that: the parser fills the field in, and
 * the handler cannot tell "reset it" from "not mentioned" (`.partial()` keeps
 * applying the defaults). Build update inputs with `partialUpdate(schema)` and
 * apply them with `mergePartialUpdate`; mark a document that is replaced as a
 * whole with `wholeValue(schema)` and say so in its description.
 *
 * Lists, records and unions are single values: an update that names one sends
 * the new value complete, so a default inside an element describes a NEW
 * element and is fine.
 */

/** Procedures that change something already stored (upserts included). */
const UPDATE_VERB = /^(update|set|edit|patch|configure|rename|upsert|associate)(?=[A-Z]|$)/;

function defaultsIn({ schema, path }: { schema: z.ZodTypeAny; path: string }): string[] {
  if (isWholeValue(schema)) return [];
  if (
    schema instanceof z.ZodDefault ||
    schema instanceof z.ZodPrefault ||
    schema instanceof z.ZodCatch
  ) {
    return [path];
  }
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodReadonly
  ) {
    return defaultsIn({ schema: schema.def.innerType as z.ZodTypeAny, path });
  }
  if (schema instanceof z.ZodPipe) {
    return defaultsIn({ schema: schema.def.in as z.ZodTypeAny, path });
  }
  if (schema instanceof z.ZodIntersection) {
    return [schema.def.left, schema.def.right].flatMap((side) =>
      defaultsIn({ schema: side as z.ZodTypeAny, path }),
    );
  }
  if (schema instanceof z.ZodObject) {
    return Object.entries(schema.shape as Record<string, z.ZodTypeAny>).flatMap(
      ([key, field]) => defaultsIn({ schema: field, path: path ? `${path}.${key}` : key }),
    );
  }
  return [];
}

const { contracts, importErrors } = await loadApiContracts();
const procedures = new Map<string, z.ZodTypeAny>();
for (const { pluginId, version, contract } of contracts) {
  for (const [name, { meta, inputSchema }] of contractProcedures(contract)) {
    if (!UPDATE_VERB.test(name) || meta?.operationType === "query") continue;
    if (inputSchema instanceof z.ZodType) {
      procedures.set(`${pluginId}@${version}.${name}`, inputSchema);
    }
  }
}

describe("update inputs keep omitted fields", () => {
  test("finds the update procedures", () => {
    expect(importErrors).toEqual([]);
    expect(procedures.size).toBeGreaterThan(60);
  });

  test("no update input has a default an omitted field would be reset to", () => {
    const problems = [...procedures].flatMap(([id, schema]) =>
      defaultsIn({ schema, path: "" }).map((path) => `${id}: ${path}`),
    );
    expect(problems).toEqual([]);
  });

  test("the walk sees through wrappers and nesting", () => {
    const base = z.object({ a: z.number().default(1), b: z.object({ c: z.string().default("x") }) });
    const walk = (schema: z.ZodTypeAny) => defaultsIn({ schema, path: "" });
    expect(walk(z.object({ body: base.partial().optional() }))).toEqual(["body.a", "body.b.c"]);
    expect(walk(z.object({ body: partialUpdate(base).optional() }))).toEqual([]);
    expect(walk(z.object({ doc: wholeValue(base).optional() }))).toEqual([]);
  });
});
