/**
 * Contract tests: the Slack strategy against an in-process stub of Slack.
 *
 * Slack is SaaS-only. Incoming-webhook mode posts to a user-supplied URL, so
 * the webhook is the stub (addressed by a fake host through the `egress` seam,
 * because the SSRF guard denies loopback). Bot mode calls `slack.com/api/...`,
 * which the strategy's `apiFetch` seam lets tests redirect to the stub while
 * the intended URL stays assertable.
 */
import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import {
  createMockLogger,
  describeItInProcess,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";

import { createSlackStrategy } from "./index";

const logger = createMockLogger() as Logger;
const HOOK_NAME = "hooks.slack.it.example";
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const notification: NotificationPayload = {
  title: "Checkout down",
  body: "p95 above *5s*",
  importance: "critical",
  type: "healthcheck.alert",
  action: { label: "Open incident", url: "https://checkstack.example.test/incidents/1" },
  subjects: [{ kind: "catalog.system", id: "s1", name: "Checkout", url: "https://checkstack.example.test/s/1" }],
  fields: [{ name: "Region", value: "eu" }],
  source: "Incidents",
};

describeItInProcess("notification-slack: Slack contract (stub)", () => {
  let stub: TestHttpServer;
  const intended: string[] = [];
  let strategy: ReturnType<typeof createSlackStrategy>;

  beforeAll(() => {
    stub = startTestHttpServer();
    strategy = createSlackStrategy({
      egress: {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: ((input: RequestInfo | URL, init?: RequestInit) =>
          fetch(String(input).replace(HOOK_NAME, "127.0.0.1"), init)) as typeof fetch,
      },
      apiFetch: ((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        intended.push(url);
        return fetch(url.replace("https://slack.com", stub.url), init);
      }) as typeof fetch,
    });
  });
  afterAll(async () => {
    await stub.stop();
  });
  afterEach(() => {
    stub.clear();
    stub.setHandler(() => new Response("ok"));
    intended.length = 0;
  });

  const webhookUrl = () => `http://${HOOK_NAME}:${stub.port}/services/T000/B000/XXXXXXXX`;
  const sendWebhook = (override: Partial<NotificationPayload> = {}) =>
    strategy.send({
      user: { userId: "u1" },
      contact: webhookUrl(),
      notification: { ...notification, ...override },
      strategyConfig: {},
      userConfig: { webhookUrl: webhookUrl() },
      layoutConfig: undefined,
      logger,
    });
  const sendBot = (override: Partial<NotificationPayload> = {}, channel = "C0123456789") =>
    strategy.send({
      user: { userId: "u1" },
      contact: `slack-channel:${channel}`,
      notification: { ...notification, ...override },
      strategyConfig: { botToken: "xoxb-test-token" },
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });

  describe("incoming webhook", () => {
    it("POSTs JSON with fallback text and a coloured attachment holding the blocks", async () => {
      stub.setHandler(() => new Response("ok", { headers: { "Content-Type": "text/plain" } }));
      expect(await sendWebhook()).toEqual({ success: true });
      const req = stub.requests[0]!;
      expect(req.method).toBe("POST");
      expect(req.path).toBe("/services/T000/B000/XXXXXXXX");
      expect(req.headers["content-type"]).toBe("application/json");
      const body = req.json as {
        text: string;
        attachments: Array<{ color: string; blocks: Array<{ type: string }> }>;
      };
      expect(body.text).toContain("Checkout down");
      expect(body.attachments).toHaveLength(1);
      expect(body.attachments[0]!.color).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(body.attachments[0]!.blocks.length).toBeGreaterThan(0);
      const serialized = JSON.stringify(body.attachments[0]!.blocks);
      expect(serialized).toContain("https://checkstack.example.test/incidents/1");
      expect(serialized).toContain("Open incident");
      expect(serialized).toContain("Region");
    });

    it("uses a different attachment colour per severity", async () => {
      await sendWebhook({ importance: "critical" });
      await sendWebhook({ importance: "info" });
      const colors = stub.requests.map((r) => (r.json as { attachments: Array<{ color: string }> }).attachments[0]!.color);
      expect(new Set(colors).size).toBe(2);
    });

    it("maps Slack's webhook error statuses (400 invalid_payload, 404 no_service) to a delivery failure", async () => {
      stub.setHandler(() => new Response("invalid_payload", { status: 400 }));
      expect(await sendWebhook()).toEqual({ success: false, failure: "permanent", error: "Failed to send Slack message: 400" });
      stub.setHandler(() => new Response("no_service", { status: 404 }));
      expect(await sendWebhook()).toEqual({ success: false, failure: "permanent", error: "Failed to send Slack message: 404" });
    });

    it("reports 429 as a failure with the Retry-After hint as retryAfterMs", async () => {
      stub.setHandler(() => new Response("rate_limited", { status: 429, headers: { "Retry-After": "30" } }));
      const result = await sendWebhook();
      expect(result).toEqual({ success: false, failure: "retryable", error: "Failed to send Slack message: 429", retryAfterMs: 30_000 });
    });

    it("does not follow redirects", async () => {
      stub.setHandler(() => new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/" } }));
      const result = await sendWebhook();
      expect(result.success).toBe(false);
      expect(stub.requests).toHaveLength(1);
    });

    it("blocks a loopback webhook by SSRF policy (default egress)", async () => {
      const guarded = createSlackStrategy();
      const url = `${stub.url}/services/T/B/X`;
      const result = await guarded.send({
        user: { userId: "u1" },
        contact: url,
        notification,
        strategyConfig: {},
        userConfig: { webhookUrl: url },
        layoutConfig: undefined,
        logger,
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("private/internal/reserved");
      expect(stub.requests).toHaveLength(0);
    });
  });

  describe("bot mode (chat.postMessage)", () => {
    it("POSTs https://slack.com/api/chat.postMessage with the bearer token and returns ts as externalId", async () => {
      stub.setHandler(() => json({ ok: true, channel: "C0123456789", ts: "1700000000.000100", message: {} }));
      const result = await sendBot();
      expect(result).toEqual({ success: true, externalId: "1700000000.000100" });
      const req = stub.requests[0]!;
      expect(intended[0]).toBe("https://slack.com/api/chat.postMessage");
      expect(req.method).toBe("POST");
      expect(req.headers.authorization).toBe("Bearer xoxb-test-token");
      expect(req.headers["content-type"]).toBe("application/json; charset=utf-8");
      const body = req.json as { channel: string; text: string; attachments: unknown[]; thread_ts?: string };
      expect(body.channel).toBe("C0123456789");
      expect(body.text).toContain("Checkout down");
      expect(body.attachments).toHaveLength(1);
      expect(body.thread_ts).toBeUndefined();
    });

    it("establishes a thread root on start, then replies with thread_ts and reacts on resolve", async () => {
      stub.setHandler(() => json({ ok: true, channel: "C0123456789", ts: "1700000000.000200" }));
      const start = await sendBot({ thread: { event: "start", key: "incident.1" } });
      expect(start.threadRoot).toEqual({ externalId: "1700000000.000200", meta: { channel: "C0123456789" } });

      stub.clear();
      stub.setHandler(() => json({ ok: true, channel: "C0123456789", ts: "1700000000.000300" }));
      const root = start.threadRoot!;
      const update = await sendBot({ thread: { event: "update", key: "incident.1", root } });
      expect(update).toEqual({ success: true, externalId: "1700000000.000300" });
      expect((stub.requests[0]!.json as { thread_ts: string }).thread_ts).toBe("1700000000.000200");

      stub.clear();
      await sendBot({ thread: { event: "resolve", key: "incident.1", root } });
      expect(stub.requests.map((r) => r.path)).toEqual(["/api/chat.postMessage", "/api/reactions.add"]);
      expect(stub.requests[1]!.json).toEqual({ channel: "C0123456789", timestamp: "1700000000.000200", name: "white_check_mark" });
    });

    it("starts a new thread when Slack says the root is gone (thread_not_found)", async () => {
      let calls = 0;
      stub.setHandler(() => {
        calls += 1;
        return calls === 1
          ? json({ ok: false, error: "thread_not_found" })
          : json({ ok: true, channel: "C0123456789", ts: "1700000000.000400" });
      });
      const result = await sendBot({
        thread: { event: "update", key: "k", root: { externalId: "1.1", meta: { channel: "C0123456789" } } },
      });
      expect(result.success).toBe(true);
      expect(result.threadRoot).toEqual({ externalId: "1700000000.000400", meta: { channel: "C0123456789" } });
      expect((stub.requests[0]!.json as { thread_ts?: string }).thread_ts).toBe("1.1");
      expect((stub.requests[1]!.json as { thread_ts?: string }).thread_ts).toBeUndefined();
    });

    it("surfaces Slack's error code from an ok:false body (HTTP 200)", async () => {
      stub.setHandler(() => json({ ok: false, error: "not_in_channel" }));
      expect(await sendBot()).toEqual({ success: false, failure: "permanent", error: "Slack rejected the message: not_in_channel" });
      stub.setHandler(() => json({ ok: false, error: "invalid_auth" }));
      expect((await sendBot()).error).toBe("Slack rejected the message: invalid_auth");
    });

    it("reports an HTTP 429 from the Web API as a failure with the Retry-After hint as retryAfterMs", async () => {
      stub.setHandler(() => json({ ok: false, error: "ratelimited" }, 429, { "Retry-After": "5" }));
      const result = await sendBot();
      expect(result.success).toBe(false);
      expect(result.error).toContain("HTTP 429");
      expect(result.retryAfterMs).toBe(5000);
    });

    it("reports an unexpected response shape", async () => {
      stub.setHandler(() => json({ hello: "world" }));
      expect((await sendBot()).error).toContain("unexpected response");
    });
  });

  describe("team channel picker (conversations.list)", () => {
    it("pages with the cursor, sends the bearer token and returns matching channels", async () => {
      stub.setHandler((request) => {
        const cursor = new URL(request.url).searchParams.get("cursor");
        return cursor
          ? json({ ok: true, channels: [{ id: "C2", name: "ops-alerts", is_member: true }], response_metadata: { next_cursor: "" } })
          : json({
              ok: true,
              channels: [{ id: "C1", name: "general", is_member: false }],
              response_metadata: { next_cursor: "dXNlcjpVMDYxTkZUVDI=" },
            });
      });
      const options = await strategy.team!.list!({
        strategyConfig: { botToken: "xoxb-test-token" },
        query: "ops",
      } as never);
      expect(options.map((o) => o.address)).toEqual([{ channelId: "C2" }]);
      expect(stub.requests).toHaveLength(2);
      const first = new URL(stub.requests[0]!.url);
      expect(first.pathname).toBe("/api/conversations.list");
      expect(first.searchParams.get("types")).toBe("public_channel,private_channel");
      expect(first.searchParams.get("exclude_archived")).toBe("true");
      expect(new URL(stub.requests[1]!.url).searchParams.get("cursor")).toBe("dXNlcjpVMDYxTkZUVDI=");
      expect(stub.requests[0]!.headers.authorization).toBe("Bearer xoxb-test-token");
    });

    it("rejects with Slack's error code (missing_scope)", async () => {
      stub.setHandler(() => json({ ok: false, error: "missing_scope" }));
      await expect(
        strategy.team!.list!({ strategyConfig: { botToken: "xoxb-test-token" }, query: "" } as never),
      ).rejects.toThrow("missing_scope");
    });
  });
});
