/**
 * Contract tests: the Discord strategy against an in-process stub of Discord.
 *
 * Webhook mode posts to a user-supplied URL (the stub, addressed through a fake
 * host by the `egress` seam because the SSRF guard denies loopback). Bot mode
 * calls `discord.com/api/v10`, which the strategy's `apiFetch` seam redirects
 * to the stub while the intended URL stays assertable.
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

import { createDiscordStrategy } from "./index";

const logger = createMockLogger() as Logger;
const HOOK_NAME = "hooks.discord.it.example";
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const notification: NotificationPayload = {
  title: "Checkout down",
  body: "p95 above **5s**",
  importance: "critical",
  type: "healthcheck.alert",
  action: { label: "Open incident", url: "https://checkstack.example.test/incidents/1" },
  subjects: [{ kind: "catalog.system", id: "s1", name: "Checkout", url: "https://checkstack.example.test/s/1" }],
  fields: [{ name: "Region", value: "eu" }],
  source: "Incidents",
};

interface Embed {
  title: string;
  description: string;
  color: number;
  url?: string;
  fields: Array<{ name: string; value: string }>;
  footer?: { text: string };
}

describeItInProcess("notification-discord: Discord contract (stub)", () => {
  let stub: TestHttpServer;
  const intended: string[] = [];
  let strategy: ReturnType<typeof createDiscordStrategy>;

  beforeAll(() => {
    stub = startTestHttpServer();
    strategy = createDiscordStrategy({
      egress: {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: ((input: RequestInfo | URL, init?: RequestInit) =>
          fetch(String(input).replace(HOOK_NAME, "127.0.0.1"), init)) as typeof fetch,
      },
      apiFetch: ((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        intended.push(url);
        return fetch(url.replace("https://discord.com", stub.url), init);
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

  const webhookUrl = () => `http://${HOOK_NAME}:${stub.port}/api/webhooks/123456789012345678/tokenAbC_-123`;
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
  const sendBot = (override: Partial<NotificationPayload> = {}) =>
    strategy.send({
      user: { userId: "u1" },
      contact: "discord-channel:998877665544332211",
      notification: { ...notification, ...override },
      strategyConfig: { botToken: "bot-token-1" },
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
  const created = (id: string) => json({ id, channel_id: "998877665544332211", guild_id: "112233445566778899" });

  describe("webhook", () => {
    it("POSTs an embed with ?wait=true, no mentions parsed, and returns the created message id", async () => {
      stub.setHandler(() => created("555000111222333444"));
      const result = await sendWebhook();
      expect(result).toEqual({ success: true, externalId: "555000111222333444" });
      const req = stub.requests[0]!;
      expect(req.method).toBe("POST");
      expect(req.path).toBe("/api/webhooks/123456789012345678/tokenAbC_-123?wait=true");
      expect(req.headers["content-type"]).toBe("application/json");
      const body = req.json as { embeds: Embed[]; allowed_mentions: { parse: string[] } };
      expect(body.allowed_mentions).toEqual({ parse: [] });
      expect(body.embeds).toHaveLength(1);
      const embed = body.embeds[0]!;
      expect(embed.title).toContain("Checkout down");
      expect(embed.description).toBe("p95 above **5s**");
      expect(embed.url).toBe("https://checkstack.example.test/incidents/1");
      expect(typeof embed.color).toBe("number");
      expect(embed.fields).toContainEqual(expect.objectContaining({ name: "Region", value: "eu" }));
      expect(embed.fields.map((f) => f.value).join("\n")).toContain("https://checkstack.example.test/s/1");
      expect(embed.footer?.text).toContain("Incidents");
    });

    it("does not let a notification ping @everyone (mentions in the title and body are neutralised)", async () => {
      await sendWebhook({ title: "@everyone wake up", body: "<@&123> <@456> @here" });
      const body = stub.requests[0]!.json as { allowed_mentions: { parse: string[] } };
      expect(body.allowed_mentions.parse).toEqual([]);
    });

    it("succeeds on 204 No Content with no id", async () => {
      stub.setHandler(() => new Response(null, { status: 204 }));
      expect(await sendWebhook()).toEqual({ success: true, externalId: undefined });
    });

    it("surfaces Discord's HTTP error statuses (404 unknown webhook, 400 bad body)", async () => {
      stub.setHandler(() => json({ message: "Unknown Webhook", code: 10015 }, 404));
      expect(await sendWebhook()).toEqual({ success: false, failure: "permanent", error: "Failed to send Discord message: 404" });
      stub.setHandler(() => json({ message: "Invalid Form Body", code: 50035 }, 400));
      expect((await sendWebhook()).error).toBe("Failed to send Discord message: 400");
    });

    it("reports a 429 rate limit as a failure with the body's retry_after as retryAfterMs", async () => {
      stub.setHandler(() =>
        json({ message: "You are being rate limited.", retry_after: 1.5, global: false }, 429, { "Retry-After": "2" }),
      );
      expect(await sendWebhook()).toEqual({
        success: false,
        failure: "retryable",
        error: "Failed to send Discord message: 429",
        retryAfterMs: 1500,
      });
    });

    it("replies to a thread root as a new message referencing it, and edits the root on resolve", async () => {
      stub.setHandler(() => created("555000111222333444"));
      const start = await sendWebhook({ thread: { event: "start", key: "inc.1" } });
      expect(start.threadRoot).toEqual({
        externalId: "555000111222333444",
        meta: { channelId: "998877665544332211", guildId: "112233445566778899", title: "Checkout down" },
      });
      const root = start.threadRoot!;

      stub.clear();
      stub.setHandler(() => created("555000111222333445"));
      await sendWebhook({ thread: { event: "update", key: "inc.1", root } });
      const update = (stub.requests[0]!.json as { embeds: Embed[]; content?: string });
      expect(JSON.stringify(update)).toContain("https://discord.com/channels/112233445566778899/998877665544332211/555000111222333444");

      stub.clear();
      await sendWebhook({ thread: { event: "resolve", key: "inc.1", root } });
      expect(stub.requests.map((r) => `${r.method} ${r.path.split("?")[0]}`)).toEqual([
        "PATCH /api/webhooks/123456789012345678/tokenAbC_-123/messages/555000111222333444",
        "POST /api/webhooks/123456789012345678/tokenAbC_-123",
      ]);
      expect((stub.requests[0]!.json as { content: string; components: unknown[] }).content).toContain("Resolved");
      expect((stub.requests[0]!.json as { components: unknown[] }).components).toEqual([]);
    });

    it("starts a new message when the root was deleted (PATCH answers 404)", async () => {
      stub.setHandler((request) => (request.method === "PATCH" ? json({ message: "Unknown Message" }, 404) : created("777")));
      const result = await sendWebhook({
        thread: { event: "resolve", key: "k", root: { externalId: "555000111222333444", meta: {} } },
      });
      expect(result.success).toBe(true);
      expect(result.threadRoot?.externalId).toBe("777");
      expect(stub.requests.map((r) => r.method)).toEqual(["PATCH", "POST"]);
    });

    it("blocks a loopback webhook by SSRF policy (default egress)", async () => {
      const guarded = createDiscordStrategy();
      const url = `${stub.url}/api/webhooks/1/x`;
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

  describe("bot mode", () => {
    it("POSTs /api/v10/channels/{id}/messages with the `Bot` authorization scheme", async () => {
      stub.setHandler(() => created("123"));
      const result = await sendBot();
      expect(result).toEqual({ success: true, externalId: "123" });
      const req = stub.requests[0]!;
      expect(intended[0]).toBe("https://discord.com/api/v10/channels/998877665544332211/messages");
      expect(req.method).toBe("POST");
      expect(req.headers.authorization).toBe("Bot bot-token-1");
      expect((req.json as { embeds: Embed[] }).embeds[0]!.title).toContain("Checkout down");
    });

    it("surfaces a 403 (missing permissions) and a 401 (bad token)", async () => {
      stub.setHandler(() => json({ message: "Missing Access", code: 50001 }, 403));
      expect((await sendBot()).error).toBe("Failed to send Discord message: 403");
      stub.setHandler(() => json({ message: "401: Unauthorized", code: 0 }, 401));
      expect((await sendBot()).error).toBe("Failed to send Discord message: 401");
    });

    it("needs the bot token for a channel contact", async () => {
      const result = await strategy.send({
        user: { userId: "u1" },
        contact: "discord-channel:1",
        notification,
        strategyConfig: {},
        userConfig: undefined,
        layoutConfig: undefined,
        logger,
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("bot token");
      expect(stub.requests).toHaveLength(0);
    });

    it("edits the root through the channel messages API on resolve", async () => {
      stub.setHandler(() => created("124"));
      await sendBot({ thread: { event: "resolve", key: "k", root: { externalId: "123456", meta: { channelId: "998877665544332211" } } } });
      expect(intended[0]).toBe("https://discord.com/api/v10/channels/998877665544332211/messages/123456");
      expect(stub.requests[0]!.method).toBe("PATCH");
      expect(stub.requests[0]!.headers.authorization).toBe("Bot bot-token-1");
    });
  });

  describe("team channel picker (GET /guilds/{id}/channels)", () => {
    it("lists text and announcement channels only, matching the query", async () => {
      stub.setHandler(() =>
        json([
          { id: "1", name: "ops-alerts", type: 0 },
          { id: "2", name: "voice-ops", type: 2 },
          { id: "3", name: "ops-news", type: 5 },
          { id: "4", name: "general", type: 0 },
        ]),
      );
      const options = await strategy.team!.list!({
        strategyConfig: { botToken: "bot-token-1", guildId: "112233445566778899" },
        query: "ops",
      } as never);
      expect(options.map((o) => o.label)).toEqual(["#ops-alerts", "#ops-news"]);
      expect(intended[0]).toBe("https://discord.com/api/v10/guilds/112233445566778899/channels");
      expect(stub.requests[0]!.headers.authorization).toBe("Bot bot-token-1");
    });

    it("rejects with the HTTP status when Discord refuses", async () => {
      stub.setHandler(() => json({ message: "Missing Access" }, 403));
      await expect(
        strategy.team!.list!({ strategyConfig: { botToken: "t", guildId: "1" }, query: "" } as never),
      ).rejects.toThrow("HTTP 403");
    });
  });
});
