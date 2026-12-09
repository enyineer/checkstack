import { describe, expect, it } from "bun:test";
import { MAX_RESOURCE_ID_CHARS } from "@checkstack/telemetry-common";
import {
  CreateMetricStreamSchema,
  GetMetricBucketsSchema,
  ListMetricNamesSchema,
} from "./index";

describe("metricstream input limits", () => {
  it("bounds the stream id", () => {
    const huge = "x".repeat(MAX_RESOURCE_ID_CHARS + 1);
    expect(ListMetricNamesSchema.safeParse({ streamId: huge }).success).toBe(
      false,
    );
    expect(
      GetMetricBucketsSchema.safeParse({
        streamId: "",
        metricName: "m",
        from: new Date(),
        to: new Date(),
      }).success,
    ).toBe(false);
  });

  it("documents that the environment must exist in the catalog", () => {
    const description = CreateMetricStreamSchema.shape.environmentId.description;
    expect(description).toContain("exists in the catalog");
    expect(description).toContain("all environments");
  });
});
