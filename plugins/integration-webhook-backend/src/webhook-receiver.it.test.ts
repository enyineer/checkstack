/**
 * Real-HTTP tests: the `webhook.send` automation action against an in-process
 * HTTP receiver, through the production egress path (guarded fetch with the
 * DNS-pinned transport; loopback receivers are allowed by policy).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import {
  createMockLogger,
  createMockRpcClient,
  describeItInProcess,
  freePort,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";

import { createWebhookSendAction } from "./automations";
import type { DeliveryHealthTracker, DeliveryOutcome } from "./delivery-health";

const logger = createMockLogger() as Logger;

const ctx = {
  runId: "run-1",
  automationId: "auto-1",
  contextKey: null,
  logger,
  getService: async <T,>(): Promise<T> => {
    throw new Error("unused");
  },
  rpcClient: createMockRpcClient(),
  consumedArtifacts: {},
};

const base = {
  method: "POST" as const,
  contentType: "application/json" as const,
  authType: "none" as const,
  timeout: 5000,
};

describeItInProcess("integration-webhook: real HTTP receiver", () => {
  let receiver: TestHttpServer;
  const outcomes: DeliveryOutcome[] = [];
  const health = {
    observe: async ({ outcome }: { outcome: DeliveryOutcome }) => {
      outcomes.push(outcome);
    },
  } as unknown as DeliveryHealthTracker;
  const action = createWebhookSendAction({ deliveryHealth: health });
  const send = (config: Record<string, unknown>) =>
    action.execute({ ...ctx, config: { ...base, url: `${receiver.url}/hook`, ...config } as never });

  beforeAll(() => {
    receiver = startTestHttpServer();
  });
  afterAll(async () => {
    await receiver.stop();
  });
  afterEach(() => {
    receiver.clear();
    receiver.setHandler(() => new Response("ok"));
    outcomes.length = 0;
  });

  it("sends the method, JSON content type, user agent and exact body bytes", async () => {
    receiver.setHandler(() => new Response(JSON.stringify({ id: "evt-9" }), { status: 201 }));
    const result = await send({ body: '{"title":"Checkout down","sev":"critical"}' });
    expect(result).toMatchObject({ success: true, externalId: "evt-9" });
    const req = receiver.requests[0]!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/hook");
    expect(req.headers["content-type"]).toBe("application/json");
    expect(req.headers["user-agent"]).toBe("Checkstack-Automation/1.0");
    expect(req.body).toBe('{"title":"Checkout down","sev":"critical"}');
    expect(outcomes).toEqual([{ ok: true, status: 201 }]);
  });

  it("honours PUT and PATCH", async () => {
    await send({ method: "PUT", body: "{}" });
    await send({ method: "PATCH", body: "{}" });
    expect(receiver.requests.map((r) => r.method)).toEqual(["PUT", "PATCH"]);
  });

  it("form-encodes when the content type says so, and does not reshape the body", async () => {
    await send({ contentType: "application/x-www-form-urlencoded", body: "a=1&b=two%20words" });
    const req = receiver.requests[0]!;
    expect(req.headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(new URLSearchParams(req.body).get("b")).toBe("two words");
  });

  it("sends a bearer token, basic credentials or a custom auth header, plus custom headers", async () => {
    await send({ authType: "bearer", bearerToken: "tok-1", body: "{}", customHeaders: [{ name: "X-Source", value: "checkstack" }] });
    await send({ authType: "basic", basicUsername: "svc", basicPassword: "p:w", body: "{}" });
    await send({ authType: "header", authHeaderName: "X-API-Key", authHeaderValue: "key-1", body: "{}" });
    const [bearer, basic, custom] = receiver.requests;
    expect(bearer!.headers.authorization).toBe("Bearer tok-1");
    expect(bearer!.headers["x-source"]).toBe("checkstack");
    expect(basic!.headers.authorization).toBe(`Basic ${Buffer.from("svc:p:w").toString("base64")}`);
    expect(custom!.headers["x-api-key"]).toBe("key-1");
  });

  it("fails non-2xx with the status and the first 200 characters of the body", async () => {
    receiver.setHandler(() => new Response("x".repeat(500), { status: 500 }));
    const result = await send({ body: "{}" });
    expect(result.success).toBe(false);
    expect(result.error).toBe(`HTTP 500: ${"x".repeat(200)}`);
    expect(result.retryAfterMs).toBeUndefined();
    expect(outcomes[0]).toMatchObject({ ok: false, status: 500 });
  });

  it("asks for a retry after Retry-After seconds for a configured retryOnStatus code", async () => {
    receiver.setHandler(() => new Response("slow down", { status: 429, headers: { "Retry-After": "7" } }));
    const result = await send({ body: "{}", retryOnStatus: [429, 503] });
    expect(result).toMatchObject({ success: false, error: "Received status 429 (retryable)", retryAfterMs: 7000 });
  });

  it("falls back to 30s when a retryable response has no Retry-After", async () => {
    receiver.setHandler(() => new Response("down", { status: 503 }));
    const result = await send({ body: "{}", retryOnStatus: [503] });
    expect(result.retryAfterMs).toBe(30_000);
  });

  it("does not retry a 5xx that is not in retryOnStatus", async () => {
    receiver.setHandler(() => new Response("down", { status: 503 }));
    const result = await send({ body: "{}", retryOnStatus: [429] });
    expect(result.success).toBe(false);
    expect(result.retryAfterMs).toBeUndefined();
    expect(receiver.requests).toHaveLength(1);
  });

  it("times out a slow receiver and asks for a retry", async () => {
    receiver.setHandler(async () => {
      await Bun.sleep(3000);
      return new Response("late");
    });
    const started = Date.now();
    const result = await send({ body: "{}", timeout: 1000 });
    expect(Date.now() - started).toBeLessThan(2900);
    expect(result.success).toBe(false);
    expect(result.retryAfterMs).toBe(30_000);
    expect(outcomes[0]).toMatchObject({ ok: false, status: null });
  });

  it("reports connection refused as a retryable transport failure", async () => {
    const port = await freePort();
    const result = await action.execute({
      ...ctx,
      config: { ...base, url: `http://127.0.0.1:${port}/hook`, body: "{}" } as never,
    });
    expect(result.success).toBe(false);
    expect(result.retryAfterMs).toBe(30_000);
  });

  it("follows a redirect to the final receiver", async () => {
    receiver.setHandler((request) =>
      new URL(request.url).pathname === "/hook"
        ? new Response(null, { status: 307, headers: { Location: `${receiver.url}/final` } })
        : new Response("ok"),
    );
    const result = await send({ body: '{"a":1}' });
    expect(result.success).toBe(true);
    expect(receiver.requests.map((r) => r.path)).toEqual(["/hook", "/final"]);
    expect(receiver.requests[1]!.body).toBe('{"a":1}');
  });

  it("refuses cloud-metadata targets before sending anything", async () => {
    const result = await action.execute({
      ...ctx,
      config: { ...base, url: "http://169.254.169.254/latest/meta-data", body: "{}" } as never,
    });
    expect(result.success).toBe(false);
  });
});
