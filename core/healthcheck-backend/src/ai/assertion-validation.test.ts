import { describe, expect, it } from "bun:test";
import { defineCollectorResult } from "@checkstack/common";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import { z } from "zod";
import { validateCollectorAssertions } from "./assertion-validation";

const contract = defineCollectorResult({
  schema: z.object({
    statusCode: z.number(),
    statusText: z.string(),
    body: z.string().optional(),
  }),
  assertable: {
    statusCode: { label: "Status code", symptom: "had an unexpected value", kind: "number" },
    statusText: { label: "Status text", symptom: "had an unexpected value", kind: "string" },
    body: { label: "Response body", symptom: "had an unexpected value", kind: "json" },
  },
}).toDto();

const contractsById = new Map([["healthcheck-http.request", contract]]);

const entry = (
  assertions: CollectorConfigEntry["assertions"],
): CollectorConfigEntry => ({
  id: "e1",
  collectorId: "healthcheck-http.request",
  config: {},
  assertions,
});

describe("validateCollectorAssertions (AI dry run)", () => {
  it("accepts a valid draft, legacy flat form included", () => {
    expect(
      validateCollectorAssertions({
        collectors: [
          entry([
            { field: "statusCode", operator: "equals", value: 200 },
            { field: "body", jsonPath: "$.status", operator: "equals", value: "ok" },
          ]),
        ],
        contractsById,
      }),
    ).toEqual([]);
  });

  it("rejects a field the collector does not expose, naming the path", () => {
    const issues = validateCollectorAssertions({
      collectors: [entry([{ field: "status", operator: "equals", value: 200 }])],
      contractsById,
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path.slice(0, 4)).toEqual(["collectors", 0, "assertions", 0]);
    expect(issues[0]?.message).toContain("status");
  });

  it("rejects an unsafe or invalid regex at save", () => {
    const issues = validateCollectorAssertions({
      collectors: [
        entry([
          { field: "statusText", operator: "matches", value: "(a+)+$" },
          { field: "statusText", operator: "matches", value: "([" },
        ]),
      ],
      contractsById,
    });
    expect(issues.length).toBe(2);
  });

  it("rejects an invalid JSONPath and reports every issue at once", () => {
    const issues = validateCollectorAssertions({
      collectors: [
        entry([
          { field: "body", jsonPath: "$..[", operator: "exists" },
          { field: "statusCode", operator: "lessThan", value: "fast" },
        ]),
      ],
      contractsById,
    });
    expect(issues.length).toBe(2);
  });

  it("validates group members", () => {
    const issues = validateCollectorAssertions({
      collectors: [
        entry([
          {
            kind: "group",
            mode: "any",
            rules: [
              { field: "statusCode", operator: "equals", value: 200 },
              { field: "nope", operator: "exists" },
            ],
          },
        ]),
      ],
      contractsById,
    });
    expect(issues).toHaveLength(1);
  });
});
