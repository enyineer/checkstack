import { describe, expect, it } from "bun:test";
import { createClientDefinition } from "@checkstack/common";
import { createMockRpcClient, mockApi, mockClient } from "./mock-rpc-client";

const AlphaApi = createClientDefinition({}, { pluginId: "alpha" });
const BetaApi = createClientDefinition({}, { pluginId: "beta" });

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
