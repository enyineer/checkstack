import { testPluginMetadata } from "@checkstack/common";
/**
 * Provider registry behaviour tests — scoped to connection-management
 * after the Automation Platform migration. Subscription / delivery
 * concerns moved to the trigger / action registries on the automation
 * side; the integration registry now only owns connection schemas.
 */
import { describe, expect, it, beforeEach } from "bun:test";
import { z } from "zod";
import {
  Versioned,
  secret,
  unregisterAllRegistriesByOwner,
} from "@checkstack/backend-api";
import {
  createIntegrationProviderRegistry,
  type IntegrationProviderRegistry,
} from "./provider-registry";
import type { IntegrationProvider } from "@checkstack/integration-backend-api";
import { eraseIntegrationProvider } from "./erase-provider";

const testPlugin = testPluginMetadata({ pluginId: "test-plugin" });

const sampleConnectionSchema = z.object({
  apiKey: secret({ id: "apiKey" }).max(200).describe("API key"),
});

type SampleConnection = z.infer<typeof sampleConnectionSchema>;

const sampleProvider: IntegrationProvider<SampleConnection> = {
  id: "sample",
  label: "Sample",
  description: "Sample provider for tests",
  icon: "Webhook",
  config: new Versioned({
    version: 1,
    schema: sampleConnectionSchema,
  }),
};

describe("IntegrationProviderRegistry", () => {
  let registry: IntegrationProviderRegistry;
  beforeEach(() => {
    registry = createIntegrationProviderRegistry();
  });

  it("namespaces ids by plugin", () => {
    registry.register(eraseIntegrationProvider(sampleProvider), testPlugin);
    const registered = registry.getProvider("test-plugin.sample");
    expect(registered).toBeDefined();
    expect(registered?.qualifiedId).toBe("test-plugin.sample");
    expect(registered?.ownerPluginId).toBe("test-plugin");
  });

  it("returns all registered providers", () => {
    registry.register(eraseIntegrationProvider(sampleProvider), testPlugin);
    registry.register(
      eraseIntegrationProvider({ ...sampleProvider, id: "other" }),
      testPlugin,
    );
    expect(registry.getProviders()).toHaveLength(2);
  });

  it("reports presence via hasProvider", () => {
    registry.register(eraseIntegrationProvider(sampleProvider), testPlugin);
    expect(registry.hasProvider("test-plugin.sample")).toBe(true);
    expect(registry.hasProvider("test-plugin.missing")).toBe(false);
  });

  it("exposes the connection JSON schema", () => {
    registry.register(eraseIntegrationProvider(sampleProvider), testPlugin);
    const schema = registry.getProviderConnectionSchema("test-plugin.sample");
    expect(schema).toBeDefined();
    expect((schema as Record<string, unknown>).type).toBe("object");
  });

  it("returns undefined for a provider that is not registered", () => {
    expect(
      registry.getProviderConnectionSchema("test-plugin.missing"),
    ).toBeUndefined();
  });

  it("finds the registered provider by its typed definition", () => {
    const erased = eraseIntegrationProvider(sampleProvider);
    registry.register(erased, testPlugin);
    expect(registry.getProviderByDefinition(sampleProvider)?.qualifiedId).toBe(
      "test-plugin.sample",
    );
    expect(
      registry.getProviderByDefinition({ ...sampleProvider }),
    ).toBeUndefined();
  });

  it("throws on a duplicate provider id, naming both plugins", () => {
    registry.register(eraseIntegrationProvider(sampleProvider), testPlugin);
    expect(() =>
      registry.register(eraseIntegrationProvider(sampleProvider), testPluginMetadata({
        pluginId: "test-plugin",
      })),
    ).toThrow("test-plugin");
    // Different plugins never collide: ids are namespaced.
    registry.register(eraseIntegrationProvider(sampleProvider), testPluginMetadata({
      pluginId: "other-plugin",
    }));
    expect(registry.getProviders()).toHaveLength(2);
  });

  it("removes an uninstalled plugin's providers and their derived state", () => {
    const erased = eraseIntegrationProvider(sampleProvider);
    registry.register(erased, testPlugin);
    const otherDefinition = { ...sampleProvider };
    registry.register(eraseIntegrationProvider(otherDefinition), testPluginMetadata({
      pluginId: "other-plugin",
    }));
    unregisterAllRegistriesByOwner({ pluginId: "test-plugin" });
    expect(registry.hasProvider("test-plugin.sample")).toBe(false);
    expect(registry.getProvider("test-plugin.sample")).toBeUndefined();
    expect(
      registry.getProviderConnectionSchema("test-plugin.sample"),
    ).toBeUndefined();
    expect(registry.getProviderByDefinition(sampleProvider)).toBeUndefined();
    expect(registry.getProviderByDefinition(otherDefinition)?.qualifiedId).toBe(
      "other-plugin.sample",
    );
    expect(registry.getProviders().map((p) => p.qualifiedId)).toEqual([
      "other-plugin.sample",
    ]);
  });
});
