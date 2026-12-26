import { describe, expect, test } from "bun:test";
import { coreServices, createServiceRef } from "@checkstack/backend-api";
import {
  scriptPackageRootRef,
  type ScriptPackageRootService,
} from "@checkstack/script-packages-backend-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import {
  loadStrategies,
  provideService,
  resolveSatelliteDeps,
} from "./strategy-loader";

const packages: ScriptPackageRootService = {
  resolve: async () => ({ mode: "none" }),
};
const services = [provideService({ ref: scriptPackageRootRef, impl: packages })];

describe("loadStrategies", () => {
  test(
    "loads every strategy and collector plugin through their extension points",
    async () => {
      const warns: string[] = [];
      const logger = {
        info: () => {},
        debug: () => {},
        warn: (msg: string) => void warns.push(msg),
      };

      const { healthCheckRegistry, collectorRegistry } = await loadStrategies({
        logger,
        services,
      });

      // A plugin whose `init` asks for an extension point the satellite does
      // not provide fails to load; none may (this regressed silently once).
      expect(warns.filter((w) => w.startsWith("Failed to load plugin"))).toEqual(
        [],
      );
      const strategyIds = healthCheckRegistry
        .getStrategiesWithMeta()
        .map((s) => s.qualifiedId);
      expect(strategyIds).toContain("healthcheck-http.http");
      expect(strategyIds).toContain("healthcheck-tcp.tcp");
      expect(strategyIds).toContain("healthcheck-script.script");
      expect(collectorRegistry.getCollectors().length).toBeGreaterThan(0);
    },
    60_000,
  );

  test("resolves the deps of a plugin by service ref", () => {
    const logger = createMockLogger();
    expect(
      resolveSatelliteDeps({
        deps: { log: coreServices.logger, packages: scriptPackageRootRef },
        services,
        logger,
      }),
    ).toEqual({ log: logger, packages });
  });

  test("a service the satellite does not have fails the load by name", () => {
    expect(() =>
      resolveSatelliteDeps({
        deps: { other: createServiceRef<object>({ plugin: { pluginId: "acme" }, id: "other" }) },
        services,
        logger: createMockLogger(),
      }),
    ).toThrow('service "acme.other" is not available on a satellite');
  });
});
