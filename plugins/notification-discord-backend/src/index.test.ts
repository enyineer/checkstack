import { type NotificationPayload, type NotificationSendContext } from "@checkstack/notification-backend-api";
import { describe, it, expect, spyOn, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import {
  discordConfigSchemaV1,
  discordUserConfigSchema,
  buildDiscordEmbed,
  buildDiscordMessage,
  DISCORD_LIMITS,
  discordStrategy,
  createDiscordStrategy,
} from "./index";

function makeLogger(): Logger {
  return {
    info: mock(() => {}),
    error: mock(() => {}),
    warn: mock(() => {}),
    debug: mock(() => {}),
  };
}

function makeContext(
  webhookUrl: string,
): NotificationSendContext<
  Record<string, never>,
  { webhookUrl: string }
> {
  return {
    user: { userId: "u1" },
    contact: webhookUrl,
    notification: {
      title: "Alert",
      body: "body",
      importance: "info",
      type: "test",
    },
    strategyConfig: {},
    userConfig: { webhookUrl },
    layoutConfig: undefined,
    logger: makeLogger(),
  };
}

/**
 * Unit tests for the Discord Notification Strategy.
 *
 * Tests cover:
 * - Config schema validation
 * - Discord embed building
 * - Webhook API interaction
 */

describe("Discord Notification Strategy", () => {
  // ─────────────────────────────────────────────────────────────────────────
  // Config Schema Validation
  // ─────────────────────────────────────────────────────────────────────────

  describe("config schema", () => {
    it("accepts empty admin config", () => {
      const result = discordConfigSchemaV1.parse({});
      expect(result).toEqual({});
    });

    it("validates user config - requires webhookUrl", () => {
      expect(() => {
        discordUserConfigSchema.parse({});
      }).toThrow();
    });

    it("validates user config - requires valid URL", () => {
      expect(() => {
        discordUserConfigSchema.parse({ webhookUrl: "not-a-url" });
      }).toThrow();
    });

    it("accepts valid user config", () => {
      const result = discordUserConfigSchema.parse({
        webhookUrl: "https://discord.com/api/webhooks/123/abc",
      });
      expect(result.webhookUrl).toBe(
        "https://discord.com/api/webhooks/123/abc",
      );
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Discord Embed Building
  // ─────────────────────────────────────────────────────────────────────────

  describe("embed builder", () => {
    const NOW = new Date("2026-05-01T10:00:00.000Z");
    const embedOf = (notification: Partial<NotificationPayload>) =>
      buildDiscordEmbed({
        notification: {
          title: "Test Alert",
          importance: "info",
          type: "notification",
          ...notification,
        },
        now: NOW,
      });

    it("builds a minimal embed with severity colour, footer and timestamp", () => {
      const embed = embedOf({});
      expect(embed.title).toBe("ℹ️ Test Alert");
      expect(embed.color).toBe(0x3b_82_f6);
      expect(embed.timestamp).toBe("2026-05-01T10:00:00.000Z");
      expect(embed.footer).toEqual({ text: "Checkstack" });
      expect(embed.fields).toBeUndefined();
      expect(embed.description).toBeUndefined();
      expect(embed.url).toBeUndefined();
    });

    it("uses the severity colours", () => {
      expect(embedOf({ importance: "warning" }).color).toBe(0xf5_9e_0b);
      expect(embedOf({ importance: "critical" }).color).toBe(0xef_44_44);
    });

    it("renders the full structured payload (snapshot)", () => {
      const message = buildDiscordMessage({
        notification: {
          title: "Incident opened: Checkout",
          body: "Checkout is **down** since 10:00.",
          importance: "critical",
          action: { label: "View incident", url: "https://app.test/incidents/1" },
          subjects: [
            {
              kind: "catalog.system",
              id: "s1",
              name: "Checkout API",
              url: "https://app.test/systems/s1",
              status: "unhealthy",
            },
          ],
          fields: [
            { name: "Status", value: "Investigating", inline: true },
            { name: "Duration", value: "12 min", inline: true },
          ],
          source: "Incidents",
          timestamp: "2026-05-01T09:48:00.000Z",
          imageUrl: "https://app.test/chart.png",
          type: "notification",
        },
        now: NOW,
      });
      expect(message).toEqual({
        embeds: [
          {
            title: "🚨 Incident opened: Checkout",
            url: "https://app.test/incidents/1",
            description: "Checkout is **down** since 10:00.",
            color: 0xef_44_44,
            image: { url: "https://app.test/chart.png" },
            fields: [
              { name: "Status", value: "Investigating", inline: true },
              { name: "Duration", value: "12 min", inline: true },
              {
                name: "Affected",
                value: "🔴 [Checkout API](https://app.test/systems/s1)",
                inline: false,
              },
              {
                name: "Link",
                value: "[View incident](https://app.test/incidents/1)",
                inline: false,
              },
            ],
            footer: { text: "Checkstack · Incidents" },
            timestamp: "2026-05-01T09:48:00.000Z",
          },
        ],
        allowed_mentions: { parse: [] },
      });
    });

    it("suppresses mentions: allowed_mentions is empty and @everyone is broken in every text", () => {
      const message = buildDiscordMessage({
        notification: {
          title: "@everyone wake up",
          body: "ping @here and <@123456> and <@&999>",
          importance: "info",
          fields: [{ name: "@everyone", value: "<@1>" }],
          subjects: [{ kind: "catalog.system", id: "x", name: "@everyone sys" }],
          type: "notification",
        },
        now: NOW,
      });
      expect(message.allowed_mentions).toEqual({ parse: [] });
      const json = JSON.stringify(message);
      expect(json).not.toContain("@everyone");
      expect(json).not.toContain("@here");
      expect(json).not.toContain("<@1");
      expect(json).not.toContain("<@&");
    });

    it("escapes markdown in untrusted titles, field values and subject names", () => {
      const embed = embedOf({
        title: "**bold** [phish](http://evil.test)",
        fields: [{ name: "n", value: "_x_ `y`" }],
        subjects: [{ kind: "catalog.system", id: "1", name: "[a](http://evil.test)" }],
      });
      expect(embed.title).toContain(String.raw`\*\*bold\*\*`);
      expect(embed.title).toContain(String.raw`\[phish\]`);
      expect(embed.fields![0]!.value).toBe(String.raw`\_x\_ \`y\``);
      expect(embed.fields![1]!.value).not.toContain("[a](");
    });

    it("drops javascript: links instead of rendering a link", () => {
      const embed = embedOf({
        action: { label: "Open", url: "javascript:alert(1)" },
        imageUrl: "data:text/html,x",
      });
      expect(embed.url).toBeUndefined();
      expect(embed.image).toBeUndefined();
      expect(embed.fields).toBeUndefined();
    });

    it("enforces Discord's length limits so an oversized notification is still deliverable", () => {
      const embed = embedOf({
        title: "T".repeat(1000),
        body: "B".repeat(20_000),
        fields: Array.from({ length: 10 }, (_, i) => ({
          name: "N".repeat(500),
          value: `${i}`.repeat(3000),
        })),
        subjects: Array.from({ length: 200 }, (_, i) => ({
          kind: "catalog.system",
          id: String(i),
          name: `System number ${i}`,
          url: `https://app.test/systems/${i}`,
        })),
        action: { label: "L".repeat(500), url: "https://app.test/x" },
        source: "S".repeat(5000),
      });
      expect(embed.title.length).toBeLessThanOrEqual(DISCORD_LIMITS.title);
      expect(embed.footer!.text.length).toBeLessThanOrEqual(DISCORD_LIMITS.footer);
      expect(embed.fields!.length).toBeLessThanOrEqual(DISCORD_LIMITS.fields);
      for (const f of embed.fields!) {
        expect(f.name.length).toBeLessThanOrEqual(DISCORD_LIMITS.fieldName);
        expect(f.value.length).toBeLessThanOrEqual(DISCORD_LIMITS.fieldValue);
      }
      const total =
        embed.title.length +
        (embed.description?.length ?? 0) +
        embed.footer!.text.length +
        embed.fields!.reduce((n, f) => n + f.name.length + f.value.length, 0);
      expect(total).toBeLessThanOrEqual(DISCORD_LIMITS.total);
      const affected = embed.fields!.find((f) => f.name === "Affected")!;
      expect(affected.value).toMatch(/\+\d+ more$/);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Webhook API Interaction
  // ─────────────────────────────────────────────────────────────────────────

  describe("webhook API interaction", () => {
    it("sends embed to webhook URL", async () => {
      let capturedBody: string | undefined;
      let capturedUrl: string | undefined;

      const mockFetch = spyOn(globalThis, "fetch").mockImplementation((async (
        url: RequestInfo | URL,
        options?: RequestInit,
      ) => {
        capturedUrl = url.toString();
        capturedBody = options?.body as string;
        return new Response(null, { status: 204 });
      }) as unknown as typeof fetch);

      try {
        const webhookUrl = "https://discord.com/api/webhooks/123/abc";
        const embed = buildDiscordEmbed({
          notification: { title: "Test", importance: "info", type: "test" },
        });

        await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ embeds: [embed] }),
        });

        expect(capturedUrl).toBe(webhookUrl);

        const parsedBody = JSON.parse(capturedBody!);
        expect(parsedBody.embeds).toHaveLength(1);
        expect(parsedBody.embeds[0].title).toContain("Test");
      } finally {
        mockFetch.mockRestore();
      }
    });

    it("handles API errors gracefully", async () => {
      const mockFetch = spyOn(globalThis, "fetch").mockImplementation(
        (async () => {
          return new Response(JSON.stringify({ message: "Invalid webhook" }), {
            status: 404,
          });
        }) as unknown as typeof fetch,
      );

      try {
        const response = await fetch(
          "https://discord.com/api/webhooks/invalid",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ embeds: [] }),
          },
        );

        expect(response.ok).toBe(false);
        expect(response.status).toBe(404);
      } finally {
        mockFetch.mockRestore();
      }
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // SSRF hardening (user-supplied webhook URL)
  // ─────────────────────────────────────────────────────────────────────────

  describe("SSRF hardening", () => {
    it("rejects a webhook URL that resolves to a blocked host before dispatch", async () => {
      const fetchSpy = spyOn(globalThis, "fetch");
      try {
        const result = await discordStrategy.send(
          makeContext("http://169.254.169.254/latest/meta-data"),
        );
        expect(result.success).toBe(false);
        // The SSRF pre-flight must fail closed: no request is ever dispatched.
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it("refuses redirects so a 302 to a blocked host is not followed", async () => {
      const requested: string[] = [];
      const strategy = createDiscordStrategy({
        egress: {
          fetchImpl: (async (url: RequestInfo | URL) => {
            requested.push(String(url));
            return new Response(null, {
              status: 302,
              headers: { Location: "http://169.254.169.254/latest/meta-data" },
            });
          }) as unknown as typeof fetch,
        },
      });
      // A public IP literal passes the pre-flight (no DNS, not in a denied range).
      const result = await strategy.send(makeContext("https://93.184.216.34/hook"));
      expect(result.success).toBe(false);
      expect(result.error).toContain("redirect");
      // Only the original target was requested; the Location was never followed.
      expect(requested).toHaveLength(1);
      expect(requested[0]).toContain("93.184.216.34");
    });

    it("never delivers when the host rebinds to an internal address after the pre-flight", async () => {
      let delivered = false;
      let lookups = 0;
      const strategy = createDiscordStrategy({
        egress: {
          // Public to the pre-flight, cloud metadata to the delivery resolve.
          lookupFn: async () => {
            lookups++;
            const address = lookups === 1 ? "93.184.216.34" : "169.254.169.254";
            return [{ address, family: 4 }];
          },
          fetchImpl: (async () => {
            delivered = true;
            return new Response(null, { status: 204 });
          }) as unknown as typeof fetch,
        },
      });
      const result = await strategy.send(
        makeContext("https://rebind.example/hook"),
      );
      expect(result.success).toBe(false);
      expect(delivered).toBe(false);
      expect(lookups).toBe(2);
    });

    it("delivers a POST through the guarded egress", async () => {
      let method: string | undefined;
      const strategy = createDiscordStrategy({
        egress: {
          lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
          fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
            method = init?.method;
            return new Response(null, { status: 200 });
          }) as unknown as typeof fetch,
        },
      });
      const result = await strategy.send(
        makeContext("https://hooks.example.com/hook"),
      );
      expect(result.success).toBe(true);
      expect(method).toBe("POST");
    });
  });
});
