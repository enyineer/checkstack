/**
 * Contract tests: the Pushover strategy against an in-process stub of the
 * Pushover Message API. `api.pushover.net` is hard-coded and called with the
 * global `fetch`, so the fetch seam redirects it to the stub
 * (`it-vendor-redirect.ts`); the intended URL stays assertable.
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

import {
  EMERGENCY_EXPIRE_SECONDS,
  EMERGENCY_RETRY_SECONDS,
  pushoverStrategy,
} from "./index";

const logger = createMockLogger() as Logger;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const notification: NotificationPayload = {
  title: "Checkout down",
  body: "p95 above **5s**",
  importance: "info",
  type: "healthcheck.alert",
  action: { label: "Open incident", url: "https://checkstack.example.test/incidents/1" },
  fields: [{ name: "Region", value: "eu" }],
  source: "Incidents",
  timestamp: "2026-12-16T09:59:00.000Z",
};

describeItInProcess("notification-pushover: Pushover Message API contract (stub)", () => {
  let stub: TestHttpServer;
  let redirect: ReturnType<typeof createVendorRedirect>;
  const realFetch = globalThis.fetch;

  beforeAll(() => {
    stub = startTestHttpServer();
    redirect = createVendorRedirect({ routes: { "https://api.pushover.net": stub.url } });
    globalThis.fetch = redirect.fetch;
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await stub.stop();
  });
  afterEach(() => {
    stub.clear();
    redirect.intended.length = 0;
    stub.setHandler(() => json({ status: 1, request: "req-default" }));
  });

  const send = ({
    override = {},
    apiToken = "app-token-1",
    userKey = "user-key-1",
  }: { override?: Partial<NotificationPayload>; apiToken?: string; userKey?: string } = {}) =>
    pushoverStrategy.send({
      user: { userId: "u1" },
      contact: userKey,
      notification: { ...notification, ...override },
      strategyConfig: { apiToken },
      userConfig: { userKey },
      layoutConfig: undefined,
      logger,
    });

  it("POSTs /1/messages.json with token, user, HTML message, link, timestamp and the request id as externalId", async () => {
    stub.setHandler(() => json({ status: 1, request: "647d2300-702c-4b38-8b2f-d56326ae460b" }));
    const result = await send();
    expect(result).toEqual({ success: true, externalId: "647d2300-702c-4b38-8b2f-d56326ae460b" });
    const req = stub.requests[0]!;
    expect(redirect.intended[0]).toBe("https://api.pushover.net/1/messages.json");
    expect(req.method).toBe("POST");
    expect(req.headers["content-type"]).toBe("application/json");
    const body = req.json as Record<string, string | number>;
    expect(body.token).toBe("app-token-1");
    expect(body.user).toBe("user-key-1");
    expect(body.html).toBe(1);
    expect(String(body.title)).toContain("Checkout down");
    expect(String(body.message)).toContain("<b>Region:</b> eu");
    expect(String(body.message).length).toBeLessThanOrEqual(1024);
    expect(String(body.title).length).toBeLessThanOrEqual(250);
    expect(body.url).toBe("https://checkstack.example.test/incidents/1");
    expect(body.url_title).toBe("Open incident");
    expect(body.timestamp).toBe(Math.floor(Date.parse("2026-12-16T09:59:00.000Z") / 1000));
    expect(body.priority).toBe(0);
    expect(body.retry).toBeUndefined();
    expect(body.expire).toBeUndefined();
  });

  it("maps importance to priority and adds retry/expire for emergency (2)", async () => {
    await send({ override: { importance: "warning" } });
    await send({ override: { importance: "critical" } });
    const [warning, critical] = stub.requests.map((r) => r.json as Record<string, number>);
    expect(warning!.priority).toBe(1);
    expect(warning!.retry).toBeUndefined();
    expect(critical!.priority).toBe(2);
    expect(critical!.retry).toBe(EMERGENCY_RETRY_SECONDS);
    expect(critical!.expire).toBe(EMERGENCY_EXPIRE_SECONDS);
  });

  it("returns the emergency receipt as externalId", async () => {
    stub.setHandler(() => json({ status: 1, request: "req-1", receipt: "rcpt-9" }));
    expect((await send({ override: { importance: "critical" } })).externalId).toBe("rcpt-9");
  });

  it("keeps an over-long title and body within Pushover's limits so the API never rejects the push", async () => {
    await send({ override: { title: "T".repeat(500), body: "word ".repeat(2000) } });
    const body = stub.requests[0]!.json as { title: string; message: string };
    expect(body.title.length).toBeLessThanOrEqual(250);
    expect(body.message.length).toBeLessThanOrEqual(1024);
  });

  it("fails on HTTP 400 (invalid user key) with the status", async () => {
    stub.setHandler(() =>
      json({ user: "invalid", errors: ["user identifier is invalid"], status: 0, request: "req-x" }, 400),
    );
    expect(await send({ userKey: "bad" })).toEqual({ success: false, failure: "permanent", error: "Failed to send Pushover message: 400" });
  });

  it("fails when Pushover answers 200 with status 0", async () => {
    stub.setHandler(() => json({ status: 0, request: "req-y", errors: ["something"] }));
    expect(await send()).toEqual({ success: false, error: "Pushover API returned error status" });
  });

  it("reports 429 (monthly limit) as a failure with the default retry hint (Pushover sends none)", async () => {
    stub.setHandler(() => json({ errors: ["application is over its monthly limit"], status: 0 }, 429));
    const result = await send();
    expect(result).toEqual({ success: false, failure: "retryable", error: "Failed to send Pushover message: 429", retryAfterMs: 60_000 });
  });

  it("reports a transport failure when Pushover is unreachable", async () => {
    const dead = startTestHttpServer();
    const deadUrl = dead.url;
    await dead.stop();
    const live = redirect.routes["https://api.pushover.net"];
    redirect.routes["https://api.pushover.net"] = deadUrl;
    try {
      const result = await send();
      expect(result.success).toBe(false);
      expect(result.error).toContain("Failed to send Pushover notification");
    } finally {
      redirect.routes["https://api.pushover.net"] = live!;
    }
  });

  it("does not call Pushover without an app token or user key", async () => {
    expect((await send({ apiToken: "" })).error).toBe("Pushover API token not configured");
    expect((await send({ userKey: "" })).error).toBe("User has not configured their Pushover user key");
    expect(stub.requests).toHaveLength(0);
  });
});
