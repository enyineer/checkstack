import { describe, expect, it } from "bun:test";
import { MAX_RESOURCE_ID_CHARS, ResourceIdSchema } from "@checkstack/common";
import {
  CreateTelemetrySourceSchema,
  MAX_SOURCE_INTERVAL_SECONDS,
  SetSystemLinksSchema,
  StreamScopeInputSchema,
  TestExistingSourceSchema,
  UpdateTelemetrySourceSchema,
} from "./index";

const validCreate = {
  sourceTypeId: "metricstream.push",
  name: "Source",
  config: {},
  bindings: [{ signal: "metrics" as const, streamId: "ms-1" }],
};

describe("ResourceIdSchema", () => {
  it("rejects an empty and an oversized id", () => {
    expect(ResourceIdSchema.safeParse("").success).toBe(false);
    expect(
      ResourceIdSchema.safeParse("x".repeat(MAX_RESOURCE_ID_CHARS + 1)).success,
    ).toBe(false);
    expect(ResourceIdSchema.safeParse("abc").success).toBe(true);
  });
});

describe("source input limits", () => {
  it("accepts a valid create payload", () => {
    expect(CreateTelemetrySourceSchema.safeParse(validCreate).success).toBe(
      true,
    );
  });

  it("rejects an interval above the maximum and below one second", () => {
    for (const intervalSeconds of [0, MAX_SOURCE_INTERVAL_SECONDS + 1]) {
      expect(
        CreateTelemetrySourceSchema.safeParse({
          ...validCreate,
          intervalSeconds,
        }).success,
      ).toBe(false);
      expect(
        UpdateTelemetrySourceSchema.safeParse({ intervalSeconds }).success,
      ).toBe(false);
    }
  });

  it("rejects an oversized source type id, satellite id and binding stream id", () => {
    const huge = "x".repeat(MAX_RESOURCE_ID_CHARS + 1);
    expect(
      CreateTelemetrySourceSchema.safeParse({
        ...validCreate,
        sourceTypeId: huge,
      }).success,
    ).toBe(false);
    expect(
      CreateTelemetrySourceSchema.safeParse({
        ...validCreate,
        satelliteId: huge,
      }).success,
    ).toBe(false);
    expect(
      CreateTelemetrySourceSchema.safeParse({
        ...validCreate,
        bindings: [{ signal: "metrics", streamId: huge }],
      }).success,
    ).toBe(false);
  });

  it("requires a non-empty source id when testing an existing source", () => {
    expect(
      TestExistingSourceSchema.safeParse({
        sourceTypeId: "a.b",
        config: {},
        sourceId: "",
      }).success,
    ).toBe(false);
  });
});

describe("stream link and scope limits", () => {
  it("bounds each linked system id", () => {
    expect(
      SetSystemLinksSchema.safeParse({
        streamId: "s1",
        systemIds: ["x".repeat(MAX_RESOURCE_ID_CHARS + 1)],
      }).success,
    ).toBe(false);
  });

  it("rejects an empty environment id in a stream scope", () => {
    expect(StreamScopeInputSchema.safeParse({ environmentId: "" }).success).toBe(
      false,
    );
  });
});
