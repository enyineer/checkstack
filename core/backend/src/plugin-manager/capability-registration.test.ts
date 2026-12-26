import { describe, expect, it } from "bun:test";
import { createBackendPlugin } from "@checkstack/backend-api";
import {
  defineCapabilities,
  type CapabilityDefinition,
  testPluginMetadata,
} from "@checkstack/common";
import { registerPlugin } from "./plugin-loader";
import { assertCapabilitiesOwnedBy } from "@checkstack/backend-api/host";
import { createTestHostState } from "./testing";
import type { PendingInit } from "./types";

const own = defineCapabilities({
  plugin: testPluginMetadata({ pluginId: "mine" }),
  capabilities: { view: { title: "View", description: "See.", level: "view", rules: [] } },
});
const other = defineCapabilities({
  plugin: testPluginMetadata({ pluginId: "theirs" }),
  capabilities: { view: { title: "View", description: "See.", level: "view", rules: [] } },
});

describe("assertCapabilitiesOwnedBy", () => {
  it("accepts capabilities owned by the registering plugin", async () => {
    expect(() =>
      assertCapabilitiesOwnedBy({
        pluginId: "mine",
        capabilities: Object.values(own),
      }),
    ).not.toThrow();
  });

  it("rejects capabilities from another plugin namespace", async () => {
    expect(() =>
      assertCapabilitiesOwnedBy({
        pluginId: "mine",
        capabilities: [...Object.values(own), ...Object.values(other)],
      }),
    ).toThrow(/theirs\.view/);
  });
});

describe("env.registerCapabilities (plugin loader)", () => {
  async function load({
    pluginId,
    capabilities,
  }: {
    pluginId: string;
    capabilities: CapabilityDefinition[];
  }) {
    const deps = createTestHostState();
    const plugin = createBackendPlugin({
      metadata: testPluginMetadata({ pluginId }),
      register: (env) => {
        env.registerCapabilities(capabilities);
      },
    });
    const pendingInits: PendingInit[] = [];
    await registerPlugin({
      backendPlugin: plugin,
      pluginPath: "",
      pendingInits,
      providedBy: new Map<string, string>(),
      deps,
    });
    return deps;
  }

  it("collects every plugin's capabilities into one registry", async () => {
    const deps = await load({
      pluginId: "mine",
      capabilities: Object.values(own),
    });
    expect(deps.registeredCapabilities.map((c) => c.id)).toEqual([
      "mine.view",
    ]);
  });

  it("refuses capabilities owned by a different plugin", async () => {
    await expect(
      load({ pluginId: "mine", capabilities: Object.values(other) }),
    ).rejects.toThrow(/another plugin/);
  });
});
