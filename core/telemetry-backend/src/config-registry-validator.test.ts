import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { createTelemetryConfigValidator } from "./config-registry-validator";

const schema: z.ZodType = z.object({ url: z.string() });

describe("createTelemetryConfigValidator", () => {
  const validator = createTelemetryConfigValidator({
    sourceRegistry: {
      get: (id) => (id === "prometheus.scrape" ? { qualifiedId: "prometheus.scrape", config: { schema } } : undefined),
      list: () => [{ qualifiedId: "prometheus.scrape", config: { schema } }],
    },
    sourceTypeOf: async (id) => (id === "obj-1" ? "prometheus.scrape" : undefined),
  });

  test("serves the config schema of a registered part", () => {
    expect(String(validator.registry.id)).toBe("telemetry.source-types");
    expect(validator.schemaOf({ typeId: "prometheus.scrape" })).toBe(schema);
    expect(validator.schemaOf({ typeId: "missing.part" })).toBeUndefined();
  });

  test("lists the registered part ids", () => {
    expect(validator.typeIds()).toEqual(["prometheus.scrape"]);
  });

  test("resolves the part of an existing object", async () => {
    expect(await validator.typeOfObject?.({ objectId: "obj-1" })).toBe("prometheus.scrape");
    expect(await validator.typeOfObject?.({ objectId: "gone" })).toBeUndefined();
  });
});
