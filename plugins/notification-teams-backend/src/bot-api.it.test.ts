/**
 * Contract tests: the Teams (personal chat) strategy against an in-process stub
 * of Microsoft's sign-in and the Bot Framework endpoint for Teams. Both hosts
 * are hard-coded and called with the global `fetch`, so the fetch seam redirects
 * them to the stub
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
import type { Logger } from "@checkstack/common";

import { z } from "zod";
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

const TEAMS = "https://smba.trafficmanager.net";
const LOGIN = "https://login.microsoftonline.com";
const CONVERSATION = "a:1chat";
const OID = "00000000-0000-0000-0000-0000000000aa";
const appToken = `h.${Buffer.from(JSON.stringify({ tid: "tenant-guid" })).toString("base64url")}.s`;

describeItInProcess("notification-teams: Bot Framework contract (stub)", () => {
  let stub: TestHttpServer;
  let redirect: ReturnType<typeof createVendorRedirect>;
  const realFetch = globalThis.fetch;

  beforeAll(() => {
    stub = startTestHttpServer();
    redirect = createVendorRedirect({ routes: { [TEAMS]: stub.url, [LOGIN]: stub.url } });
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

  // Exactly the context the platform builds: the linked account is `contact`.
  const base = {
    user: { userId: "u1" },
    contact: OID,
    strategyConfig: { clientId: "client-1", clientSecret: "s3cret", tenantId: "contoso.example" },
    userConfig: undefined,
    layoutConfig: undefined,
    logger,
  };
  const send = (overrides: Partial<typeof base> = {}) =>
    teamsStrategy.send({ ...base, ...overrides, notification });

  const teams = (
    handlers: { token?: () => Response; chat?: () => Response; message?: () => Response } = {},
  ) =>
    stub.setHandler((request) => {
      const { pathname } = new URL(request.url);
      if (pathname.endsWith("/oauth2/v2.0/token")) {
        return handlers.token?.() ?? json({ token_type: "Bearer", expires_in: 3599, access_token: appToken });
      }
      if (pathname === "/teams/v3/conversations") return handlers.chat?.() ?? json({ id: CONVERSATION }, 201);
      if (pathname.endsWith("/activities")) return handlers.message?.() ?? json({ id: "1700000000001" }, 201);
      return new Response("not found", { status: 404 });
    });

  it("signs in as the app, opens the chat with the person and posts an Adaptive Card", async () => {
    teams();
    expect(await send()).toEqual({ ok: true, externalId: "1700000000001" });
    expect(redirect.intended).toEqual([
      `${LOGIN}/contoso.example/oauth2/v2.0/token`,
      `${TEAMS}/teams/v3/conversations`,
      `${TEAMS}/teams/v3/conversations/${encodeURIComponent(CONVERSATION)}/activities`,
    ]);

    const [token, chat, message] = stub.requests;
    expect(Object.fromEntries(new URLSearchParams(token!.body))).toEqual({
      grant_type: "client_credentials",
      client_id: "client-1",
      client_secret: "s3cret",
      scope: "https://api.botframework.com/.default",
    });
    expect(chat!.headers.authorization).toBe(`Bearer ${appToken}`);
    // The tenant's id comes from the token: the setting may hold a domain name.
    expect(chat!.json).toEqual({
      bot: { id: "28:client-1" },
      members: [{ id: OID }],
      isGroup: false,
      tenantId: "tenant-guid",
      channelData: { tenant: { id: "tenant-guid" } },
    });

    expect(message!.headers.authorization).toBe(`Bearer ${appToken}`);
    const activity = z
      .object({
        type: z.literal("message"),
        summary: z.string(),
        attachments: z.array(
          z.object({
            contentType: z.string(),
            content: z.object({
              type: z.string(),
              version: z.string(),
              body: z.array(z.unknown()),
              actions: z.array(z.unknown()),
            }),
          }),
        ),
      })
      .parse(message!.json);
    expect(activity.summary).toBe("Checkout down");
    expect(activity.attachments).toHaveLength(1);
    expect(activity.attachments[0]!.contentType).toBe("application/vnd.microsoft.card.adaptive");
    const card = activity.attachments[0]!.content;
    expect(card.type).toBe("AdaptiveCard");
    expect(card.version).toMatch(/^1\.\d$/);
    expect(JSON.stringify(card.body)).toContain("Checkout down");
    expect(card.actions).toEqual([
      { type: "Action.OpenUrl", title: "Open incident", url: "https://checkstack.example.test/incidents/1", style: "destructive" },
    ]);
  });

  it("sends a digest card the same way", async () => {
    teams();
    const result = await teamsStrategy.sendDigest!({
      ...base,
      digest: {
        reason: "daily",
        totalCount: 1,
        importance: "info",
        windowStart: "2026-12-15T10:00:00.000Z",
        windowEnd: "2026-12-16T10:00:00.000Z",
        items: [{ title: "Held one", importance: "info", type: "t" }],
      },
    });
    expect(result.ok).toBe(true);
    expect(stub.requests).toHaveLength(3);
    expect(JSON.stringify(stub.requests[2]!.json)).toContain("Held one");
  });

  it("says that the app is not installed when Teams refuses the chat", async () => {
    teams({ chat: () => json({ error: { code: "Forbidden" } }, 403) });
    expect(await send()).toEqual({
      ok: false,
      failure: "permanent",
      error: "The Checkstack app is not installed for this person in Microsoft Teams (403)",
    });
    expect(stub.requests).toHaveLength(2);
  });

  it("names the credentials when Microsoft refuses the sign-in", async () => {
    teams({ token: () => json({ error: "invalid_client" }, 401) });
    const result = await send();
    expect(result).toMatchObject({ ok: false, failure: "permanent" });
    expect(result.error).toContain("client secret");
    expect(stub.requests).toHaveLength(1);
  });

  it("repeats a throttled message after Retry-After", async () => {
    teams({ message: () => json({ error: { code: "TooManyRequests" } }, 429, { "Retry-After": "10" }) });
    expect(await send()).toMatchObject({ ok: false, failure: "retryable", retryAfterMs: 10_000 });
  });

  it("reports a transport failure when Teams is unreachable", async () => {
    teams();
    const dead = startTestHttpServer();
    const deadUrl = dead.url;
    await dead.stop();
    redirect.routes[TEAMS] = deadUrl;
    try {
      expect(await send()).toMatchObject({ ok: false, failure: "retryable" });
    } finally {
      redirect.routes[TEAMS] = stub.url;
    }
  });

  it("calls nobody without a configuration or a connected account", async () => {
    expect((await send({ strategyConfig: { ...base.strategyConfig, clientSecret: "" } })).error).toBe(
      "Microsoft Teams is not configured",
    );
    expect((await send({ contact: "" })).error).toBe("User has not connected their Microsoft account");
    expect(stub.requests).toHaveLength(0);
  });

  it("signs people in at the tenant's v2.0 endpoints", async () => {
    expect(await teamsStrategy.oauth!.endpoints({ config: base.strategyConfig })).toEqual({
      authorizationUrl: `${LOGIN}/contoso.example/oauth2/v2.0/authorize`,
      tokenUrl: `${LOGIN}/contoso.example/oauth2/v2.0/token`,
    });
  });
});
