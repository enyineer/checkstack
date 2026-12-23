/**
 * Contract tests: the Webex provider and `post_message` action against an
 * in-process stub of the Webex REST API. `https://webexapis.com` is hard-coded
 * in the plugin, so the fetch seam redirects it to the stub (see
 * `it-vendor-redirect.ts`); no production change is needed.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import {
  createMockLogger,
  createMockRpcClient,
  createVendorRedirect,
  describeItInProcess,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import type { ServiceRef } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { connectionStoreRef, type ConnectionStore } from "@checkstack/integration-backend-api";

import { createWebexActions } from "./automations";
import { webexProvider } from "./provider";

const logger = createMockLogger() as Logger;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

describeItInProcess("integration-webex: Webex REST contract (stub)", () => {
  let stub: TestHttpServer;
  let redirect: ReturnType<typeof createVendorRedirect>;
  const realFetch = globalThis.fetch;

  beforeAll(() => {
    stub = startTestHttpServer();
    redirect = createVendorRedirect({ routes: { "https://webexapis.com": stub.url } });
    globalThis.fetch = redirect.fetch;
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await stub.stop();
  });
  afterEach(() => {
    stub.clear();
    redirect.intended.length = 0;
  });

  const ctx = () => {
    const store = {
      getConnectionForProvider: async () => ({
        id: "conn-1",
        providerId: "webex",
        name: "Webex",
        config: { botToken: "bot-token-1" },
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    } as unknown as ConnectionStore;
    return {
      runId: "r",
      automationId: "a",
      contextKey: null,
      logger,
      getService: async <T,>(ref: ServiceRef<T>): Promise<T> => {
        if (ref.id === connectionStoreRef.id) return store as unknown as T;
        throw new Error(`unstubbed service ${ref.id}`);
      },
      rpcClient: createMockRpcClient(),
      consumedArtifacts: {},
    };
  };
  const postMessage = () => createWebexActions().find((a) => a.id === "post_message")!;
  const config = { connectionId: "conn-1", roomId: "Y2lzY29zcGFyazovL3Jvb20", markdown: "**Checkout** is down" };

  it("POSTs {roomId, markdown} to /v1/messages with the bot bearer token and returns the message id", async () => {
    stub.setHandler(() =>
      json({
        id: "Y2lzY29zcGFyazovL21lc3NhZ2U",
        roomId: config.roomId,
        markdown: config.markdown,
        created: "2026-12-16T10:00:00.000Z",
      }),
    );
    const result = await postMessage().execute({ ...ctx(), config: config as never });
    expect(result).toMatchObject({
      success: true,
      externalId: "Y2lzY29zcGFyazovL21lc3NhZ2U",
      artifact: { messageId: "Y2lzY29zcGFyazovL21lc3NhZ2U", roomId: config.roomId },
    });
    const req = stub.requests[0]!;
    expect(redirect.intended[0]).toBe("https://webexapis.com/v1/messages");
    expect(req.method).toBe("POST");
    expect(req.headers.authorization).toBe("Bearer bot-token-1");
    expect(req.headers["content-type"]).toBe("application/json");
    expect(req.json).toEqual({ roomId: config.roomId, markdown: config.markdown });
  });

  it("surfaces Webex's error status and body (401 bad token)", async () => {
    stub.setHandler(() =>
      json({ message: "The access token is invalid.", errors: [{ description: "The access token is invalid." }], trackingId: "ROUTER_1" }, 401),
    );
    const result = await postMessage().execute({ ...ctx(), config: config as never });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Webex API error (401)");
    expect(result.error).toContain("The access token is invalid.");
  });

  it("reports a 429 with Webex's body (no automatic retry hint is implemented)", async () => {
    stub.setHandler(() => json({ message: "Too many requests" }, 429, { "Retry-After": "15" }));
    const result = await postMessage().execute({ ...ctx(), config: config as never });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Webex API error (429)");
    expect(result.retryAfterMs).toBeUndefined();
  });

  it("fails with a transport error when the API is unreachable", async () => {
    const dead = startTestHttpServer();
    const deadUrl = dead.url;
    await dead.stop();
    const live = redirect.routes["https://webexapis.com"];
    redirect.routes["https://webexapis.com"] = deadUrl;
    try {
      const result = await postMessage().execute({ ...ctx(), config: config as never });
      expect(result.ok).toBe(false);
    } finally {
      redirect.routes["https://webexapis.com"] = live!;
    }
  });

  it("testConnection GETs /v1/people/me and reports the bot's display name", async () => {
    stub.setHandler(() => json({ id: "bot-1", displayName: "Checkstack Bot", type: "bot" }));
    const result = await webexProvider.testConnection!({ config: { botToken: "bot-token-1" } });
    expect(result).toEqual({ ok: true, message: "Connected as bot: Checkstack Bot" });
    const req = stub.requests[0]!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/people/me");
    expect(req.headers.authorization).toBe("Bearer bot-token-1");
  });

  it("testConnection reports failure when the token is rejected", async () => {
    stub.setHandler(() => json({ message: "unauthorized" }, 401));
    const result = await webexProvider.testConnection!({ config: { botToken: "bad" } });
    expect(result).toEqual({ ok: false, message: "Connection failed: Webex API error: 401" });
  });

  it("lists group spaces for the room picker via GET /v1/rooms?type=group&max=100", async () => {
    stub.setHandler(() =>
      json({ items: [{ id: "room-1", title: "Ops space", type: "group" }] }),
    );
    const options = await webexProvider.getConnectionOptions?.({
      resolverName: "roomOptions",
      connectionId: "conn-1",
      context: {},
      getConnectionWithCredentials: async () => ({
        id: "conn-1",
        providerId: "webex",
        name: "Webex",
        config: { botToken: "bot-token-1" },
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    } as never);
    expect(options).toEqual([{ value: "room-1", label: "Ops space" }]);
    expect(stub.requests[0]!.path).toBe("/v1/rooms?type=group&max=100");
    expect(stub.requests[0]!.headers.authorization).toBe("Bearer bot-token-1");
  });
});
