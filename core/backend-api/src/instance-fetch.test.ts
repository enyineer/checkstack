import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { withCorrelationId } from "./correlation-context";
import { createInstanceFetch } from "./instance-fetch";
import { createUserScopedRpcClient, createVersionedRpcClient } from "./user-rpc-client";
import { CORRELATION_ID_HEADER, createClientDefinition, definePluginMetadata, testPluginMetadata } from "@checkstack/common";
import { oc } from "@orpc/contract";
import { z } from "zod";

/** Real servers: whether a credential leaves is a property of real requests. */
describe("a fetch that carries a Checkstack credential", () => {
  const leaked: string[] = [];
  let instance: ReturnType<typeof Bun.serve>;
  let foreign: ReturnType<typeof Bun.serve>;
  let baseUrl: string;

  beforeAll(() => {
    foreign = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) => {
        leaked.push(
          `${request.headers.get("authorization") ?? ""}${request.headers.get("cookie") ?? ""}`,
        );
        return new Response("foreign");
      },
    });
    instance = Bun.serve({
      port: 0,
      hostname: "localhost",
      fetch: (request) => {
        const { pathname } = new URL(request.url);
        if (pathname.endsWith("/away") || pathname.startsWith("/api/demo")) {
          return Response.redirect(`http://127.0.0.1:${foreign.port}/x`, 307);
        }
        if (pathname === "/moved") return Response.redirect("/here", 302);
        return Response.json({ auth: request.headers.get("authorization") });
      },
    });
    baseUrl = `http://localhost:${instance.port}`;
  });
  afterAll(() => {
    void instance.stop(true);
    void foreign.stop(true);
  });

  it("carries the id of the request that caused it, and none outside a request", async () => {
    const seen: Array<string | null> = [];
    const fetchInstance = createInstanceFetch({
      baseUrl,
      send: async (request) => {
        seen.push(request.headers.get(CORRELATION_ID_HEADER));
        return new Response("{}");
      },
    });
    await withCorrelationId({ correlationId: "req-1", run: () => fetchInstance("/here") });
    await fetchInstance("/here");
    expect(seen).toEqual(["req-1", null]);
  });

  const client = () =>
    createInstanceFetch({
      baseUrl,
      authHeaders: async () => ({ Authorization: "Bearer service" }),
    });

  it("adds the credential to a call to this instance, also after a local redirect", async () => {
    expect(await (await client()("/a")).json()).toEqual({ auth: "Bearer service" });
    expect(await (await client()(`${baseUrl}/moved`)).json()).toEqual({ auth: "Bearer service" });
    expect(
      await (await client()(new Request(`${baseUrl}/a`, { method: "POST", body: "x" }))).json(),
    ).toEqual({ auth: "Bearer service" });
  });

  it("overrides an Authorization header the caller set", async () => {
    const response = await client()("/a", { headers: { authorization: "Bearer mine", "x-keep": "1" } });
    expect(await response.json()).toEqual({ auth: "Bearer service" });
  });

  it("refuses another host before it reads the credential", async () => {
    let read = false;
    const guarded = createInstanceFetch({
      baseUrl,
      authHeaders: async () => {
        read = true;
        return {};
      },
    });
    for (const url of [
      `http://127.0.0.1:${foreign.port}/x`,
      `http://localhost:${foreign.port}/x`,
      "https://api.github.com/x",
      "//evil.example/x",
    ]) {
      await expect(guarded(url)).rejects.toThrow("Refused to send a Checkstack credential");
    }
    expect(read).toBe(false);
  });

  it("does not follow a redirect to another host", async () => {
    await expect(client()("/away")).rejects.toThrow("was not followed");
    await expect(client()("/away", { method: "POST", body: "x" })).rejects.toThrow("was not followed");
  });

  it("protects every RPC client that carries a credential", async () => {
    const DemoApi = createClientDefinition({ plugin: definePluginMetadata(testPluginMetadata({ pluginId: "demo" })), contract: {
        ping: oc.output(z.object({ ok: z.boolean() })),
      } });
    for (const rpc of [
      createUserScopedRpcClient({
        internalUrl: baseUrl,
        forwardHeaders: { cookie: "session=1", authorization: "Bearer user" },
      }),
      createVersionedRpcClient({
        baseUrl,
        authHeaders: async () => ({ Authorization: "Bearer service" }),
      }),
    ]) {
      const demo = rpc.forPlugin(DemoApi) as { ping: () => Promise<unknown> };
      await expect(demo.ping()).rejects.toThrow();
    }
    expect(leaked).toEqual([]);
  });
});
