import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { oc } from "@orpc/contract";
import { createClientDefinition, testPluginMetadata } from "@checkstack/common";
import { createVersionedRpcClient } from "./user-rpc-client";

/**
 * Service-to-service clients address the VERSIONED path of the contract the
 * client definition was built against: `${baseUrl}/api/<pluginId>/v<N>/<proc>`.
 */
describe("createVersionedRpcClient", () => {
  const contract = { ping: oc.output(z.object({ ok: z.boolean() })) };

  function capture() {
    const urls: string[] = [];
    const send = async (request: Request): Promise<Response> => {
      urls.push(request.url);
      return Response.json({ json: { ok: true } });
    };
    return { urls, send };
  }

  test("a v1 definition calls /api/<plugin>/v1/<proc>", async () => {
    const { urls, send } = capture();
    const client = createVersionedRpcClient({
      baseUrl: "http://internal:3000",
      send,
    });
    const api = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "vclient" }), contract });
    const typed = client.forPlugin(api) as { ping: () => Promise<unknown> };
    await typed.ping();
    expect(urls[0]).toBe("http://internal:3000/api/vclient/v1/ping");
  });

  test("a v2 definition calls /api/<plugin>/v2/<proc>", async () => {
    const { urls, send } = capture();
    const client = createVersionedRpcClient({
      baseUrl: "http://internal:3000",
      send,
    });
    const api = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "vclient2", apiVersion: 2 }), contract });
    const typed = client.forPlugin(api) as { ping: () => Promise<unknown> };
    await typed.ping();
    expect(urls[0]).toBe("http://internal:3000/api/vclient2/v2/ping");
  });

  test("an explicit version override wins, and clients are cached per version", () => {
    const client = createVersionedRpcClient({ baseUrl: "http://x" });
    const v1 = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "vclient3" }), contract });
    const v2 = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "vclient3" }), contract, version: 2 });
    expect(client.forPlugin(v1)).toBe(client.forPlugin(v1));
    expect(client.forPlugin(v1)).not.toBe(client.forPlugin(v2));
  });
});
