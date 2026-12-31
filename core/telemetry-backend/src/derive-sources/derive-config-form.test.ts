import { describe, expect, it } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import { DERIVE_INPUT_LOG_STREAM_TYPE } from "@checkstack/telemetry-common";
import { createLogToMetricSourceType, LogToMetricConfigSchema } from "./log-to-metric";
import { createLogToTraceSourceType, LogToTraceConfigSchema } from "./log-to-trace";

/**
 * The derive source configs render in the generic source dialog (no bespoke
 * editor), and an agent's `telemetry.createSource` / `updateSource` dry run
 * validates the same schemas through the `registryConfig` validator. These
 * tests pin both: the form hints and the draft validation.
 */

type Node = Record<string, unknown>;
const propsOf = (schema: Parameters<typeof toJsonSchema>[0]) =>
  (toJsonSchema(schema) as { properties: Record<string, Node> }).properties;

describe("the words of the derive sources", () => {
  it("say what happens to the lines, without terms from the code", () => {
    const texts = [createLogToMetricSourceType(), createLogToTraceSourceType()].map(
      ({ label, description }) => `${label} ${description}`,
    );
    const forms = [LogToMetricConfigSchema, LogToTraceConfigSchema].map((schema) =>
      JSON.stringify(toJsonSchema(schema)),
    );
    for (const text of [...texts, ...forms]) {
      expect(text).not.toMatch(/\b(?:derive|emits?|gauge|dot-path|OTel|matching records?)\b/i);
    }
  });
});

describe("log-to-metric config form", () => {
  it("picks the input stream caller-scoped and labels every field", () => {
    const props = propsOf(LogToMetricConfigSchema);
    expect(props.inputStreamId["x-resource"]).toEqual({
      type: DERIVE_INPUT_LOG_STREAM_TYPE,
      action: "manage",
    });
    expect(props.mode["x-enum-labels"]).toBeDefined();
    expect(props.attributePath["x-hidden-when"]).toEqual({ mode: ["count"] });
    for (const key of ["inputStreamId", "metricName", "mode", "attributePath", "labelsFromAttributes", "filter"]) {
      expect(props[key]?.title).toBeDefined();
    }
  });

  it("accepts a complete draft", () => {
    expect(
      LogToMetricConfigSchema.safeParse({
        inputStreamId: "stream-1",
        metricName: "checkout_errors_total",
        mode: "count",
        labelsFromAttributes: ["service.name"],
        filter: { minSeverityNumber: 17, bodyContains: "timeout" },
      }).success,
    ).toBe(true);
  });

  it("reports every invalid kind with its path", () => {
    const result = LogToMetricConfigSchema.safeParse({
      inputStreamId: "",
      metricName: "bad name",
      mode: "extractNumber",
      labelsFromAttributes: ["a", "b", "c", "d", "e", "f"],
      filter: { minSeverityNumber: 30 },
    });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((issue) => issue.path.join(".")) ?? [];
    expect(paths).toEqual(
      expect.arrayContaining([
        "inputStreamId",
        "metricName",
        "labelsFromAttributes",
        "filter.minSeverityNumber",
      ]),
    );
  });

  it("requires a value attribute in extractNumber mode", () => {
    const result = LogToMetricConfigSchema.safeParse({
      inputStreamId: "stream-1",
      metricName: "latency_ms",
      mode: "extractNumber",
    });
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual(["attributePath"]);
  });
});

describe("log-to-trace config form", () => {
  it("picks the input stream caller-scoped and labels every field", () => {
    const props = propsOf(LogToTraceConfigSchema);
    expect(props.inputStreamId["x-resource"]).toEqual({
      type: DERIVE_INPUT_LOG_STREAM_TYPE,
      action: "manage",
    });
    for (const key of Object.keys(props)) expect(props[key]?.title).toBeDefined();
  });

  it("accepts a draft and rejects an empty input stream", () => {
    expect(LogToTraceConfigSchema.safeParse({ inputStreamId: "stream-1" }).success).toBe(true);
    expect(
      LogToTraceConfigSchema.safeParse({ inputStreamId: "", fixedName: "" }).error?.issues.map(
        (issue) => issue.path.join("."),
      ),
    ).toEqual(["inputStreamId", "fixedName"]);
  });
});
