import { describe, expect, it } from "bun:test";
import {
  defineTransportPlugin,
  testPluginMetadata,
  type TransportClient,
  secret,
  Versioned,
} from "@checkstack/common";
import type { HealthCheckStrategyExtensionPoint } from "./index";
import {
  HealthCheckStrategyBase,
  VersionedAggregated,
  aggregatedCounter,
  baseStrategyConfigSchema,
  mergeCounter,
  type InferAggregatedResult,
} from "./index";
import { StrategyCategory } from "@checkstack/healthcheck-common";
import { z } from "zod";


const pluginMetadata = testPluginMetadata({ pluginId: "acme" });
type Client = TransportClient<{ path: string }, { ok: boolean }>;
const configSchema = baseStrategyConfigSchema.extend({
  url: z.string().max(200).describe("Feed URL"),
  token: secret({ id: "token" }).max(200).describe("Access token"),
});
type Config = z.infer<typeof configSchema>;
const fields = {
  errors: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-chart-priority": 1,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
};

/** A check type with a secret field, the part an own copy of the SDK would leak. */
class FeedStrategy extends HealthCheckStrategyBase<Config, Client, unknown, typeof fields> {
  id = "feed";
  label = "Feed";
  category = StrategyCategory.NETWORKING;
  connectionIsTheCheck = true;
  example = "an entry of the feed";
  transport = defineTransportPlugin<Client>({ pluginMetadata });
  config = new Versioned<Config>({ version: 1, schema: configSchema });
  aggregatedResult = new VersionedAggregated({ version: 1, fields });
  protected async connect() {
    return { client: { exec: async () => ({ ok: true }) }, close: async () => {} };
  }
  mergeResult({ existing }: { existing: InferAggregatedResult<typeof fields> | undefined }) {
    return { errors: mergeCounter({ existing: existing?.errors, increment: false }) };
  }
}

describe("healthcheck.strategy registration types", () => {
  it("accepts a strategy whose mergeResult reads only what it needs", () => {
    // Compiling is the test: leaving `run` out used to fail at `register` with
    // a variance error about the aggregated fields.
    const registered: unknown[] = [];
    const strategies: HealthCheckStrategyExtensionPoint = {
      register: (strategy) => {
        registered.push(strategy);
        return { dispose: () => {} };
      },
    };
    strategies.register(new FeedStrategy());
    expect(registered).toHaveLength(1);
  });
});
