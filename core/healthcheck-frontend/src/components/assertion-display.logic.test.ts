import { describe, expect, test } from "bun:test";
import { computeAssertionKey } from "@checkstack/healthcheck-common";
import {
  formatAssertionLabel,
  labelForAssertionKey,
  operatorSentence,
} from "./assertion-display.logic";

const KEY = computeAssertionKey({
  assertion: { field: "statusCode", operator: "equals", value: 200 },
});

describe("operatorSentence / formatAssertionLabel", () => {
  test("words known operators from the shared table and passes unknown ones through", () => {
    expect(operatorSentence({ operator: "greaterThanOrEqual" })).toBe("is at least");
    expect(operatorSentence({ operator: "matches" })).toBe("matches pattern");
    expect(operatorSentence({ operator: "someFutureOp" })).toBe("someFutureOp");
  });

  test("formats plain, value-less, and JSONPath assertions", () => {
    expect(
      formatAssertionLabel({
        parts: { field: "statusCode", operator: "equals", value: "200" },
      }),
    ).toBe("statusCode is 200");
    expect(
      formatAssertionLabel({ parts: { field: "valid", operator: "isTrue" } }),
    ).toBe("valid is true");
    expect(
      formatAssertionLabel({
        parts: {
          field: "body.$",
          jsonPath: "$.status",
          operator: "equals",
          value: "ok",
        },
      }),
    ).toBe("body.$ $.status is ok");
  });

  test("labelForAssertionKey round-trips a canonical key", () => {
    expect(labelForAssertionKey({ key: KEY })).toBe("statusCode is 200");
    // Malformed keys fall back to the raw key rather than crashing.
    expect(labelForAssertionKey({ key: "garbage" })).toBe("garbage");
  });
});
