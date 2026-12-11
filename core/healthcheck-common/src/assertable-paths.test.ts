import { describe, expect, test } from "bun:test";
import { assertablePathsOf, assertionFieldProblem } from "./assertable-paths";

const schema = {
  type: "object",
  properties: {
    statusCode: { type: "integer" },
    status: { type: "string", enum: ["SERVING", "NOT_SERVING"] },
    body: { type: "string", "x-jsonpath": true },
    tls: { type: "object", properties: { daysRemaining: { type: "number" } } },
    nodes: {
      type: "array",
      items: { type: "object", properties: { online: { type: "boolean" } } },
    },
    meta: {},
  },
};

describe("assertablePathsOf", () => {
  test("derives the paths the assertion builder offers", () => {
    const paths = assertablePathsOf(schema);
    expect(paths.fields).toEqual([
      { path: "statusCode", type: "integer" },
      { path: "status", type: "enum" },
      { path: "body", type: "string" },
      { path: "tls.daysRemaining", type: "number" },
      { path: "nodes", type: "array" },
      { path: "nodes[*].online", type: "boolean" },
    ]);
    expect(paths.jsonRoots).toEqual(["body"]);
  });

  test("an unknown schema has no paths", () => {
    expect(assertablePathsOf(undefined)).toEqual({ fields: [], jsonRoots: [] });
  });
});

describe("assertionFieldProblem", () => {
  const paths = assertablePathsOf(schema);
  const problem = (field: string, isJsonPath = false) =>
    assertionFieldProblem({ field, isJsonPath, paths, collectorId: "c.x" });

  test("a declared field, or a JSONPath below a JSON root, is fine", () => {
    expect(problem("tls.daysRemaining")).toBeUndefined();
    expect(problem("body.$", true)).toBeUndefined();
    expect(problem("body", true)).toBeUndefined();
  });

  test("an unknown field names the fields and the JSON root", () => {
    expect(problem("statuscode")).toContain("Assertable fields: statusCode,");
    expect(problem("statuscode")).toContain('use field "body.$"');
  });

  test("a JSONPath on a field that is not a JSON root names the roots", () => {
    expect(problem("statusCode.$", true)).toContain("Query one of: body.$");
    const noRoots = assertionFieldProblem({
      field: "x",
      isJsonPath: true,
      paths: { fields: [{ path: "x", type: "string" }], jsonRoots: [] },
      collectorId: "c.y",
    });
    expect(noRoots).toContain("has no JSON field");
  });
});
