import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  buildSchemaTree,
  inputIsOptional,
  parseJsonSchema,
  schemaToExample,
  type JsonSchema,
} from "./schema-tree";

/** The same conversion the backend uses (dates become date-time strings). */
function toSchema(schema: z.ZodType, io: "input" | "output" = "output"): JsonSchema {
  return parseJsonSchema(
    z.toJSONSchema(schema, {
      io,
      unrepresentable: "any",
      target: "draft-2020-12",
      override: ({ zodSchema, jsonSchema }) => {
        if (zodSchema._zod.def.type === "date") {
          jsonSchema.type = "string";
          jsonSchema.format = "date-time";
        }
      },
    }),
  );
}

describe("buildSchemaTree", () => {
  it("renders an array of objects as Array<object> with properties under items", () => {
    const tree = buildSchemaTree({
      schema: toSchema(
        z.object({
          tools: z.array(
            z.object({ name: z.string().min(1).max(20).describe("The name"), n: z.number().int().optional() }),
          ),
        }),
      ),
    });
    const tools = tree.properties?.find((p) => p.name === "tools");
    expect(tools?.required).toBe(true);
    expect(tools?.node.kind).toBe("array");
    expect(tools?.node.typeLabel).toBe("Array<object>");
    const item = tools?.node.items;
    expect(item?.properties?.map((p) => [p.name, p.required])).toEqual([
      ["name", true],
      ["n", false],
    ]);
    expect(item?.properties?.[0]?.node.constraints).toEqual(["length 1..20"]);
    expect(item?.properties?.[0]?.node.description).toBe("The name");
    expect(item?.properties?.[1]?.node.typeLabel).toBe("integer");
  });

  it("nests arrays of arrays", () => {
    const tree = buildSchemaTree({ schema: toSchema(z.array(z.array(z.string()))) });
    expect(tree.typeLabel).toBe("Array<Array<string>>");
    expect(tree.items?.items?.typeLabel).toBe("string");
  });

  it("shows records as Record<string, unknown> and typed records", () => {
    const loose = buildSchemaTree({ schema: toSchema(z.record(z.string(), z.unknown())) });
    expect(loose.kind).toBe("record");
    expect(loose.typeLabel).toBe("Record<string, unknown>");
    const typed = buildSchemaTree({ schema: toSchema(z.record(z.string(), z.number())) });
    expect(typed.typeLabel).toBe("Record<string, number>");
    expect(typed.values?.typeLabel).toBe("number");
  });

  it("folds a null branch into nullable and keeps optional separate", () => {
    const tree = buildSchemaTree({
      schema: toSchema(z.object({ a: z.string().nullable(), b: z.string().optional(), c: z.number().nullable().optional() })),
    });
    const [a, b, c] = tree.properties ?? [];
    expect(a).toMatchObject({ name: "a", required: true });
    expect(a?.node.nullable).toBe(true);
    expect(a?.node.typeLabel).toBe("string");
    expect(b).toMatchObject({ name: "b", required: false });
    expect(b?.node.nullable).toBe(false);
    expect(c?.required).toBe(false);
    expect(c?.node.nullable).toBe(true);
  });

  it("reads enums, defaults and numeric bounds", () => {
    const tree = buildSchemaTree({
      schema: toSchema(
        z.object({
          kind: z.enum(["a", "b"]).default("a"),
          n: z.number().int().min(1).max(5),
        }),
        "input",
      ),
    });
    const kind = tree.properties?.find((p) => p.name === "kind");
    expect(kind?.required).toBe(false);
    expect(kind?.node.kind).toBe("enum");
    expect(kind?.node.enumValues).toEqual(["a", "b"]);
    expect(kind?.node.hasDefault).toBe(true);
    expect(kind?.node.defaultValue).toBe("a");
    expect(tree.properties?.find((p) => p.name === "n")?.node.constraints).toEqual(["1..5"]);
  });

  it("labels a discriminated union by its discriminator value", () => {
    const tree = buildSchemaTree({
      schema: toSchema(
        z.discriminatedUnion("t", [
          z.object({ t: z.literal("x"), a: z.string() }),
          z.object({ t: z.literal("y"), b: z.number() }),
        ]),
      ),
    });
    expect(tree.kind).toBe("union");
    expect(tree.discriminator).toBe("t");
    expect(tree.variants?.map((v) => v.label)).toEqual(['t = "x"', 't = "y"']);
  });

  it("describes a plain union by variant type", () => {
    const tree = buildSchemaTree({ schema: toSchema(z.union([z.string(), z.number()])) });
    expect(tree.variants?.map((v) => v.label)).toEqual(["string", "number"]);
    expect(tree.discriminator).toBeUndefined();
  });

  it("stops at a recursive reference instead of looping", () => {
    interface Cat { name: string; children?: Cat[] }
    const Cat: z.ZodType<Cat> = z.object({
      name: z.string(),
      children: z.lazy(() => z.array(Cat)).optional(),
    });
    const tree = buildSchemaTree({ schema: toSchema(z.object({ tree: Cat })) });
    const children = tree.properties?.[0]?.node.properties?.find((p) => p.name === "children");
    // tree -> (resolved once) -> children: Array<recursive ref>
    const back = children?.node.items?.properties?.find((p) => p.name === "children")?.node.items;
    expect(back?.kind === "ref" || children?.node.items?.kind === "ref").toBe(true);
  });

  it("maps dates to date-time strings and unknown to any", () => {
    const tree = buildSchemaTree({ schema: toSchema(z.object({ when: z.date(), x: z.unknown() })) });
    expect(tree.properties?.[0]?.node.constraints).toEqual(["format date-time"]);
    expect(tree.properties?.[1]?.node.kind).toBe("any");
    expect(tree.properties?.[1]?.node.typeLabel).toBe("unknown");
  });

  it("hides the uuid regex but keeps the format", () => {
    const tree = buildSchemaTree({ schema: toSchema(z.string().uuid()) });
    expect(tree.constraints).toEqual(["format uuid"]);
  });

  it("merges allOf object parts", () => {
    const tree = buildSchemaTree({
      schema: {
        allOf: [
          { type: "object", properties: { a: { type: "string" } }, required: ["a"] },
          { type: "object", properties: { b: { type: "number" } } },
        ],
      },
    });
    expect(tree.properties?.map((p) => [p.name, p.required])).toEqual([["a", true], ["b", false]]);
  });

  it("treats the empty schema as unknown", () => {
    expect(buildSchemaTree({ schema: {} }).kind).toBe("any");
    expect(buildSchemaTree({ schema: parseJsonSchema("nope") }).kind).toBe("any");
  });

  it("shows an object with properties and extra keys", () => {
    const tree = buildSchemaTree({
      schema: { type: "object", properties: { a: { type: "string" } }, additionalProperties: { type: "number" } },
    });
    expect(tree.kind).toBe("object");
    expect(tree.values?.typeLabel).toBe("number");
  });
});

