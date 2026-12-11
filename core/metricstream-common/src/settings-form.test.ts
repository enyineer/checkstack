import { describe, expect, it } from "bun:test";
import {
  METRIC_STREAM_SETTINGS_CONFIG_KEYS,
  metricStreamCreateForm,
  metricStreamSettingsForm,
} from "./settings-form";
import { DEFAULT_METRIC_STREAM_CONFIG, MetricStreamConfigSchema } from "./schemas";

type Node = Record<string, unknown>;
const props = (form: { toJsonSchema(): Record<string, unknown> }) =>
  (form.toJsonSchema() as { properties: Record<string, Node> }).properties;

describe("metricStreamSettingsForm", () => {
  it("edits the details and every config key", () => {
    expect(Object.keys(props(metricStreamSettingsForm)).toSorted()).toEqual(
      ["name", "description", "environmentId", ...METRIC_STREAM_SETTINGS_CONFIG_KEYS].toSorted(),
    );
    expect(METRIC_STREAM_SETTINGS_CONFIG_KEYS.map(String).toSorted()).toEqual(
      Object.keys(MetricStreamConfigSchema.shape).toSorted(),
    );
  });

  it("renders retention as durations in the stored unit and caps with units", () => {
    const p = props(metricStreamSettingsForm);
    expect(p.minuteRetentionHours["x-duration"]).toMatchObject({ storedAs: "h" });
    expect(p.hourlyRetentionDays["x-duration"]).toMatchObject({ storedAs: "d" });
    expect(p.seriesCap["x-unit"]).toBe("series");
    expect(p.environmentId["x-resource"]).toMatchObject({ type: "catalog.environment" });
  });

  it("keeps the stored shape: the defaults parse unchanged", () => {
    expect(MetricStreamConfigSchema.parse({})).toEqual(DEFAULT_METRIC_STREAM_CONFIG);
    expect(DEFAULT_METRIC_STREAM_CONFIG.minuteRetentionHours).toBe(48);
    const result = metricStreamSettingsForm.schema.safeParse({
      name: "m",
      ...DEFAULT_METRIC_STREAM_CONFIG,
      seriesCap: 10,
    });
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual(["seriesCap"]);
  });
});

describe("metricStreamCreateForm", () => {
  it("asks only for the details", () => {
    expect(Object.keys(props(metricStreamCreateForm)).toSorted()).toEqual([
      "description",
      "environmentId",
      "name",
    ]);
  });
});
