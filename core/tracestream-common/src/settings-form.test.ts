import { describe, expect, it } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import {
  TRACE_STREAM_SETTINGS_CONFIG_KEYS,
  traceStreamCreateForm,
  traceStreamSettingsForm,
} from "./settings-form";
import {
  DEFAULT_TRACE_STREAM_CONFIG,
  TraceSamplingConfigSchema,
  TraceStreamConfigSchema,
} from "./schemas";

type Node = Record<string, unknown>;
const props = (form: { toJsonSchema(): Record<string, unknown> }) =>
  (form.toJsonSchema() as { properties: Record<string, Node> }).properties;

describe("traceStreamSettingsForm", () => {
  it("edits the details and every config key", () => {
    expect(Object.keys(props(traceStreamSettingsForm)).toSorted()).toEqual(
      ["name", "description", "environmentId", ...TRACE_STREAM_SETTINGS_CONFIG_KEYS].toSorted(),
    );
    expect(TRACE_STREAM_SETTINGS_CONFIG_KEYS.map(String).toSorted()).toEqual(
      Object.keys(TraceStreamConfigSchema.shape).toSorted(),
    );
  });

  it("renders durations in their stored unit and the sampling policy as its kind", () => {
    const p = props(traceStreamSettingsForm);
    expect(p.hotRetentionHours["x-duration"]).toMatchObject({ storedAs: "h" });
    expect(p.retainedTraceRetentionDays["x-duration"]).toMatchObject({ storedAs: "d" });
    expect(p.completionGraceSeconds["x-duration"]).toMatchObject({ storedAs: "s" });
    expect(p.sampling["x-field-kind"]).toBe("tracestream.sampling-policy");
  });

  it("describes the sampling fields for agents", () => {
    const sampling = (toJsonSchema(TraceSamplingConfigSchema) as { properties: Record<string, Node> })
      .properties;
    expect(JSON.stringify(sampling.slowTraceThresholdMs)).toContain('"storedAs":"ms"');
    expect(sampling.baselineSampleRate["x-field-kind"]).toBe("telemetry.sample-rate");
  });

  it("keeps the stored shape", () => {
    expect(DEFAULT_TRACE_STREAM_CONFIG.sampling).toEqual({
      keepErrorTraces: true,
      slowTraceThresholdMs: 1000,
      baselineSampleRate: 0.01,
      maxRetainedTracesPerHour: null,
    });
    expect(TraceStreamConfigSchema.parse({ sampling: { slowTraceThresholdMs: null } }).sampling)
      .toMatchObject({ slowTraceThresholdMs: null, keepErrorTraces: true });
    expect(
      TraceStreamConfigSchema.safeParse({ completionGraceSeconds: 1 }).error?.issues[0]?.path,
    ).toEqual(["completionGraceSeconds"]);
  });
});

describe("traceStreamCreateForm", () => {
  it("asks only for the details", () => {
    expect(Object.keys(props(traceStreamCreateForm)).toSorted()).toEqual([
      "description",
      "environmentId",
      "name",
    ]);
  });
});
