/**
 * Contract tests: the Teams (personal chat) strategy against an in-process stub
 * of Microsoft Graph. `graph.microsoft.com` is hard-coded and called with the
 * global `fetch`, so the fetch seam redirects it to the stub
 * (`it-vendor-redirect.ts`).
 */
import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import {
  createMockLogger,
  createVendorRedirect,
  describeItInProcess,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";

import { teamsStrategy } from "./index";

const logger = createMockLogger() as Logger;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const notification: NotificationPayload = {
  title: "Checkout down",
  body: "p95 above **5s**",
  importance: "critical",
  type: "healthcheck.alert",
  action: { label: "Open incident", url: "https://checkstack.example.test/incidents/1" },
  fields: [{ name: "Region", value: "eu" }],
  source: "Incidents",
};

describeItInProcess("notification-teams: Microsoft Graph contract (stub)", () => {
  let stub: TestHttpServer;
  let redirect: ReturnType<typeof createVendorRedirect>;
  const realFetch = globalThis.fetch;

  beforeAll(() => {
    stub = startTestHttpServer();
    redirect = createVendorRedirect({ routes: { "https://graph.microsoft.com": stub.url } });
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

  const send = ({
    config = { clientId: "client-1", clientSecret: "s3cret", tenantId: "tenant-1" },
    oauth = { accessToken: "user-access-token", externalId: "00000000-0000-0000-0000-0000000000aa" },
  }: {
    config?: { clientId?: string; clientSecret?: string; tenantId?: string };
    oauth?: { accessToken?: string; externalId?: string };
  } = {}) =>
    teamsStrategy.send({
      user: { userId: "u1" },
      contact: "",
      notification,
      strategyConfig: config as never,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
      ...oauth,
    } as never);

  const graph = (handlers: { chat?: () => Response; message?: () => Response } = {}) =>
    stub.setHandler((request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/v1.0/chats") return handlers.chat?.() ?? json({ id: "19:chat-1@unq.gbl.spaces" }, 201);
      if (pathname.endsWith("/messages")) return handlers.message?.() ?? json({ id: "1700000000001" }, 201);
      return new Response("not found", { status: 404 });
    });

  it("creates the 1:1 chat bound to the user's object id, then posts an Adaptive Card to it", async () => {
    graph();
    const result = await send();
    expect(result).toEqual({ success: true, externalId: "1700000000001" });

    const [chat, message] = stub.requests;
    expect(redirect.intended).toEqual([
      "https://graph.microsoft.com/v1.0/chats",
      "https://graph.microsoft.com/v1.0/chats/19:chat-1@unq.gbl.spaces/messages",
    ]);
    expect(chat!.method).toBe("POST");
    expect(chat!.headers.authorization).toBe("Bearer user-access-token");
    expect(chat!.json).toEqual({
      chatType: "oneOnOne",
      members: [
        {
          "@odata.type": "#microsoft.graph.aadUserConversationMember",
          roles: ["owner"],
          "user@odata.bind": "https://graph.microsoft.com/v1.0/users('00000000-0000-0000-0000-0000000000aa')",
        },
      ],
    });

    expect(message!.method).toBe("POST");
    expect(message!.headers.authorization).toBe("Bearer user-access-token");
    const body = message!.json as {
      body: { contentType: string; content: string };
      attachments: Array<{ id: string; contentType: string; content: string }>;
    };
    expect(body.body).toEqual({ contentType: "html", content: '<attachment id="adaptiveCard"></attachment>' });
    expect(body.attachments[0]).toMatchObject({ id: "adaptiveCard", contentType: "application/vnd.microsoft.card.adaptive" });
    const card = JSON.parse(body.attachments[0]!.content) as {
      type: string;
      version: string;
      body: unknown[];
      actions?: Array<{ type: string; title: string; url: string; style?: string }>;
    };
    expect(card.type).toBe("AdaptiveCard");
    expect(card.version).toMatch(/^1\.\d$/);
    expect(JSON.stringify(card.body)).toContain("Checkout down");
    expect(card.actions).toEqual([
      { type: "Action.OpenUrl", title: "Open incident", url: "https://checkstack.example.test/incidents/1", style: "destructive" },
    ]);
  });

  it("sends a digest card through the same chat endpoints", async () => {
    graph();
    const result = await teamsStrategy.sendDigest!({
      user: { userId: "u1" },
      contact: "",
      digest: {
        reason: "daily",
        totalCount: 1,
        importance: "info",
        windowStart: "2026-12-15T10:00:00.000Z",
        windowEnd: "2026-12-16T10:00:00.000Z",
        items: [{ title: "Held one", importance: "info", type: "t" }],
      },
      strategyConfig: { clientId: "c", clientSecret: "s", tenantId: "t" },
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
      accessToken: "user-access-token",
      externalId: "oid-1",
    } as never);
    expect(result.success).toBe(true);
    expect(stub.requests.map((r) => r.path)).toEqual(["/v1.0/chats", "/v1.0/chats/19:chat-1@unq.gbl.spaces/messages"]);
    expect(JSON.stringify(stub.requests[1]!.json)).toContain("Held one");
  });

  it("fails with the Graph status when the chat cannot be created (403 missing Chat.ReadWrite)", async () => {
    graph({ chat: () => json({ error: { code: "Forbidden" } }, 403) });
    expect(await send()).toEqual({ success: false, failure: "permanent", error: "Failed to create Teams chat: 403" });
    expect(stub.requests).toHaveLength(1);
  });

  it("fails with the Graph status when the message is rejected (429 throttled) and honors Retry-After", async () => {
    graph({ message: () => json({ error: { code: "TooManyRequests" } }, 429, { "Retry-After": "10" }) });
    const result = await send();
    expect(result).toEqual({ success: false, failure: "retryable", error: "Failed to send Teams message: 429", retryAfterMs: 10_000 });
  });

  it("reports a transport failure when Graph is unreachable", async () => {
    const dead = startTestHttpServer();
    const deadUrl = dead.url;
    await dead.stop();
    const live = redirect.routes["https://graph.microsoft.com"];
    redirect.routes["https://graph.microsoft.com"] = deadUrl;
    try {
      const result = await send();
      expect(result.success).toBe(false);
      expect(result.error).toContain("Failed to send Teams notification");
    } finally {
      redirect.routes["https://graph.microsoft.com"] = live!;
    }
  });

  it("does not call Graph without OAuth configuration or a connected account", async () => {
    expect((await send({ config: { tenantId: "t" } })).error).toBe("Microsoft Teams OAuth not configured");
    expect((await send({ oauth: {} })).error).toBe("User has not connected their Microsoft account");
    expect((await send({ oauth: { accessToken: "t" } })).error).toBe("Could not determine user's Microsoft ID");
    expect(stub.requests).toHaveLength(0);
  });

  describe("OAuth endpoints", () => {
    const oauth = teamsStrategy.oauth!;
    it("targets the tenant's v2.0 authorize and token endpoints, defaulting to `common`", async () => {
      expect(await oauth.endpoints({ config: { tenantId: "tenant-1" } as never })).toEqual({
        authorizationUrl: "https://login.microsoftonline.com/tenant-1/oauth2/v2.0/authorize",
        tokenUrl: "https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token",
      });
      expect((await oauth.endpoints({ config: {} as never })).tokenUrl).toBe(
        "https://login.microsoftonline.com/common/oauth2/v2.0/token",
      );
      expect(oauth.scopes).toEqual(["Chat.ReadWrite", "User.Read", "offline_access"]);
    });

    it("extracts the user's object id from the id_token `oid` claim", () => {
      const payload = Buffer.from(JSON.stringify({ oid: "oid-123", sub: "sub-9" })).toString("base64url");
      const response = { id_token: `x.${payload}.y`, access_token: "at" };
      expect(oauth.parseTokenResponse({ response }).externalId).toBe("oid-123");
    });
  });
});
