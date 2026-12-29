import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { validateAssertionSet } from "./validate";
import { normalizeAssertionSet } from "./model";
import {
  auditCollectorResultContract,
  defineCollectorResult,
  defineResultViewerKind,
  type AssertableFieldOf,
} from "./collector-result";
import { checkRulePattern } from "./safe-pattern";
import { isIndefiniteJsonPath } from "./json-path";

const issuesOf = (input: unknown[]) =>
  validateAssertionSet({ set: normalizeAssertionSet(input) });

describe("validateAssertionSet (save time)", () => {
  const assertable = [
    { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" as const },
    { field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" as const },
  ];
  it("rejects an operator that does not fit the field's kind", () => {
    const issues = validateAssertionSet({
      set: normalizeAssertionSet([{ field: "statusCode", operator: "contains", value: "2" }]),
      assertable,
    });
    expect(issues.map((issue) => issue.path)).toEqual([[0, "operator"]]);
    expect(issues[0]?.message).toContain("lessThan");
  });
  it("names the assertable fields and the JSON field for an unknown field", () => {
    const issues = validateAssertionSet({
      set: normalizeAssertionSet([{ field: "status", operator: "exists" }]),
      assertable,
    });
    expect(issues[0]?.path).toEqual([0, "field"]);
    expect(issues[0]?.message).toContain("statusCode, body");
    expect(issues[0]?.message).toContain('use field "body" with a jsonPath');
  });
  it("allows any operator below a JSON field's JSONPath", () => {
    expect(
      validateAssertionSet({
        set: normalizeAssertionSet([
          { field: "body.$", jsonPath: "$.items", operator: "lengthEquals", value: 3 },
        ]),
        assertable,
      }),
    ).toEqual([]);
  });
  it("rejects a JSONPath on a field that is not JSON", () => {
    const issues = validateAssertionSet({
      set: normalizeAssertionSet([
        { field: "statusCode", jsonPath: "$.x", operator: "exists" },
      ]),
      assertable,
    });
    expect(issues.map((issue) => issue.path)).toEqual([[0, "jsonPath"]]);
  });
  it("rejects an invalid regex at save", () => {
    const issues = issuesOf([{ field: "body", operator: "matches", value: "(" }]);
    expect(issues[0]?.path).toEqual([0, "value"]);
    expect(issues[0]?.message).toContain("Invalid pattern");
  });
  it("rejects a catastrophic regex at save", () => {
    expect(issuesOf([{ field: "body", operator: "matches", value: "(a)\\1" }])).toHaveLength(1);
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
      assertable: [{ field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" }],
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

describe("limits of a new rule", () => {
  const long = (length: number) => "x".repeat(length);

  it("refuses long texts and an empty field on save", () => {
    const paths = [
      issuesOf([{ field: "body", operator: "equals", value: long(2001) }]),
      issuesOf([{ field: "body", jsonPath: `$.${long(500)}`, operator: "isTrue" }]),
      issuesOf([{ field: long(201), operator: "isTrue" }]),
      issuesOf([{ field: "", operator: "isTrue" }]),
    ].map((issues) => issues.map((issue) => issue.path.at(-1)));
    expect(paths).toEqual([["value"], ["jsonPath"], ["field"], ["field"]]);
  });

  it("refuses more than 100 rules, not counting the ones kept from before 1.0", () => {
    const rule = { field: "statusCode", operator: "equals", value: 200 };
    const many = Array.from({ length: 101 }, () => rule);
    expect(issuesOf(many)[0]?.message).toContain("101 rules");
    expect(issuesOf(many.map((entry) => ({ ...entry, legacyComparison: true })))).toEqual([]);
  });

  it("asks for a rule the server could not read to be corrected", () => {
    const [issue] = issuesOf([{ field: "v", operator: "exists", unreadable: '"eq" is not a comparison' }]);
    expect(issue?.message).toContain('"eq" is not a comparison');
  });
});

describe("pattern safety", () => {
  it.each([
    ["(x)\\1", "backreferences"],
    ["(?<x>a)\\k<x>", "backreferences"],
    ["((a{99}){99}){99}", "repeats too much"],
    ["(".repeat(240) + ")".repeat(240), "nested too deeply"],
    ["a**", "Invalid pattern"],
  ])("refuses %s", (pattern, reason) => {
    expect(checkRulePattern(pattern)).toContain(reason);
  });
  // How a pattern looks does not matter: none of these can block (linear-regex.test.ts).
  it.each(["^ok$", "(a|b)*", "(a+)+", "(a|a)*b", "error.*code.*id.*timeout", "^(?!.*error)"])(
    "accepts %s",
    (pattern) => {
      expect(checkRulePattern(pattern)).toBeUndefined();
    },
  );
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
        statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" },
        body: { label: "Body", symptom: "had an unexpected value", kind: "json" },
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
        nope: { label: "Nope", symptom: "had an unexpected value", kind: "number" },
      },
    });
    defineCollectorResult({
      schema,
      assertable: {
        // @ts-expect-error - a boolean field cannot be a number kind
        ok: { label: "OK", symptom: "had an unexpected value", kind: "number" },
      },
    });
    defineCollectorResult({
      schema,
      assertable: {},
      // @ts-expect-error - default rule on an unknown field
      defaults: [{ field: "nope", operator: "exists" }],
    });
    const needsCerts = defineResultViewerKind<{ certificates: unknown[] }>({ plugin: { pluginId: "test" }, id: "certs" });
    defineCollectorResult({
      schema,
      assertable: {},
      // @ts-expect-error - the result has no certificates
      viewer: needsCerts,
    });
    expect(true).toBe(true);
  });

  it("only EXPLICITLY declared assertable fields are rule targets (type level)", () => {
    // `ok` IS a result field, but the contract does not declare it assertable.
    const contract = defineCollectorResult({
      schema,
      assertable: { statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" } },
      // @ts-expect-error - a default rule on a result field not declared assertable
      defaults: [{ field: "ok", operator: "isTrue" }],
    });
    // The runtime sweep (for erased registries) flags the same thing.
    expect(auditCollectorResultContract(contract)[0]?.message).toContain("not declared");

    // A statically known rule authored against the contract.
    const rule = contract.rule({ field: "statusCode", operator: "lessThan", value: 400 });
    expect(rule.field).toBe("statusCode");
    // @ts-expect-error - `ok` is a result field but not declared assertable
    contract.rule({ field: "ok", operator: "isTrue" });
    // @ts-expect-error - `nope` is not a field at all
    contract.rule({ field: "nope", operator: "exists" });

    // The declared fields are a type: exactly the assertable keys.
    const fields: ReadonlyArray<AssertableFieldOf<typeof contract>> = contract.assertableFields;
    expect(fields).toEqual(["statusCode"]);
    // @ts-expect-error - `ok` is not an assertable field of this contract
    const notAssertable: AssertableFieldOf<typeof contract> = "ok";
    expect(String(notAssertable)).toBe("ok");
  });
});
