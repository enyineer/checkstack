import { describe, expect, it } from "bun:test";
import type { AssertableFieldDto } from "@checkstack/common";
import { checkKind, describeAssertionSet, describeRule } from "./draft-summary";

describe("checkKind", () => {
  it("does not double the word check and picks the article by sound", () => {
    expect(checkKind("HTTP/HTTPS Health Check")).toBe("an HTTP/HTTPS check");
    expect(checkKind("TypeScript script")).toBe("a TypeScript script check");
    expect(checkKind("Ping")).toBe("a Ping check");
    expect(checkKind("Inline script check")).toBe("an Inline script check");
    expect(checkKind("Health check")).toBe("a health check");
  });
});

const assertable: AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", kind: "number" },
  { field: "body", label: "Response body", kind: "json" },
];

describe("describeAssertionSet", () => {
  it("keeps a quantifier lowercase mid-sentence and marks Optional rules", () => {
    const described = describeAssertionSet({
      assertable,
      set: [
        { id: "a", field: "statusCode", operator: "lessThan", value: 400, severity: "unhealthy", expectedType: "any", optional: false },
        {
          id: "b",
          field: "body",
          jsonPath: "$.items[*].type",
          match: "any",
          operator: "equals",
          value: "all",
          severity: "unhealthy",
          expectedType: "any",
          optional: false,
        },
        {
          id: "c",
          field: "body",
          jsonPath: "$.editor",
          operator: "exists",
          severity: "degraded",
          expectedType: "any",
          optional: true,
        },
      ],
    });
    expect(described.unhealthy).toEqual([
      "Status code is less than 400",
      'any value of Response body at $.items[*].type is "all"',
    ]);
    expect(described.degraded).toEqual(["Response body at $.editor exists (optional: skipped when missing)"]);
  });

  it("still capitalizes a standalone rule sentence", () => {
    expect(
      describeRule({
        assertable,
        rule: { field: "body", jsonPath: "$.items[*].ok", match: "every", operator: "isTrue" },
      }),
    ).toBe("Every value of Response body at $.items[*].ok is true");
  });
});
