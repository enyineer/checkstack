import {
  setOutboundProxyProvider,
  setOutboundTrustProvider,
} from "@checkstack/backend-api/host";
import { describe, expect, it } from "bun:test";
import { coreServices } from "@checkstack/backend-api";
import {
  createTestPlugin,
  provideService,
} from "@checkstack/test-utils-backend";
import {
  outboundProxyContract,
  outboundProxySettings,
} from "@checkstack/outbound-proxy-common";
import {
  outboundNetworkRef,
  pinnedArtifactExtensionPoint,
} from "@checkstack/outbound-proxy-backend-api";
import outboundProxyBackend from "./index";
import { memoryCacheManager } from "./test-support";

function plugin() {
  return createTestPlugin({
    plugin: outboundProxyBackend,
    services: [provideService(coreServices.cacheManager, memoryCacheManager())],
  });
}

describe("outbound-proxy-backend plugin", () => {
  it("registers the settings, its capability and the artifact extension point", () => {
    const t = plugin();

    expect(t.settings.map((s) => s.definition.id)).toContain(
      outboundProxySettings.id,
    );
    expect(t.capabilities.length).toBeGreaterThan(0);
    expect(t.ownedExtensionPoints).toContain(pinnedArtifactExtensionPoint.id);
  });

  it("provides the download service from register() so consumers are ordered after it", () => {
    const t = plugin();

    const provided = t.providedServices.find(
      (entry) => entry.ref.id === outboundNetworkRef.id,
    );
    expect(provided).toBeDefined();
    const service = provided?.impl as { fetchVerified: () => Promise<unknown> };
    // Before init the service refuses instead of silently doing nothing.
    expect(() => service.fetchVerified()).toThrow("not initialized");
  });

  it("serves the outbound network contract and wires the download service in init", async () => {
    const t = plugin();

    try {
      await t.init();

      expect(t.routers.map((router) => router.contract)).toEqual([
        outboundProxyContract,
      ]);
      const provided = t.providedServices.find(
        (entry) => entry.ref.id === outboundNetworkRef.id,
      );
      const service = provided?.impl as
        | {
            fetchVerified: unknown;
            planDownload: unknown;
            externalFetch: unknown;
          }
        | undefined;
      expect(typeof service?.fetchVerified).toBe("function");
      expect(typeof service?.planDownload).toBe("function");
      expect(typeof service?.externalFetch).toBe("function");
    } finally {
      for (const cleanup of t.cleanups)
        await cleanup.run({ reason: "uninstall" });
      setOutboundTrustProvider(undefined);
      setOutboundProxyProvider(undefined);
    }
  });
});
