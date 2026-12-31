import { describe, expect, test } from "bun:test";
import { computeAssertionKey } from "@checkstack/healthcheck-common";
import {
  formatAssertionLabel,
  labelForAssertionKey,
} from "./assertion-display.logic";

const KEY = computeAssertionKey({
  assertion: { field: "statusCode", operator: "equals", value: 200 },
});

describe("formatAssertionLabel", () => {
  test("formats plain, value-less, and JSONPath assertions", () => {
    expect(
      formatAssertionLabel({
        parts: { field: "statusCode", operator: "equals", value: "200" },
      }),
    ).toBe("Status code is 200");
    expect(
      formatAssertionLabel({ parts: { field: "valid", operator: "isTrue" } }),
    ).toBe("Valid is true");
    expect(
      formatAssertionLabel({
        parts: {
          field: "body.$",
          jsonPath: "$.status",
          operator: "equals",
          value: "ok",
        },
      }),
    ).toBe('Field status in the body is "ok"');
  });

  test("prefers the collector's own label and unit", () => {
    const key = computeAssertionKey({
      assertion: { field: "responseTimeMs", operator: "lessThan", value: 500 },
    });
    expect(
      labelForAssertionKey({ key, fields: [{ field: "responseTimeMs", label: "Response time", unit: "ms" }] }),
    ).toBe("Response time is less than 500 ms");
  });

  test("labelForAssertionKey round-trips a canonical key", () => {
    expect(labelForAssertionKey({ key: KEY })).toBe("Status code is 200");
    // Malformed keys fall back to the raw key rather than crashing.
    expect(labelForAssertionKey({ key: "garbage" })).toBe("garbage");
  });
});
