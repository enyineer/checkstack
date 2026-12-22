import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  canonicalize,
  compareAllSnapshots,
  findBreakingChanges,
  findDeprecatedInFirstRelease,
  isPreOneOneRelease,
  type ContractSnapshot,
  type ProcedureSnapshot,
} from "./check-api-stability.logic";

function schema(zodSchema: z.ZodType, io: "input" | "output"): unknown {
  const json = z.toJSONSchema(zodSchema, { io, unrepresentable: "any" }) as Record<
    string,
    unknown
  >;
  delete json.$schema;
  return json;
}

function procedure({
  input,
  output,
  operationType = "query",
  deprecated,
}: {
  input?: z.ZodType;
  output?: z.ZodType;
  operationType?: "query" | "mutation";
  deprecated?: ProcedureSnapshot["deprecated"];
} = {}): ProcedureSnapshot {
  return {
    operationType,
    input: input ? schema(input, "input") : null,
    output: output ? schema(output, "output") : null,
    ...(deprecated ? { deprecated } : {}),
  };
}

function snapshot({
  procedures,
  version = 1,
  pluginId = "demo",
}: {
  procedures: Record<string, ProcedureSnapshot>;
  version?: number;
  pluginId?: string;
}): ContractSnapshot {
  return { pluginId, version, procedures };
}

const base = snapshot({
  procedures: {
    list: procedure({
      input: z.object({ limit: z.number().optional() }),
      output: z.object({ items: z.array(z.object({ id: z.string() })) }),
    }),
    remove: procedure({ operationType: "mutation", input: z.object({ id: z.string() }) }),
  },
});

describe("findBreakingChanges", () => {
  test("removing a procedure without a version bump is breaking", () => {
    const current = snapshot({ procedures: { list: base.procedures.list! } });
    const breaking = findBreakingChanges({ previous: base, current });
    expect(breaking).toHaveLength(1);
    expect(breaking[0]).toMatchObject({ procedure: "remove" });
    expect(breaking[0]?.message).toContain("removed");
  });

  test("additive changes are not breaking", () => {
    const current = snapshot({
      procedures: {
        ...base.procedures,
        // a brand new procedure
        create: procedure({ operationType: "mutation", input: z.object({ name: z.string() }) }),
        // a new optional input field and a new output field
        list: procedure({
          input: z.object({ limit: z.number().optional(), cursor: z.string().optional() }),
          output: z.object({
            items: z.array(z.object({ id: z.string(), name: z.string() })),
            nextCursor: z.string().optional(),
          }),
        }),
        // deprecation marker is additive
        remove: procedure({
          operationType: "mutation",
          input: z.object({ id: z.string() }),
          deprecated: { since: "1.1.0", use: "demo.archive" },
        }),
      },
    });
    expect(findBreakingChanges({ previous: base, current })).toEqual([]);
  });

  test("a new required input field is breaking", () => {
    const current = snapshot({
      procedures: {
        ...base.procedures,
        list: procedure({
          input: z.object({ limit: z.number().optional(), tenant: z.string() }),
          output: z.object({ items: z.array(z.object({ id: z.string() })) }),
        }),
      },
    });
    const breaking = findBreakingChanges({ previous: base, current });
    expect(breaking.map((b) => b.message).join("\n")).toContain("tenant");
  });

  test("an input type narrowing is breaking", () => {
    const current = snapshot({
      procedures: {
        ...base.procedures,
        list: procedure({
          input: z.object({ limit: z.string().optional() }),
          output: z.object({ items: z.array(z.object({ id: z.string() })) }),
        }),
      },
    });
    expect(findBreakingChanges({ previous: base, current }).length).toBeGreaterThan(0);
  });

  test("removing an output field is breaking", () => {
    const current = snapshot({
      procedures: {
        ...base.procedures,
        list: procedure({
          input: z.object({ limit: z.number().optional() }),
          output: z.object({ items: z.array(z.object({})) }),
        }),
      },
    });
    const messages = findBreakingChanges({ previous: base, current }).map((b) => b.message);
    expect(messages.join("\n")).toContain("id");
  });

  test("an output field becoming optional is breaking", () => {
    const current = snapshot({
      procedures: {
        ...base.procedures,
        list: procedure({
          input: z.object({ limit: z.number().optional() }),
          output: z.object({ items: z.array(z.object({ id: z.string().optional() })) }),
        }),
      },
    });
    expect(findBreakingChanges({ previous: base, current }).length).toBeGreaterThan(0);
  });

  test("an input enum losing a value is breaking, gaining one is not", () => {
    const before = snapshot({
      procedures: { p: procedure({ input: z.object({ s: z.enum(["a", "b"]) }) }) },
    });
    const narrowed = snapshot({
      procedures: { p: procedure({ input: z.object({ s: z.enum(["a"]) }) }) },
    });
    const widened = snapshot({
      procedures: { p: procedure({ input: z.object({ s: z.enum(["a", "b", "c"]) }) }) },
    });
    expect(findBreakingChanges({ previous: before, current: narrowed }).length).toBe(1);
    expect(findBreakingChanges({ previous: before, current: widened })).toEqual([]);
  });

  test("changing query to mutation is breaking", () => {
    const current = snapshot({
      procedures: {
        ...base.procedures,
        list: { ...base.procedures.list!, operationType: "mutation" },
      },
    });
    expect(findBreakingChanges({ previous: base, current })[0]?.message).toContain(
      "operation type",
    );
  });
});

