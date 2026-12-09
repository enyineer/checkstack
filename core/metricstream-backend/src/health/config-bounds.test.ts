import { describe, expect, test } from "bun:test";
import { auditConfigBounds, MAX_TIMEOUT_MS } from "@checkstack/backend-api";
import { MAX_RESOURCE_ID_CHARS } from "@checkstack/common";
import { metricStreamStrategyConfigSchema } from "./strategy";

describe("metricstream health strategy config bounds", () => {
  test("every field is described and bounded", () => {
    expect(auditConfigBounds({ schema: metricStreamStrategyConfigSchema })).toEqual([]);
  });

  test("rejects a stream id above the resource id maximum", () => {
    expect(
      metricStreamStrategyConfigSchema.safeParse({ streamId: "x".repeat(MAX_RESOURCE_ID_CHARS) }).success,
    ).toBe(true);
    expect(
      metricStreamStrategyConfigSchema.safeParse({
        streamId: "x".repeat(MAX_RESOURCE_ID_CHARS + 1),
      }).success,
    ).toBe(false);
  });

  test("rejects a timeout above ten minutes", () => {
    expect(
      metricStreamStrategyConfigSchema.safeParse({ streamId: "s", timeout: MAX_TIMEOUT_MS + 1 })
        .success,
    ).toBe(false);
  });
});
