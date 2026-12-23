/**
 * Contract tests: the Teams provider and `post_message` action against an
 * in-process stub of Microsoft Entra ID (token endpoint) and Microsoft Graph.
 * Both origins are hard-coded in the plugin, so the fetch seam redirects them
 * to the stub (see `it-vendor-redirect.ts`); no production change is needed.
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

import { createTeamsActions } from "./automations";
import { teamsProvider } from "./provider";

const logger = createMockLogger() as Logger;
const connectionConfig = {
  tenantId: "tenant-guid-1",
  clientId: "client-1",
  clientSecret: "s3cret",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describeItInProcess("integration-teams: Entra ID + Graph contract (stub)", () => {
  let stub: TestHttpServer;
  let redirect: ReturnType<typeof createVendorRedirect>;
  const realFetch = globalThis.fetch;

  beforeAll(() => {
    stub = startTestHttpServer();
    redirect = createVendorRedirect({
      routes: {
        "https://login.microsoftonline.com": stub.url,
        "https://graph.microsoft.com": stub.url,
      },
    });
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

  /** Token endpoint + Graph in one handler; override Graph via `graph`. */
  const handler =
    ({ graph }: { graph?: (request: Request) => Response | Promise<Response> } = {}) =>
    (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname === "/tenant-guid-1/oauth2/v2.0/token") {
        return json({ token_type: "Bearer", expires_in: 3599, access_token: "graph-token" });
      }
      return graph ? graph(request) : new Response("not found", { status: 404 });
    };

  const ctx = () => {
    const store = {
      getConnectionForProvider: async () => ({
        id: "conn-1",
        providerId: "teams",
        name: "Teams",
        config: connectionConfig,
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
  const postMessage = () => createTeamsActions().find((a) => a.id === "post_message")!;
  const config = {
    connectionId: "conn-1",
    teamId: "team-1",
    channelId: "19:chan@thread.tacv2",
    title: "Checkout down",
    body: "**p95** above 5s",
  };

  it("requests an app token with the client-credentials grant, form-encoded, for the tenant", async () => {
    stub.setHandler(handler({ graph: () => json({ id: "m1" }, 201) }));
    await postMessage().execute({ ...ctx(), config: config as never });
    const token = stub.requests[0]!;
    expect(redirect.intended[0]).toBe("https://login.microsoftonline.com/tenant-guid-1/oauth2/v2.0/token");
    expect(token.method).toBe("POST");
    expect(token.headers["content-type"]).toContain("application/x-www-form-urlencoded");
    const form = new URLSearchParams(token.body);
    expect(Object.fromEntries(form)).toEqual({
      client_id: "client-1",
      client_secret: "s3cret",
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    });
  });

  it("posts an Adaptive Card to /v1.0/teams/{team}/channels/{channel}/messages with the bearer token", async () => {
    stub.setHandler(handler({ graph: () => json({ id: "1700000000000" }, 201) }));
    const result = await postMessage().execute({ ...ctx(), config: config as never });
    expect(result).toMatchObject({
      success: true,
      externalId: "1700000000000",
      artifact: { messageId: "1700000000000", teamId: "team-1", channelId: "19:chan@thread.tacv2" },
    });
    const post = stub.requests[1]!;
    expect(redirect.intended[1]).toBe(
      "https://graph.microsoft.com/v1.0/teams/team-1/channels/19:chan@thread.tacv2/messages",
    );
    expect(post.method).toBe("POST");
    expect(post.headers.authorization).toBe("Bearer graph-token");
    expect(post.headers["content-type"]).toBe("application/json");
    const body = post.json as {
      body: { contentType: string; content: string };
      attachments: Array<{ id: string; contentType: string; content: string }>;
    };
    expect(body.body).toEqual({ contentType: "html", content: '<attachment id="adaptiveCard"></attachment>' });
    expect(body.attachments).toHaveLength(1);
    expect(body.attachments[0]!.id).toBe("adaptiveCard");
    expect(body.attachments[0]!.contentType).toBe("application/vnd.microsoft.card.adaptive");
    const card = JSON.parse(body.attachments[0]!.content) as {
      type: string;
      version: string;
      body: Array<{ type: string; text: string; weight?: string; size?: string; wrap?: boolean }>;
    };
    expect(card.type).toBe("AdaptiveCard");
    expect(card.version).toBe("1.4");
    expect(card.body).toEqual([
      { type: "TextBlock", text: "Checkout down", weight: "bolder", size: "large", wrap: true },
      { type: "TextBlock", text: "**p95** above 5s", wrap: true },
    ]);
  });

  it("fails with the token endpoint's status and body when the client secret is wrong", async () => {
    stub.setHandler(() =>
      json({ error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided." }, 401),
    );
    const result = await postMessage().execute({ ...ctx(), config: config as never });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Authentication failed: Token request failed (401)");
    expect(result.error).toContain("invalid_client");
    expect(stub.requests).toHaveLength(1);
  });

  it("surfaces Graph's error status and body (403 / 429) without a retry hint", async () => {
    stub.setHandler(
      handler({
        graph: () =>
          json({ error: { code: "TooManyRequests", message: "Throttled" } }, 429),
      }),
    );
    const result = await postMessage().execute({ ...ctx(), config: config as never });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Graph API error (429)");
    expect(result.error).toContain("TooManyRequests");
    // The action does not read Retry-After (documented gap): no retryAfterMs is returned.
    expect(result.retryAfterMs).toBeUndefined();
  });

  it("testConnection authenticates, lists /v1.0/teams and reports the team count", async () => {
    stub.setHandler(
      handler({
        graph: () => json({ value: [{ id: "t1", displayName: "Ops" }, { id: "t2", displayName: "Dev" }] }),
      }),
    );
    const result = await teamsProvider.testConnection!({ config: connectionConfig });
    expect(result).toEqual({ ok: true, message: "Connected successfully. Found 2 team(s)." });
    const list = stub.requests[1]!;
    expect(list.method).toBe("GET");
    expect(list.path).toBe("/v1.0/teams");
    expect(list.headers.authorization).toBe("Bearer graph-token");
  });

  it("testConnection reports the Graph status when the app lacks permission", async () => {
    stub.setHandler(handler({ graph: () => json({ error: { code: "Forbidden" } }, 403) }));
    const result = await teamsProvider.testConnection!({ config: connectionConfig });
    expect(result).toEqual({ ok: false, message: "API access failed: Graph API error: 403" });
  });
});
