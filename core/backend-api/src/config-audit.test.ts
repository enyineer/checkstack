import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { auditConfigBounds } from "./config-audit";
import { maxEntries } from "./config-limits";

describe("auditConfigBounds", () => {
  test("accepts a described, bounded schema", () => {
    const schema = z.object({
      host: z.string().max(253).describe("Hostname"),
      port: z.number().int().min(1).max(65_535).describe("Port"),
      tags: z.array(z.string().max(20).describe("Tag")).max(5).describe("Tags"),
      mode: z.enum(["a", "b"]).describe("Mode"),
    });
    expect(auditConfigBounds({ schema })).toEqual([]);
  });

  test("reports every kind of gap with its path", () => {
    const schema = z.object({
      host: z.string(),
      count: z.number().int().min(0),
      tags: z.array(z.string().max(5).describe("Tag")).describe("Tags"),
    });
    expect(auditConfigBounds({ schema })).toEqual(
      expect.arrayContaining([
        "host: missing .describe()",
        "host: string without .max()",
        "count: missing .describe()",
        "count: number without .min() and .max()",
        "tags: array without .max()",
      ]),
    );
  });

  test("treats a plain .int() as unbounded", () => {
    const schema = z.object({ n: z.number().int().describe("N") });
    expect(auditConfigBounds({ schema })).toEqual([
      "n: number without .min() and .max()",
    ]);
  });
});

describe("maxEntries", () => {
  const schema = maxEntries({
    schema: z.record(z.string(), z.string()),
    max: 2,
  });

  test("accepts a record within the cap", () => {
    expect(schema.safeParse({ a: "1", b: "2" }).success).toBe(true);
  });

  test("rejects a record above the cap", () => {
    expect(schema.safeParse({ a: "1", b: "2", c: "3" }).success).toBe(false);
  });
});
