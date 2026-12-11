import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { validateAssertionSet } from "./validate";
import { normalizeAssertionSet } from "./model";
import {
  auditCollectorResultContract,
  defineCollectorResult,
  defineResultViewerKind,
} from "./collector-result";
import { checkRulePattern, findUnsafePatternConstruct } from "./safe-pattern";
import { isIndefiniteJsonPath } from "./json-path";

const issuesOf = (input: unknown[]) =>
  validateAssertionSet({ set: normalizeAssertionSet(input) });

describe("validateAssertionSet (save time)", () => {
  it("rejects an invalid regex at save", () => {
    const issues = issuesOf([{ field: "body", operator: "matches", value: "(" }]);
    expect(issues[0]?.path).toEqual([0, "value"]);
    expect(issues[0]?.message).toContain("Invalid pattern");
  });
  it("rejects a catastrophic regex at save", () => {
    expect(issuesOf([{ field: "body", operator: "matches", value: "(a+)+" }])).toHaveLength(1);
  });
  it("requires a match mode for a path that can match several values", () => {
    const issues = issuesOf([
      { field: "body", jsonPath: "$.items[*].id", operator: "exists" },
    ]);
    expect(issues.map((issue) => issue.path)).toEqual([[0, "match"]]);
  });
  it("requires a numeric expected value for ordering operators", () => {
    expect(issuesOf([{ field: "v", operator: "lessThan", value: "fast" }])).toHaveLength(1);
  });
  it("requires an expected value where the operator takes one", () => {
    expect(issuesOf([{ field: "v", operator: "equals" }])[0]?.message).toContain(
      "expected value",
    );
  });
  it("reports issues inside groups with their path", () => {
    const issues = issuesOf([
      { kind: "group", mode: "any", rules: [{ field: "v", operator: "matches", value: "[" }] },
    ]);
    expect(issues[0]?.path).toEqual([0, "rules", 0, "value"]);
  });
  it("checks fields against the declared assertable list", () => {
    const issues = validateAssertionSet({
      set: normalizeAssertionSet([{ field: "nope", operator: "exists" }]),
      assertable: [{ field: "statusCode", label: "Status code", kind: "number" }],
    });
    expect(issues[0]?.message).toContain("statusCode");
  });
  it("accepts a valid set", () => {
    expect(
      issuesOf([
        { field: "statusCode", operator: "lessThan", value: 400 },
        { field: "body", jsonPath: "$.items[*].ok", operator: "isTrue", match: "every" },
      ]),
    ).toEqual([]);
  });
});

describe("pattern safety", () => {
  it.each([
    ["(a+)+", true],
    ["(a*)*b", true],
    ["(\\d+\\.)+", true],
    ["(x)\\1", true],
    ["^ok$", false],
    ["(a|b)*", false],
    ["^(\\d{1,3}\\.){3}\\d{1,3}$", false],
    ["[(a+)+]", false],
  ])("%s unsafe=%p", (pattern, unsafe) => {
    expect(findUnsafePatternConstruct(pattern) !== undefined).toBe(unsafe);
  });
  it("bounds pattern length", () => {
    expect(checkRulePattern("a".repeat(501))).toContain("longer");
  });
});

describe("isIndefiniteJsonPath", () => {
  it.each([
    ["$.a.b", false],
    ["$.a[0]", false],
    ["$['a:b']", false],
    ["$.a[*]", true],
    ["$..a", true],
    ["$.a[?(@.x)]", true],
    ["$.a[0:2]", true],
    ["$.a[0,1]", true],
  ])("%s -> %p", (path, many) => {
    expect(isIndefiniteJsonPath(path)).toBe(many);
  });
});

describe("defineCollectorResult", () => {
  const schema = z.object({
    statusCode: z.number(),
    body: z.string().optional(),
    ok: z.boolean(),
  });

  it("serializes assertable fields and default rules", () => {
    const contract = defineCollectorResult({
      schema,
      assertable: {
        statusCode: { label: "Status code", kind: "number" },
        body: { label: "Body", kind: "json" },
      },
      defaults: [{ field: "statusCode", operator: "lessThan", value: 400 }],
    });
    expect(contract.toDto().assertable.map((entry) => entry.field)).toEqual([
      "statusCode",
      "body",
    ]);
    expect(contract.defaults[0]).toMatchObject({ field: "statusCode", severity: "unhealthy" });
    expect(auditCollectorResultContract(contract)).toEqual([]);
  });

  it("type-checks assertable paths, kinds, defaults and viewers", () => {
    defineCollectorResult({
      schema,
      assertable: {
        // @ts-expect-error - not a result field
        nope: { label: "Nope", kind: "number" },
      },
    });
    defineCollectorResult({
      schema,
      assertable: {
        // @ts-expect-error - a boolean field cannot be a number kind
        ok: { label: "OK", kind: "number" },
      },
    });
    defineCollectorResult({
      schema,
      assertable: {},
      // @ts-expect-error - default rule on an unknown field
      defaults: [{ field: "nope", operator: "exists" }],
    });
    const needsCerts = defineResultViewerKind<{ certificates: unknown[] }>({ id: "certs" });
    defineCollectorResult({
      schema,
      assertable: {},
      // @ts-expect-error - the result has no certificates
      viewer: needsCerts,
    });
    expect(true).toBe(true);
  });

  it("the runtime sweep flags defaults on undeclared fields", () => {
    const contract = defineCollectorResult({
      schema,
      assertable: { statusCode: { label: "Status code", kind: "number" } },
      defaults: [{ field: "ok", operator: "isTrue" }],
    });
    expect(auditCollectorResultContract(contract)[0]?.message).toContain("not declared");
  });
});