describe("schemaToExample", () => {
  it("fills every property with typed samples and respects formats", () => {
    const example = schemaToExample({
      schema: toSchema(
        z.object({
          id: z.string().uuid(),
          at: z.date(),
          count: z.number().int().min(3),
          on: z.boolean(),
          kind: z.enum(["a", "b"]),
          tags: z.array(z.string()),
          meta: z.record(z.string(), z.unknown()),
          maybe: z.string().nullable(),
        }),
      ),
    });
    expect(example).toMatchObject({
      id: "3f2b8c1e-5d4a-4b7e-9a10-2c6f8e1d7a90",
      at: "2026-01-15T09:30:00.000Z",
      count: 3,
      on: true,
      kind: "a",
      tags: ["string"],
      maybe: "string",
    });
  });

  it("prefers defaults and picks the first union variant", () => {
    expect(schemaToExample({ schema: toSchema(z.object({ s: z.string().default("hi") }), "input") })).toEqual({ s: "hi" });
    expect(
      schemaToExample({
        schema: toSchema(z.discriminatedUnion("t", [z.object({ t: z.literal("x") }), z.object({ t: z.literal("y") })])),
      }),
    ).toEqual({ t: "x" });
  });

  it("omits optional recursive properties and terminates", () => {
    interface Node { name: string; kids?: Node[] }
    const Node: z.ZodType<Node> = z.object({ name: z.string(), kids: z.lazy(() => z.array(Node)).optional() });
    const out = schemaToExample({ schema: toSchema(z.object({ root: Node })) });
    expect(JSON.stringify(out).length).toBeLessThan(400);
    expect(out).toMatchObject({ root: { name: "string" } });
  });
});

describe("inputIsOptional", () => {
  it("is true only for objects without required keys", () => {
    expect(inputIsOptional({ schema: toSchema(z.object({ a: z.string().optional() }), "input") })).toBe(true);
    expect(inputIsOptional({ schema: toSchema(z.object({ a: z.string() }), "input") })).toBe(false);
    expect(inputIsOptional({ schema: toSchema(z.string(), "input") })).toBe(false);
  });
});

describe("addedBy", () => {
  it("reads the x-added-by marker onto the node", () => {
    const tree = buildSchemaTree({
      schema: { type: "object", properties: { extra: { type: "string", "x-added-by": "Anomalies" } } },
    });
    expect(tree.properties?.[0]?.node.addedBy).toBe("Anomalies");
  });
});
