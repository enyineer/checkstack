import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  ENTITY_REF_META_KEY,
  entityRef,
  entityRefArray,
  entityRefKindOf,
  extractEntityRefs,
  extractEntityRefsFromJsonSchema,
  jsonSchemaHasEntityRef,
} from "./entity-ref";

describe("entityRef", () => {
  it("is readable from zod and from JSON Schema, through describe / optional / min", () => {
    const ref = entityRef("catalog.system").min(1).describe("The system").optional();
    expect(entityRefKindOf(entityRef("catalog.system").describe("x"))).toBe("catalog.system");
    const json = z.toJSONSchema(z.object({ systemId: ref, ids: entityRefArray("catalog.group") })) as {
      properties: Record<string, Record<string, unknown> & { items?: Record<string, unknown> }>;
    };
    expect(json.properties.systemId?.[ENTITY_REF_META_KEY]).toBe("catalog.system");
    expect(json.properties.ids?.items?.[ENTITY_REF_META_KEY]).toBe("catalog.group");
    expect(entityRefKindOf(z.string())).toBeUndefined();
  });
});

describe("extractEntityRefs", () => {
  const schema = z.object({
    systemId: entityRef("catalog.system"),
    note: z.string(),
    dependency: z.object({
      sourceSystemId: entityRef("catalog.system"),
      environmentId: entityRef("catalog.environment").optional(),
    }),
    affected: z.array(z.object({ systemId: entityRef("catalog.system") })),
    systemIds: entityRefArray("catalog.system"),
    byKey: z.record(z.string(), entityRef("catalog.system")),
    either: z.union([z.object({ systemId: entityRef("catalog.system") }), z.string()]),
  });
  const data = {
    systemId: "a",
    note: "not-a-ref",
    dependency: { sourceSystemId: "b", environmentId: "e1" },
    affected: [{ systemId: "c" }, { systemId: "a" }],
    systemIds: ["d", "", 7],
    byKey: { x: "e" },
    either: { systemId: "f" },
  };

  it("collects every marked value of a kind, nested, in arrays, records and unions, deduped", () => {
    expect(extractEntityRefs({ schema, data, kind: "catalog.system" })).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
      "f",
    ]);
    expect(extractEntityRefs({ schema, data, kind: "catalog.environment" })).toEqual(["e1"]);
    expect(extractEntityRefs({ schema, data, kind: "catalog.group" })).toEqual([]);
  });

  it("ignores data that does not match the schema's shape", () => {
    expect(extractEntityRefs({ schema, data: "nope", kind: "catalog.system" })).toEqual([]);
    expect(extractEntityRefs({ schema, data: { systemId: 5 }, kind: "catalog.system" })).toEqual([]);
  });

  it("follows local $refs in a JSON Schema", () => {
    const jsonSchema = {
      type: "object",
      $defs: { Sys: { type: "string", [ENTITY_REF_META_KEY]: "catalog.system" } },
      properties: { a: { $ref: "#/$defs/Sys" } },
    };
    expect(extractEntityRefsFromJsonSchema({ jsonSchema, data: { a: "s1" }, kind: "catalog.system" })).toEqual([
      "s1",
    ]);
    expect(jsonSchemaHasEntityRef({ jsonSchema, kind: "catalog.system" })).toBe(true);
    expect(jsonSchemaHasEntityRef({ jsonSchema, kind: "catalog.group" })).toBe(false);
  });
});
