import { describe, expect, it } from "bun:test";
import {
  AssertionSetInputSchema,
  AssertionSetSchema,
  keptStoredRules,
  normalizeAssertionSet,
  readAssertionSet,
  readStoredRules,
  rulesForApi,
} from "./model";

/** Rules 0.149 accepted, with the keys healthcheck migrations 0026 and 0029 add. */
const added = { id: "m0123abc", optional: false, severity: "unhealthy", expectedType: "any" };
const legacy = { ...added, legacyComparison: true };

describe("rules stored before 1.0", () => {
  it.each([
    ["a long value", { ...legacy, field: "body", operator: "equals", value: "x".repeat(2500) }],
    ["a long path", { ...legacy, field: "body", jsonPath: `$.${"a".repeat(600)}`, operator: "isTrue" }],
    ["an empty field", { ...legacy, field: "", operator: "equals", value: "x" }],
  ])("keep %s as it is", (_name, rule) => {
    expect(readStoredRules([rule])).toEqual([rule] as never[]);
  });

  it("compare an object value by its text, as 0.x did", () => {
    const rules = readStoredRules([
      { ...legacy, field: "body", jsonPath: "$.a", operator: "equals", value: { a: 1 } },
      { ...legacy, field: "body", jsonPath: "$.a", operator: "equals", value: [1, 2] },
    ]);
    expect(rules).toMatchObject([
      { id: "m0123abc", value: "[object Object]", legacyComparison: true },
      { value: "1,2" },
    ]);
  });

  it("stay in the set when their operator does not exist", () => {
    const [rule] = readStoredRules([{ ...added, field: "statusCode", operator: "eq", value: 200 }]);
    expect(rule).toMatchObject({ id: "m0123abc", field: "statusCode", value: 200 });
    expect(rule).toHaveProperty("unreadable", '"eq" is not a comparison; choose one or remove the rule');
  });

  it("always fit the schema the API answers with", () => {
    const stored = [
      { ...legacy, field: "body", operator: "equals", value: { a: 1 } },
      { ...added, field: "body", operator: "eq" },
      { kind: "group", mode: "sometimes", rules: [] },
      "text",
      null,
      ...Array.from({ length: 150 }, () => ({ field: "statusCode", operator: "equals", value: 200 })),
    ];
    // A run reads every rule, the API answers within its limits.
    expect(readAssertionSet(stored)).toHaveLength(stored.length);
    const rules = rulesForApi(stored);
    expect(AssertionSetInputSchema.safeParse(rules).success).toBe(true);
    expect(AssertionSetSchema.safeParse(normalizeAssertionSet(rules)).success).toBe(true);
  });
});

describe("rulesForApi", () => {
  const statusRules = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...legacy,
      id: `r${index}`,
      field: "statusCode",
      operator: "equals",
      value: index,
    }));

  it("returns rules within the limits as they are stored", () => {
    const rules = [{ ...added, field: "body", operator: "equals", value: "x".repeat(2000) }, ...statusRules(99)];
    expect(rulesForApi(rules)).toEqual(readStoredRules(rules));
    expect(rulesForApi(rules).some((rule) => "unreadable" in rule)).toBe(false);
  });

  it.each([
    [{ value: "x".repeat(2500) }, "value", 2000, "2,500 characters"],
    [{ jsonPath: `$.${"a".repeat(598)}` }, "jsonPath", 500, "600 characters"],
    [{ field: "f".repeat(300) }, "field", 200, "300 characters"],
  ] as const)("cuts and marks a text over the limit (%#)", (part, key, max, length) => {
    const stored = { ...legacy, field: "body", operator: "equals", value: "x", ...part };
    const [rule] = rulesForApi([stored]);
    expect(rule).toHaveProperty("unreadable", expect.stringContaining(length));
    expect(rule).toHaveProperty("unreadable", expect.stringContaining(`${max}`));
    expect(rule).toHaveProperty(key, String(Object.values(part)[0]).slice(0, max));
    const group = { kind: "group", id: "g", mode: "any", rules: [stored] };
    expect(rulesForApi([group])).toMatchObject([{ rules: [{ unreadable: expect.stringContaining(length) }] }]);
  });

  it("marks a rule without a field", () => {
    const [rule] = rulesForApi([{ ...legacy, field: "", operator: "isTrue" }]);
    expect(rule).toHaveProperty("unreadable", expect.stringContaining("no field"));
    expect(AssertionSetInputSchema.safeParse([rule]).success).toBe(true);
  });

  it("says how many rules it leaves out", () => {
    const rules = rulesForApi(statusRules(150));
    expect(rules).toHaveLength(100);
    expect(rules[98]).toMatchObject({ id: "r98" });
    expect(rules[99]).toHaveProperty("unreadable", expect.stringContaining("51 more rules"));
  });

  it("answers the same for rules it already answered", () => {
    const once = rulesForApi([{ ...legacy, field: "body", operator: "equals", value: "x".repeat(2500) }]);
    expect(rulesForApi(once)[0]).toMatchObject({ value: "x".repeat(2000) });
  });
});

describe("keptStoredRules", () => {
  const long = { ...legacy, field: "body", operator: "equals", value: "x".repeat(2500) };
  const other = { ...added, id: "b", field: "statusCode", operator: "equals", value: 200 };
  const stored = [long, other];

  it("are the full rules when the returned ones come back unchanged", () => {
    const incoming: unknown = JSON.parse(JSON.stringify(rulesForApi(stored)));
    expect(keptStoredRules({ incoming, stored })).toEqual(readStoredRules(stored));
    expect(keptStoredRules({ incoming: stored, stored })).toEqual(readStoredRules(stored));
  });

  it("are nothing once any rule of the set changed", () => {
    const [cut] = rulesForApi(stored);
    expect(keptStoredRules({ incoming: [cut, { ...other, value: 201 }], stored })).toBeUndefined();
    expect(keptStoredRules({ incoming: [cut], stored })).toBeUndefined();
  });

  it("do not concern a set the API returns in full", () => {
    expect(keptStoredRules({ incoming: [other], stored: [other] })).toBeUndefined();
  });
});
