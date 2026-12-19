import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import type { CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import { buildCoreCollectionHooks } from "./core-collection-hooks";

const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;

describe("buildCoreCollectionHooks().registerSecretValue", () => {
  it("adds a value a collector learned mid-run to the run's secret set, ignoring empty ones", () => {
    const secretValues = new Set<string>(["already-known"]);
    const hooks = buildCoreCollectionHooks({
      configurationId: "cfg",
      collectorRegistry: { getCollector: () => undefined } as unknown as CollectorRegistry,
      logger,
      secretValues,
    });
    hooks.registerSecretValue?.("extracted-token-value");
    hooks.registerSecretValue?.("");
    expect([...secretValues].toSorted()).toEqual(["already-known", "extracted-token-value"]);
  });
});
