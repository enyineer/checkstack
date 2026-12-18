/**
 * Contract tests: the Webex strategy against an in-process stub of the Webex
 * Messages API. `webexapis.com` is hard-coded and called with the global
 * `fetch`, so the fetch seam redirects it to the stub (`it-vendor-redirect.ts`).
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

import { webexStrategy } from "./index";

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

describeItInProcess("notification-webex: Webex Messages API contract (stub)", () => {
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

  const send = ({
    botToken = "bot-token-1",
    personId = "Y2lzY29zcGFyazovL3VzL1BFT1BMRS9hYmM",
    override = {},
  }: { botToken?: string; personId?: string; override?: Partial<NotificationPayload> } = {}) =>
    webexStrategy.send({
      user: { userId: "u1" },
      contact: personId,
      notification: { ...notification, ...override },
      strategyConfig: { botToken },
      userConfig: { personId },
      layoutConfig: undefined,
      logger,
    });

  it("POSTs /v1/messages with toPersonId and a markdown body, bearer-authenticated by the bot token", async () => {
    stub.setHandler(() =>
      json({ id: "Y2lzY29zcGFyazovL21lc3NhZ2U", toPersonId: "x", markdown: "m", created: "2026-12-16T10:00:00.000Z" }),
    );
    const result = await send();
    expect(result).toEqual({ success: true, externalId: "Y2lzY29zcGFyazovL21lc3NhZ2U" });
    const req = stub.requests[0]!;
    expect(redirect.intended[0]).toBe("https://webexapis.com/v1/messages");
    expect(req.method).toBe("POST");
    expect(req.headers.authorization).toBe("Bearer bot-token-1");
    expect(req.headers["content-type"]).toBe("application/json");
    const body = req.json as { toPersonId: string; markdown: string; roomId?: string };
    expect(body.toPersonId).toBe("Y2lzY29zcGFyazovL3VzL1BFT1BMRS9hYmM");
    expect(body.roomId).toBeUndefined();
    expect(body.markdown).toContain("Checkout down");
    expect(body.markdown).toContain("above **5s**");
    expect(body.markdown).toContain("https://checkstack.example.test/incidents/1");
    expect(body.markdown).toContain("Region");
    expect(body.markdown.length).toBeLessThanOrEqual(7439);
  });

  it("keeps an oversized body inside Webex's 7439-character markdown limit", async () => {
    stub.setHandler(() => json({ id: "m" }));
    await send({ override: { body: "lorem ipsum ".repeat(2000) } });
    expect((stub.requests[0]!.json as { markdown: string }).markdown.length).toBeLessThanOrEqual(7439);
  });

  it("surfaces Webex's status and error body (401 bad token, 404 person not found)", async () => {
    stub.setHandler(() => json({ message: "The access token is invalid.", trackingId: "ROUTER_1" }, 401));
    const unauthorized = await send();
    expect(unauthorized.success).toBe(false);
    expect(unauthorized.error).toContain("Webex API error (401)");
    expect(unauthorized.error).toContain("The access token is invalid.");

    stub.setHandler(() => json({ message: "Unable to post message to room: person not found" }, 404));
    expect((await send()).error).toContain("Webex API error (404)");
  });

  it("reports 429 with the body and the Retry-After hint as retryAfterMs", async () => {
    stub.setHandler(() => json({ message: "Too many requests" }, 429, { "Retry-After": "12" }));
    const result = await send();
    expect(result.success).toBe(false);
    expect(result.error).toContain("Webex API error (429)");
    expect(result.retryAfterMs).toBe(12_000);
  });

  it("truncates the echoed error body to 200 characters", async () => {
    stub.setHandler(() => new Response("e".repeat(1000), { status: 500 }));
    const result = await send();
    expect(result.error).toBe(`Webex API error (500): ${"e".repeat(200)}`);
  });

  it("reports a transport failure when Webex is unreachable", async () => {
    const dead = startTestHttpServer();
    const deadUrl = dead.url;
    await dead.stop();
    const live = redirect.routes["https://webexapis.com"];
    redirect.routes["https://webexapis.com"] = deadUrl;
    try {
      const result = await send();
      expect(result.success).toBe(false);
      expect(result.error).toContain("Failed to send Webex message");
    } finally {
      redirect.routes["https://webexapis.com"] = live!;
    }
  });

  it("does not call Webex without a bot token or person id", async () => {
    expect((await send({ botToken: "" })).error).toBe("Webex bot token not configured");
    expect((await send({ personId: "" })).error).toBe("User has not configured their Webex Person ID");
    expect(stub.requests).toHaveLength(0);
  });
});
