import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineCollectorResult, Versioned } from "@checkstack/common";
import { aggregatedCounter, VersionedAggregated } from "./aggregated-result";
import { mergeCounter } from "./incremental-aggregation";
import { baseStrategyConfigSchema } from "./base-strategy-config";
import { HealthCheckStrategyBase, type ConnectedClient } from "./health-check";
import type { CollectorStrategy } from "./collector-strategy";
import {
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/common";

type PingClient = TransportClient<{ host: string }, { alive: boolean }>;
type ShellClient = TransportClient<{ command: string }, { exitCode: number }>;

const pingTransport = defineTransportPlugin<PingClient>({
  pluginMetadata: { pluginId: "ping" },
});
const shellTransport = defineTransportPlugin<ShellClient>({
  pluginMetadata: { pluginId: "shell" },
});

const pingConfigSchema = baseStrategyConfigSchema.extend({
  host: z.string().min(1),
});
type PingConfig = z.infer<typeof pingConfigSchema>;

const aggregatedFields = {
  aliveCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-anomaly-enabled": false,
  }),
};

class PingStrategy extends HealthCheckStrategyBase<
  PingConfig,
  PingClient,
  { alive: boolean },
  typeof aggregatedFields
> {
  id = "ping";
  category = "other" as const;
  connectionIsTheCheck = true;
  example = "a host to ping";
  label = "Ping";
  config = new Versioned({ version: 1, schema: pingConfigSchema });
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: aggregatedFields,
  });
  transport = pingTransport;
  connectedWith: PingConfig[] = [];

  protected async connect({
    config,
  }: {
    config: PingConfig;
  }): Promise<ConnectedClient<PingClient>> {
    this.connectedWith.push(config);
    return {
      client: { exec: async () => ({ alive: true }) },
      close: async () => {},
    };
  }

  mergeResult({
    existing,
    run: newRun,
  }: {
    existing: { aliveCount: ReturnType<typeof mergeCounter> } | undefined;
    run: { metadata?: { alive: boolean } };
  }) {
    return {
      aliveCount: mergeCounter({
        existing: existing?.aliveCount,
        increment: newRun.metadata?.alive ?? false,
      }),
    };
  }
}

describe("HealthCheckStrategyBase", () => {
  it("validates the stored config (defaults applied) before connect", async () => {
    const strategy = new PingStrategy();
    await strategy.createClient({ config: { host: "example.com" } });
    expect(strategy.connectedWith).toEqual([
      { host: "example.com", timeout: 30_000 },
    ]);
  });

  it("never connects with a config its schema rejects", async () => {
    const strategy = new PingStrategy();
    await expect(
      strategy.createClient({ config: { host: 5 } }),
    ).rejects.toThrow();
    expect(strategy.connectedWith).toEqual([]);
  });

  it("still connects with a stored value above a limit that a later release tightened", async () => {
    const strategy = new PingStrategy();
    await strategy.createClient({ config: { host: "example.com", timeout: 700_000 } });
    expect(strategy.connectedWith).toEqual([{ host: "example.com", timeout: 700_000 }]);
  });
});

describe("type level: collectors are checked against their strategy and fields", () => {
  it("rejects a mismatched transport ref or aggregate shape", () => {
    const base = {
      id: "c",
      label: "C",
      instanceNoun: { singular: "check", plural: "checks" },
      config: new Versioned({ version: 1, schema: z.object({}) }),
      result: new Versioned({
        version: 1,
        schema: z.object({ alive: z.boolean() }),
      }),
      aggregatedResult: new VersionedAggregated({
        version: 1,
        fields: aggregatedFields,
      }),
      resultContract: defineCollectorResult({
        schema: z.object({ alive: z.boolean() }),
        assertable: { alive: { label: "Alive", symptom: "had an unexpected value", kind: "boolean" } },
      }),
      execute: async () => ({ result: { alive: true } }),
    };

    const ok: CollectorStrategy<
      PingClient,
      Record<string, never>,
      { alive: boolean },
      typeof aggregatedFields
    > = {
      ...base,
      supportedPlugins: [pingTransport],
      mergeResult: ({ existing, run }) => ({
        aliveCount: mergeCounter({
          existing: existing?.aliveCount,
          increment: run.metadata?.alive ?? false,
        }),
      }),
    };
    expect(ok.supportedPlugins[0]?.pluginId).toBe("ping");

    const wrongTransport: CollectorStrategy<
      PingClient,
      Record<string, never>,
      { alive: boolean },
      typeof aggregatedFields
    > = {
      ...base,
      // @ts-expect-error a shell strategy hands collectors a different client
      supportedPlugins: [shellTransport],
      mergeResult: ({ existing, run }) => ({
        aliveCount: mergeCounter({
          existing: existing?.aliveCount,
          increment: run.metadata?.alive ?? false,
        }),
      }),
    };

    const wrongAggregate: CollectorStrategy<
      PingClient,
      Record<string, never>,
      { alive: boolean },
      typeof aggregatedFields
    > = {
      ...base,
      supportedPlugins: [pingTransport],
      // @ts-expect-error `aliveTotal` is not one of the declared aggregated fields
      mergeResult: () => ({ aliveTotal: 1 }),
    };
    expect([wrongTransport, wrongAggregate]).toHaveLength(2);
  });
});
