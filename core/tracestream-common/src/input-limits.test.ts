import { describe, expect, it } from "bun:test";
import { MAX_RESOURCE_ID_CHARS } from "@checkstack/telemetry-common";
import {
  CreateTraceStreamSchema,
  GetTraceSchema,
  MAX_SERVICE_NAME_CHARS,
  MAX_TRACE_ID_CHARS,
  SearchTracesSchema,
} from "./index";

const window = { from: new Date(), to: new Date() };

describe("tracestream input limits", () => {
  it("bounds the stream id and the trace id", () => {
    expect(
      GetTraceSchema.safeParse({
        streamId: "x".repeat(MAX_RESOURCE_ID_CHARS + 1),
        traceId: "t",
      }).success,
    ).toBe(false);
    expect(
      GetTraceSchema.safeParse({
        streamId: "s",
        traceId: "t".repeat(MAX_TRACE_ID_CHARS + 1),
      }).success,
    ).toBe(false);
    expect(
      GetTraceSchema.safeParse({ streamId: "s", traceId: "abc" }).success,
    ).toBe(true);
  });

  it("bounds the search filters", () => {
    expect(
      SearchTracesSchema.safeParse({
        streamId: "s",
        ...window,
        serviceName: "x".repeat(MAX_SERVICE_NAME_CHARS + 1),
      }).success,
    ).toBe(false);
  });

  it("documents that the environment must exist in the catalog", () => {
    const description = CreateTraceStreamSchema.shape.environmentId.description;
    expect(description).toContain("exists in the catalog");
  });
});