describe("compareAllSnapshots", () => {
  const removed = snapshot({ procedures: { list: base.procedures.list! } });

  test("an unchanged contract is clean", () => {
    const report = compareAllSnapshots({ committed: [base], live: [base] });
    expect(report).toEqual({ breaking: [], drifted: [], missing: [], vanished: [] });
  });

  test("removal without a bump fails", () => {
    const report = compareAllSnapshots({ committed: [base], live: [removed] });
    expect(report.breaking).toHaveLength(1);
  });

  test("an additive change only drifts (regenerate the snapshot)", () => {
    const added = snapshot({
      procedures: {
        ...base.procedures,
        create: procedure({ operationType: "mutation" }),
      },
    });
    const report = compareAllSnapshots({ committed: [base], live: [added] });
    expect(report.breaking).toEqual([]);
    expect(report.drifted).toEqual(["demo.v1.json"]);
  });

  test("a version bump passes: v2 is new and v1 stays frozen", () => {
    const v2 = snapshot({ version: 2, procedures: { list: base.procedures.list! } });
    const report = compareAllSnapshots({ committed: [base], live: [base, v2] });
    expect(report.breaking).toEqual([]);
    expect(report.missing).toEqual(["demo.v2.json"]);
    expect(report.vanished).toEqual([]);
  });

  test("retiring v1 is fine once a higher version exists", () => {
    const v2 = snapshot({ version: 2, procedures: { list: base.procedures.list! } });
    const report = compareAllSnapshots({ committed: [base, v2], live: [v2] });
    expect(report.vanished).toEqual([]);
    expect(report.breaking).toEqual([]);
  });

  test("dropping the only version is reported", () => {
    const report = compareAllSnapshots({ committed: [base], live: [] });
    expect(report.vanished).toEqual(["demo.v1.json"]);
  });

  test("a new plugin is just missing a snapshot", () => {
    const other = snapshot({ pluginId: "other", procedures: {} });
    const report = compareAllSnapshots({ committed: [base], live: [base, other] });
    expect(report.missing).toEqual(["other.v1.json"]);
  });
});

describe("findDeprecatedInFirstRelease", () => {
  const deprecated = { since: "1.0.0", use: "{{tool:x.b}}" };
  const snapshots = [
    snapshot({ procedures: { a: procedure({ deprecated }), b: procedure() } }),
    snapshot({ version: 2, procedures: { c: procedure({ deprecated }) } }),
  ];

  test("flags a deprecated v1 procedure before 1.0.0 ships", () => {
    for (const releaseVersion of ["0.136.0", "1.0.0-rc.1", "1.0.0", "1.0.3"]) {
      const found = findDeprecatedInFirstRelease({ snapshots, releaseVersion });
      expect(found).toHaveLength(1);
      expect(found[0]).toContain("v1.a");
    }
  });

  test("ignores v2 and non-deprecated procedures", () => {
    const clean = [snapshot({ procedures: { b: procedure() } })];
    expect(findDeprecatedInFirstRelease({ snapshots: clean, releaseVersion: "1.0.0" })).toEqual([]);
  });

  test("allows post-1.0 deprecations from 1.1.0", () => {
    expect(findDeprecatedInFirstRelease({ snapshots, releaseVersion: "1.1.0" })).toEqual([]);
    expect(isPreOneOneRelease({ releaseVersion: "2.0.0" })).toBe(false);
    expect(isPreOneOneRelease({ releaseVersion: "garbage" })).toBe(false);
  });
});

describe("canonicalize", () => {
  test("drops annotations but keeps fields that are named like one", () => {
    const json = schema(
      z.object({
        title: z.string().describe("The title").default("x"),
        description: z.string().optional(),
        default: z.object({ title: z.string() }),
      }),
      "input",
    );
    const kept = JSON.parse(canonicalize(json)) as { properties: Record<string, unknown> };
    expect(Object.keys(kept.properties)).toEqual(["default", "description", "title"]);
    expect(kept.properties.title).toEqual({ type: "string" });
    expect(kept.properties.default).toMatchObject({ properties: { title: { type: "string" } } });
  });
});
