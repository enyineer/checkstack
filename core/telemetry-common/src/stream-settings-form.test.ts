import { describe, expect, it } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import { z } from "zod";
import {
  settingsValueToStreamUpdate,
  streamDetailsShape,
  streamToSettingsValue,
  telemetrySampleRateKind,
} from "./stream-settings-form";

const stream = {
  name: "checkout",
  description: null,
  environmentId: null,
  config: { retentionDays: 3, sampleRate: 0.05, rules: { a: 1 } },
};

describe("streamToSettingsValue", () => {
  it("flattens the edited config keys next to the details", () => {
    expect(
      streamToSettingsValue({ stream, configKeys: ["retentionDays", "sampleRate"] }),
    ).toEqual({ name: "checkout", retentionDays: 3, sampleRate: 0.05 });
  });

  it("keeps a description and environment that are set", () => {
    expect(
      streamToSettingsValue({
        stream: { ...stream, description: "Logs", environmentId: "env-1" },
        configKeys: [],
      }),
    ).toEqual({ name: "checkout", description: "Logs", environmentId: "env-1" });
  });
});

describe("settingsValueToStreamUpdate", () => {
  it("sends only the edited config keys and trims the details", () => {
    expect(
      settingsValueToStreamUpdate({
        value: { name: " checkout ", description: "  ", retentionDays: 7, other: 1 },
        configKeys: ["retentionDays", "sampleRate"],
      }),
    ).toEqual({
      name: "checkout",
      description: null,
      environmentId: null,
      config: { retentionDays: 7 },
    });
  });

  it("keeps a chosen environment", () => {
    expect(
      settingsValueToStreamUpdate({
        value: { name: "a", environmentId: "env-1", description: "x" },
        configKeys: [],
      }),
    ).toMatchObject({ environmentId: "env-1", description: "x" });
  });
});

describe("streamDetailsShape", () => {
  it("requires a name and labels both fields", () => {
    const schema = z.object(streamDetailsShape());
    expect(schema.safeParse({ name: "" }).success).toBe(false);
    expect(schema.safeParse({ name: "a" }).success).toBe(true);
    const json = toJsonSchema(schema) as {
      properties: Record<string, { title?: string }>;
    };
    expect(json.properties.name.title).toBe("Name");
    expect(json.properties.description.title).toBe("Description");
  });
});

describe("telemetrySampleRateKind", () => {
  it("accepts a fraction from 0 to 1", () => {
    expect(telemetrySampleRateKind.valueSchema.safeParse(0.5).success).toBe(true);
    expect(telemetrySampleRateKind.valueSchema.safeParse(2).success).toBe(false);
  });
});
