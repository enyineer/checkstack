import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { createIntegrationConfigValidator } from "./config-registry-validator";

const schema: z.ZodType = z.object({ url: z.string() });

describe("createIntegrationConfigValidator", () => {
  const validator = createIntegrationConfigValidator({
    providerRegistry: {
      getProvider: (id) => (id === "jira.jira" ? { qualifiedId: "jira.jira", config: { schema } } : undefined),
      getProviders: () => [{ qualifiedId: "jira.jira", config: { schema } }, { qualifiedId: "webhook.plain", config: { schema } }],
    },
    connectionProviderId: async (id) => (id === "obj-1" ? "jira.jira" : undefined),
  });

  test("serves the config schema of a registered part", () => {
    expect(String(validator.registry.id)).toBe("integration.providers");
    expect(validator.schemaOf({ typeId: "jira.jira" })).toBe(schema);
    expect(validator.schemaOf({ typeId: "missing.part" })).toBeUndefined();
  });

  test("lists the registered part ids", () => {
    expect(validator.typeIds()).toEqual(["jira.jira", "webhook.plain"]);
  });

  test("resolves the part of an existing object", async () => {
    expect(await validator.typeOfObject?.({ objectId: "obj-1" })).toBe("jira.jira");
    expect(await validator.typeOfObject?.({ objectId: "gone" })).toBeUndefined();
  });
});
