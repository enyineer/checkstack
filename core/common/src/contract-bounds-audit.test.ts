import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  auditContractInputBounds,
  auditInputSchemaBounds,
} from "./contract-bounds-audit";

/** A stand-in for an oRPC procedure: only the `~orpc.inputSchema` is read. */
function proc({ input }: { input?: z.ZodType }) {
  return { "~orpc": { inputSchema: input } };
}

describe("auditInputSchemaBounds", () => {
  it("accepts bounded strings, arrays, enums, uuids and dates", () => {
    expect(
      auditInputSchemaBounds({
        schema: z.object({
          name: z.string().max(200),
          kind: z.enum(["a", "b"]),
          id: z.uuid(),
          at: z.iso.datetime(),
          tags: z.array(z.string().max(50)).max(10),
          fixed: z.literal("x"),
          optional: z.string().max(5).optional(),
        }),
      }),
    ).toEqual([]);
  });

  it("reports every unbounded string and array with its path", () => {
    const issues = auditInputSchemaBounds({
      schema: z.object({
        name: z.string(),
        tags: z.array(z.string().max(10)),
        nested: z.object({ items: z.array(z.object({ label: z.string() })).max(5) }),
      }),
    });
    expect(issues).toEqual([
      "name: string without .max()",
      "tags: array without .max()",
      "nested.items[].label: string without .max()",
    ]);
  });

  it("audits record values, union variants and optional or defaulted fields", () => {
    const issues = auditInputSchemaBounds({
      schema: z.object({
        env: z.record(z.string().max(10), z.string()).optional(),
        either: z.union([z.string().max(5), z.object({ text: z.string() })]),
        withDefault: z.string().default("x"),
      }),
    });
    expect(issues).toContain("env{}: string without .max()");
    expect(issues).toContain("either.text: string without .max()");
    expect(issues).toContain("withDefault: string without .max()");
  });

  it("terminates on a recursive schema", () => {
    type Node = { name: string; children?: Node[] };
    const node: z.ZodType<Node> = z.lazy(() =>
      z.object({
        name: z.string().max(10),
        children: z.array(node).max(5).optional(),
      }),
    );
    expect(auditInputSchemaBounds({ schema: node })).toEqual([]);
  });
});

describe("auditContractInputBounds", () => {
  it("walks nested routers and names the offending procedure", () => {
    const contract = {
      ok: proc({ input: z.object({ id: z.string().max(10) }) }),
      noInput: proc({}),
      group: {
        bad: proc({ input: z.object({ text: z.string() }) }),
      },
    };
    expect(auditContractInputBounds({ contract })).toEqual([
      { procedure: "group.bad", issue: "text: string without .max()" },
    ]);
  });

  it("audits a shared input schema once across re-exports", () => {
    const input = z.object({ text: z.string() });
    const contract = { a: proc({ input }) };
    const seen = new WeakSet<object>();
    expect(auditContractInputBounds({ contract, seen })).toHaveLength(1);
    expect(auditContractInputBounds({ contract, seen })).toHaveLength(0);
  });
});
