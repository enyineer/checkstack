import { describe, expect, it } from "bun:test";
import {
  LOG_STREAM_SETTINGS_CONFIG_KEYS,
  logStreamCreateForm,
  logStreamSettingsForm,
} from "./settings-form";
import { DEFAULT_LOG_STREAM_CONFIG } from "./schemas";

type Node = Record<string, unknown>;
const props = (form: { toJsonSchema(): Record<string, unknown> }) =>
  (form.toJsonSchema() as { properties: Record<string, Node> }).properties;

describe("logStreamSettingsForm", () => {
  it("edits exactly the details and the listed config keys", () => {
    expect(Object.keys(props(logStreamSettingsForm)).toSorted()).toEqual(
      ["name", "description", "environmentId", ...LOG_STREAM_SETTINGS_CONFIG_KEYS].toSorted(),
    );
  });

  it("renders retention as durations in the stored unit", () => {
    const p = props(logStreamSettingsForm);
    expect(p.rawRetentionDays["x-duration"]).toMatchObject({ storedAs: "d" });
    expect(p.minuteRetentionHours["x-duration"]).toMatchObject({ storedAs: "h" });
    expect(p.hourlyRetentionDays["x-duration"]).toMatchObject({ storedAs: "d" });
  });

  it("labels the enum and uses the sample-rate kind and caller-scoped environment picker", () => {
    const p = props(logStreamSettingsForm);
    expect(p.patternMiningScope["x-enum-labels"]).toBeDefined();
    expect(p.infoSampleRate["x-field-kind"]).toBe("telemetry.sample-rate");
    expect(p.environmentId["x-resource"]).toMatchObject({
      type: "catalog.environment",
      action: "read",
    });
  });

  it("accepts the defaults and rejects out-of-bounds values inline", () => {
    const valid = { name: "checkout", ...DEFAULT_LOG_STREAM_CONFIG };
    expect(logStreamSettingsForm.schema.safeParse(valid).success).toBe(true);
    const tooLong = logStreamSettingsForm.schema.safeParse({ ...valid, rawRetentionDays: 120 });
    expect(tooLong.success).toBe(false);
    expect(tooLong.error?.issues[0]?.message).toBe("Enter a time from 1 day to 90 days.");
    expect(
      logStreamSettingsForm.schema.safeParse({ ...valid, infoSampleRate: 1.5 }).success,
    ).toBe(false);
  });
});

describe("logStreamCreateForm", () => {
  it("asks only for the details", () => {
    expect(Object.keys(props(logStreamCreateForm)).toSorted()).toEqual([
      "description",
      "environmentId",
      "name",
    ]);
    expect(logStreamCreateForm.schema.safeParse({ name: "" }).success).toBe(false);
  });
});
