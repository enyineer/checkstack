import { describe, expect, test } from "bun:test";
import { auditConfigBounds, MAX_TIMEOUT_MS } from "@checkstack/backend-api";
import { MAX_RESOURCE_ID_CHARS } from "@checkstack/common";
import { logStreamStrategyConfigSchema } from "./strategy";

describe("logstream health strategy config bounds", () => {
  test("every field is described and bounded", () => {
    expect(auditConfigBounds({ schema: logStreamStrategyConfigSchema })).toEqual([]);
  });

  test("rejects a stream id above the resource id maximum", () => {
    expect(
      logStreamStrategyConfigSchema.safeParse({ streamId: "x".repeat(MAX_RESOURCE_ID_CHARS) }).success,
    ).toBe(true);
    expect(
      logStreamStrategyConfigSchema.safeParse({
        streamId: "x".repeat(MAX_RESOURCE_ID_CHARS + 1),
      }).success,
    ).toBe(false);
  });

  test("rejects a timeout above ten minutes", () => {
    expect(
      logStreamStrategyConfigSchema.safeParse({ streamId: "s", timeout: MAX_TIMEOUT_MS + 1 })
        .success,
    ).toBe(false);
  });
});
