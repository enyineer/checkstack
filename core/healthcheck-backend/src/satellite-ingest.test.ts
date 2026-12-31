import { describe, expect, it } from "bun:test";
import type { InferClient } from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type { HealthRunReaction } from "./queue-executor";
import { ingestSatelliteResult } from "./satellite-ingest";

async function ingest(catalog: { down: boolean }): Promise<HealthRunReaction> {
  const seen: HealthRunReaction[] = [];
  const answer = <T>(value: T) => {
    if (catalog.down) return Promise.reject(new Error("catalog unavailable"));
    return Promise.resolve(value);
  };
  await ingestSatelliteResult({
    input: {
      configId: "c1",
      systemId: "s1",
      environmentId: "e1",
      status: "unhealthy",
      executedAt: new Date(),
      sourceId: "sat-1",
      sourceLabel: "Berlin",
    },
    service: {
      processSatelliteResult: async () => ({
        status: "unhealthy",
        resultRecord: {},
        configName: "Checkout HTTP",
      }),
    } as never,
    cache: {} as never,
    catalogClient: {
      getSystem: () => answer({ id: "s1", name: "Checkout API" }),
      resolveEnvironments: () => answer([{ id: "e1", name: "Production" }]),
    } as unknown as InferClient<typeof CatalogApi>,
    reactToSatelliteRun: async (run) => {
      seen.push(run);
    },
    secretDeps: undefined,
  });
  return seen[0]!;
}

describe("a satellite's result", () => {
  it("is reported with the names of its system and its environment", async () => {
    expect(await ingest({ down: false })).toMatchObject({
      configName: "Checkout HTTP",
      systemName: "Checkout API",
      environmentName: "Production",
    });
  });

  it("is recorded without names, never with ids, while the catalog is down", async () => {
    const run = await ingest({ down: true });
    expect(run.status).toBe("unhealthy");
    expect(run.systemName).toBeUndefined();
    expect(run.environmentName).toBeUndefined();
  });
});
