import { describe, expect, it } from "bun:test";
import type { TransportClient } from "@checkstack/common";
import type { HealthCheckCollectorExtensionPoint } from "./collector-registry";
import type { CollectorExecuteParams, CollectorStrategy } from "./collector-strategy";

type FeedClient = TransportClient<{ path: string }, { items: number }>;
interface FeedConfig {
  limit: number;
}
type FeedCollector = CollectorStrategy<FeedClient, FeedConfig>;

const registered: unknown[] = [];
const collectors: HealthCheckCollectorExtensionPoint = {
  register: (collector) => {
    registered.push(collector);
    return { dispose: () => {} };
  },
};

describe("healthcheck.collector registration types", () => {
  it("accepts a collector whose execute reads only what it needs", () => {
    // Compiling is the test: naming only `client` used to fail at `register`
    // with a variance error about the transport client.
    const base = { id: "feed" } as unknown as Omit<FeedCollector, "execute">;
    collectors.register({
      ...base,
      execute: async ({ client }: { client: FeedClient }) => {
        const { items } = await client.exec({ path: "/" });
        return { result: { items } };
      },
    });
    collectors.register({
      ...base,
      execute: async ({ config }: CollectorExecuteParams<FeedConfig, FeedClient>) => ({
        result: { limit: config.limit },
      }),
    });
    expect(registered).toHaveLength(2);
  });
});
