/**
 * Real-HTTP tests: the webhook notification strategy against an in-process
 * receiver. The SSRF guard denies loopback (also as an IP literal), so the
 * receiver is addressed as `RECEIVER_NAME` and the strategy's `egress` seam
 * resolves that name to a public IP for the guard and connects it to the real
 * 127.0.0.1 receiver over real HTTP.
 */
import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { createHmac } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import {
  createMockLogger,
  describeItInProcess,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";

import { createWebhookStrategy } from "./index";

const logger = createMockLogger() as Logger;
const RECEIVER_NAME = "hooks.it.example";

describeItInProcess("notification-webhook: real HTTP receiver", () => {
  let receiver: TestHttpServer;
  let target: string;
  let strategy: ReturnType<typeof createWebhookStrategy>;

  beforeAll(() => {
    receiver = startTestHttpServer();
    target = `http://${RECEIVER_NAME}:${receiver.port}`;
    strategy = createWebhookStrategy({
      egress: {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: ((input: RequestInfo | URL, init?: RequestInit) =>
          fetch(String(input).replace(RECEIVER_NAME, "127.0.0.1"), init)) as typeof fetch,
      },
    });
  });
  afterAll(async () => {
    await receiver.stop();
  });
  afterEach(() => {
    receiver.clear();
    receiver.setHandler(() => new Response("ok"));
  });

  const send = ({
    notification,
    path = "/hook",
    signingSecret,
    timeoutSeconds = 5,
    url,
  }: {
    notification: NotificationPayload;
    path?: string;
    signingSecret?: string;
    timeoutSeconds?: number;
    url?: string;
  }) => {
    const contact = url ?? `${target}${path}`;
    return strategy.send({
      user: { userId: "u1" },
      contact,
      notification,
      strategyConfig: { timeoutSeconds } as never,
      userConfig: { url: contact, signingSecret },
      layoutConfig: undefined,
      logger,
    });
  };

  const notification: NotificationPayload = {
    title: "Checkout down",
    body: "p95 above **5s**",
    importance: "critical",
    type: "healthcheck.alert",
    action: { label: "Open", url: "https://checkstack.example.test/i/1" },
    subjects: [{ kind: "catalog.system", id: "s1", name: "Checkout", status: "unhealthy" }],
    source: "Health checks",
    fields: [{ name: "Region", value: "eu", inline: true }],
    timestamp: "2026-12-16T09:59:00.000Z",
  };

  it("POSTs the versioned JSON envelope with JSON content type and user agent", async () => {
    const result = await send({ notification });
    expect(result).toEqual({ success: true });
    const req = receiver.requests[0]!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/hook");
    expect(req.headers["content-type"]).toBe("application/json");
    expect(req.headers["user-agent"]).toBe("Checkstack-Webhook/1.0");
    expect(req.headers["x-checkstack-signature"]).toBeUndefined();
    expect(req.json).toMatchObject({
      version: 1,
      type: "healthcheck.alert",
      title: "Checkout down",
      body: "p95 above **5s**",
      importance: "critical",
      action: { label: "Open", url: "https://checkstack.example.test/i/1" },
      subjects: [{ kind: "catalog.system", id: "s1", name: "Checkout", status: "unhealthy" }],
      source: "Health checks",
      fields: [{ name: "Region", value: "eu", inline: true }],
      occurredAt: "2026-12-16T09:59:00.000Z",
    });
    expect(Number.isNaN(Date.parse((req.json as { timestamp: string }).timestamp))).toBe(false);
  });

  it("signs the exact body bytes with HMAC-SHA256 over `<timestamp>.<body>` (verified independently)", async () => {
    const secret = "whsec_test_123";
    await send({ notification, signingSecret: secret });
    const req = receiver.requests[0]!;
    const timestamp = req.headers["x-checkstack-timestamp"]!;
    expect(timestamp).toMatch(/^\d{10}$/);
    expect(Math.abs(Number(timestamp) - Date.now() / 1000)).toBeLessThan(10);
    const expected = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${req.body}`).digest("hex")}`;
    expect(req.headers["x-checkstack-signature"]).toBe(expected);
    // A different secret must not verify.
    const wrong = `sha256=${createHmac("sha256", "other").update(`${timestamp}.${req.body}`).digest("hex")}`;
    expect(req.headers["x-checkstack-signature"]).not.toBe(wrong);
  });

  it("treats any 2xx as delivered", async () => {
    receiver.setHandler(() => new Response(null, { status: 204 }));
    expect((await send({ notification })).success).toBe(true);
  });

  it("fails with the status on 4xx/5xx and does not retry", async () => {
    receiver.setHandler(() => new Response("bad gateway", { status: 502 }));
    const result = await send({ notification });
    expect(result).toEqual({ success: false, failure: "retryable", error: "Failed to send Webhook message: 502" });
    expect(receiver.requests).toHaveLength(1);
  });

  it("refuses to follow a redirect (fails closed)", async () => {
    receiver.setHandler(() => new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/" } }));
    const result = await send({ notification });
    expect(result.success).toBe(false);
    expect(result.error).toContain("redirect");
    expect(receiver.requests).toHaveLength(1);
  });

  it("times out a slow receiver after timeoutSeconds", async () => {
    receiver.setHandler(async () => {
      await Bun.sleep(4000);
      return new Response("late");
    });
    const started = Date.now();
    const result = await send({ notification, timeoutSeconds: 1 });
    expect(Date.now() - started).toBeLessThan(3500);
    expect(result.success).toBe(false);
    expect(result.error).toContain("Webhook");
  });

  it("reports an unreachable receiver as a delivery error", async () => {
    const result = await send({ notification, url: `http://${RECEIVER_NAME}:1/hook` });
    expect(result.success).toBe(false);
    expect(result.error).toContain("Webhook");
  });

  it("blocks internal targets (loopback, metadata) before connecting", async () => {
    const guarded = createWebhookStrategy();
    for (const url of ["http://127.0.0.1:9/hook", "http://169.254.169.254/latest"]) {
      const result = await guarded.send({
        user: { userId: "u1" },
        contact: url,
        notification,
        strategyConfig: { timeoutSeconds: 5 } as never,
        userConfig: { url },
        layoutConfig: undefined,
        logger,
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("private/internal/reserved");
    }
    expect(receiver.requests).toHaveLength(0);
  });

  it("fails without a URL", async () => {
    const result = await strategy.send({
      user: { userId: "u1" },
      contact: "",
      notification,
      strategyConfig: { timeoutSeconds: 5 } as never,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    expect(result).toEqual({ success: false, error: "No webhook URL configured.", failure: "permanent" });
  });
});
