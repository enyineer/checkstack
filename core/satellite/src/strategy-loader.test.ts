import { describe, expect, test } from "bun:test";
import { loadStrategies } from "./strategy-loader";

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
      expect(collectorRegistry.getCollectors().length).toBeGreaterThan(0);
    },
    60_000,
  );
});
