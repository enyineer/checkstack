import { describe, expect, it } from "bun:test";
import type { AssertableFieldDto } from "@checkstack/common";
import {
  checkKind,
  describeAssertionSet,
  describeHealthCheckDraft,
  describeRule,
  everyInterval,
} from "./draft-summary";

describe("checkKind", () => {
  it("does not double the word check and picks the article by sound", () => {
    expect(checkKind("HTTP/HTTPS Health Check")).toBe("an HTTP/HTTPS check");
    expect(checkKind("HTTP or HTTPS")).toBe("an HTTP or HTTPS check");
    expect(checkKind("TypeScript script")).toBe("a TypeScript script check");
    expect(checkKind("Inline script check")).toBe("an inline script check");
    expect(checkKind("Health check")).toBe("a health check");
  });

  it("lowercases a sentence-case type name mid-sentence but keeps names and acronyms", () => {
    // Regression: the summary read "runs a Script check every 1 minute".
    expect(checkKind("Script")).toBe("a script check");
    expect(checkKind("Ping")).toBe("a ping check");
    expect(checkKind("TLS certificate")).toBe("a TLS certificate check");
    expect(checkKind("LDAP directory")).toBe("an LDAP directory check");
    expect(checkKind("MySQL")).toBe("a MySQL check");
    expect(checkKind("gRPC")).toBe("a gRPC check");
    expect(checkKind("Redis")).toBe("a Redis check");
  });
});

describe("everyInterval", () => {
  it("says 'every minute', not 'every 1 minute'", () => {
    expect(everyInterval(60)).toBe("every minute");
    expect(everyInterval(1)).toBe("every second");
    expect(everyInterval(3600)).toBe("every hour");
    expect(everyInterval(300)).toBe("every 5 minutes");
    expect(everyInterval(90)).toBe("every 1 min 30 s");
  });
});

const assertable: AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" },
  { field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" },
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
      'any value of field items[*].type in the response body is "all"',
    ]);
    expect(described.degraded).toEqual(["field editor in the response body exists (optional: skipped when missing)"]);
  });

  it("still capitalizes a standalone rule sentence", () => {
    expect(
      describeRule({
        assertable,
        rule: { field: "body", jsonPath: "$.items[*].ok", match: "every", operator: "isTrue" },
      }),
    ).toBe("Every value of field items[*].ok in the response body is true");
  });
});

describe("describeHealthCheckDraft run volume", () => {
  const base = {
    name: "Shop",
    strategyLabel: "HTTP or HTTPS",
    intervalSeconds: 300,
    collectors: [],
    collectorInfo: () => undefined,
  };
  it("states the multiplied run volume when the caller knows the systems", () => {
    const [first] = describeHealthCheckDraft({ ...base, runVolume: { runsPerDay: 576, breakdown: "2 environments x 1 location" } });
    expect(first).toBe(
      "Shop runs an HTTP or HTTPS check every 5 minutes from the Checkstack server (about 576 runs a day, 2 environments x 1 location).",
    );
  });
  it("falls back to the per environment and location figure", () => {
    const [first] = describeHealthCheckDraft(base);
    expect(first).toContain("(about 288 runs a day per environment and location)");
  });
  it("counts a single run in the singular", () => {
    const daily = { ...base, intervalSeconds: 86_400 };
    expect(describeHealthCheckDraft(daily)[0]).toContain("(about 1 run a day per environment and location)");
    expect(
      describeHealthCheckDraft({ ...daily, runVolume: { runsPerDay: 1, breakdown: "1 environment x 1 location" } })[0],
    ).toContain("(about 1 run a day, 1 environment x 1 location)");
  });
});
