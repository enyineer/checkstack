import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import {
  createBackendPlugin,
  createExtensionPoint,
  type BackendPluginRegistry,
} from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import { createExtensionPointManager } from "./extension-points";
import { registerPlugin } from "./plugin-loader";
import { createTestHostState } from "./testing";
import type { PendingInit } from "./types";

/**
 * The host, not the plugin, says whether a plugin is first-party: registries
 * that reserve a namespace for first-party plugins (GitOps kinds) read
 * `PluginMetadata.firstParty` from what the extension point manager receives.
 */
interface Probe {
  contribute(): void;
}
const probePoint = createExtensionPoint<Probe>({ plugin: { pluginId: "test" }, id: "firstPartyProbe" });

async function metadataSeenByExtensionPoint({
  pluginName,
  claimed,
  runtimeInstalled = false,
}: {
  pluginName: string | undefined;
  claimed?: boolean;
  runtimeInstalled?: boolean;
}): Promise<PluginMetadata | undefined> {
  const manager = createExtensionPointManager();
  let seen: PluginMetadata | undefined;
  const real = manager.getExtensionPoint.bind(manager);
  manager.getExtensionPoint = ((args: { plugin: PluginMetadata }) => {
    seen = args.plugin;
    return real(args as never);
  }) as typeof manager.getExtensionPoint;

  let env: BackendPluginRegistry | undefined;
  const contributor = createBackendPlugin({
    metadata: testPluginMetadata({
      pluginId: "contributor",
      // A plugin cannot vouch for itself.
      ...(claimed === undefined ? {} : { firstParty: claimed }),
    }),
    register: (captured) => {
      env = captured;
    },
  });
  const deps = createTestHostState({ extensionPointManager: manager });
  const pendingInits: PendingInit[] = [];
  await registerPlugin({
    backendPlugin: contributor,
    pluginPath: "/virtual/contributor",
    ...(pluginName === undefined ? {} : { pluginName }),
    runtimeInstalled,
    pendingInits,
    providedBy: new Map(),
    deps,
  });
  if (!env) throw new Error("env was not captured");
  env.getExtensionPoint(probePoint);
  return seen;
}

describe("registerPlugin first-party marking", () => {
  it("marks a @checkstack package first-party", async () => {
    const seen = await metadataSeenByExtensionPoint({
      pluginName: "@checkstack/healthcheck-backend",
    });
    expect(seen?.firstParty).toBe(true);
  });

  it("marks any other package third-party", async () => {
    const seen = await metadataSeenByExtensionPoint({
      pluginName: "@acme/pagerduty-backend",
    });
    expect(seen?.firstParty).toBe(false);
  });

  it("marks a plugin with no package name third-party", async () => {
    const seen = await metadataSeenByExtensionPoint({ pluginName: undefined });
    expect(seen?.firstParty).toBe(false);
  });

  it("marks a @checkstack package somebody installed third-party", async () => {
    // Anybody can write that name into a tarball.
    const seen = await metadataSeenByExtensionPoint({
      pluginName: "@checkstack/healthcheck-extra-backend",
      runtimeInstalled: true,
    });
    expect(seen?.firstParty).toBe(false);
  });

  it("overrides what a plugin claims in its own metadata", async () => {
    const seen = await metadataSeenByExtensionPoint({
      pluginName: "@acme/pagerduty-backend",
      claimed: true,
    });
    expect(seen?.firstParty).toBe(false);
  });
});
