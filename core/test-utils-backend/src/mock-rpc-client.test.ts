import { describe, expect, it } from "bun:test";
import { createClientDefinition, testPluginMetadata } from "@checkstack/common";
import {
  createMockRpcClient,
  mockApi,
  mockClient,
  stubRpcClient,
  type MockRpcCall,
} from "./mock-rpc-client";

const AlphaApi = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "alpha" }), contract: {} });
const BetaApi = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "beta" }), contract: {} });

// The definitions here carry no procedures, so a test implementation is typed
// loosely; real callers get their API's procedure types.
const looseApi = (implementation: Record<string, unknown>) =>
  implementation as never;

describe("createMockRpcClient", () => {
  it("hands back what the test mocked for that API", async () => {
    const rpcClient = createMockRpcClient([
      mockApi(AlphaApi, looseApi({ ping: async () => "pong" })),
    ]);
    const alpha = rpcClient.forPlugin(AlphaApi) as unknown as {
      ping: () => Promise<string>;
    };
    expect(await alpha.ping()).toBe("pong");
  });

  it("keeps APIs apart", () => {
    const rpcClient = createMockRpcClient([
      mockApi(AlphaApi, looseApi({ a: () => "a" })),
      mockApi(BetaApi, looseApi({ b: () => "b" })),
    ]);
    const beta = rpcClient.forPlugin(BetaApi) as unknown as {
      a: () => string;
      b: () => string;
    };
    expect(beta.b()).toBe("b");
    expect(() => beta.a()).toThrow("beta.a");
  });

  it("fails loudly, naming the API and procedure, when a test calls an unmocked one", () => {
    const alpha = createMockRpcClient([
      mockApi(AlphaApi, looseApi({})),
    ]).forPlugin(AlphaApi) as unknown as { missing: () => void };
    expect(() => alpha.missing()).toThrow("alpha.missing");
  });

  it("fails the same way for an API the test never mocked", () => {
    const gamma = createMockRpcClient().forPlugin(BetaApi) as unknown as {
      anything: () => void;
    };
    expect(() => gamma.anything()).toThrow("beta.anything");
  });

  it("can be awaited without being mistaken for a promise", async () => {
    const client = createMockRpcClient().forPlugin(AlphaApi);
    expect(await Promise.resolve(client)).toBe(client);
  });
});

describe("mockClient", () => {
  it("builds the typed client init and handlers receive from `clients`", () => {
    const client = mockClient(
      AlphaApi,
      looseApi({ ping: () => "pong" }),
    ) as unknown as { ping: () => string };
    expect(client.ping()).toBe("pong");
  });
});

describe("call capture", () => {
  it("logs every call across APIs in order, with its arguments", async () => {
    const calls: MockRpcCall[] = [];
    const rpcClient = createMockRpcClient(
      [
        mockApi(AlphaApi, looseApi({ ping: async (n: number) => n + 1 })),
        mockApi(BetaApi, looseApi({ pong: () => "p" })),
      ],
      { calls },
    );
    const alpha = rpcClient.forPlugin(AlphaApi) as unknown as {
      ping: (n: number) => Promise<number>;
    };
    const beta = rpcClient.forPlugin(BetaApi) as unknown as {
      pong: () => string;
    };
    expect(await alpha.ping(1)).toBe(2);
    expect(beta.pong()).toBe("p");
    expect(calls).toEqual([
      { pluginId: "alpha", procedure: "ping", args: [1] },
      { pluginId: "beta", procedure: "pong", args: [] },
    ]);
  });
});

describe("stubRpcClient", () => {
  it("hands back its own fake for any API and keeps extra members", () => {
    const fake = { id: "x" };
    const client = stubRpcClient({ forPlugin: () => fake, spy: 1 });
    expect(client.forPlugin(AlphaApi)).toBe(fake as never);
    expect(client.forPlugin(BetaApi)).toBe(fake as never);
    expect(client.spy).toBe(1);
  });
});
