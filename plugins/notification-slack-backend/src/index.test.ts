import { type NotificationPayload, type NotificationSendContext } from "@checkstack/notification-backend-api";
import { describe, it, expect, spyOn, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import {
  slackConfigSchemaV1,
  slackUserConfigSchema,
  buildSlackPayload,
  SLACK_LIMITS,
  slackStrategy,
  createSlackStrategy,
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
 * Unit tests for the Slack Notification Strategy.
 *
 * Tests cover:
 * - Config schema validation
 * - Block Kit payload building
 * - Webhook API interaction
 */

describe("Slack Notification Strategy", () => {
  // ─────────────────────────────────────────────────────────────────────────
  // Config Schema Validation
  // ─────────────────────────────────────────────────────────────────────────

  describe("config schema", () => {
    it("accepts empty admin config", () => {
      const result = slackConfigSchemaV1.parse({});
      expect(result).toEqual({});
    });

    it("validates user config - requires webhookUrl", () => {
      expect(() => {
        slackUserConfigSchema.parse({});
      }).toThrow();
    });

    it("validates user config - requires valid URL", () => {
      expect(() => {
        slackUserConfigSchema.parse({ webhookUrl: "not-a-url" });
      }).toThrow();
    });

    it("accepts valid user config", () => {
      const result = slackUserConfigSchema.parse({
        webhookUrl: "https://hooks.slack.com/services/T00/B00/XXX",
      });
      expect(result.webhookUrl).toBe(
        "https://hooks.slack.com/services/T00/B00/XXX",
      );
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Block Kit Payload Building
  // ─────────────────────────────────────────────────────────────────────────

  describe("payload builder", () => {
    const NOW = new Date("2026-05-01T10:00:00.000Z");
    const payloadOf = (notification: Partial<NotificationPayload>) =>
      buildSlackPayload({
        notification: {
          title: "Test Alert",
          importance: "info",
          type: "notification",
          ...notification,
        },
        now: NOW,
      });
    const blocksOf = (payload: ReturnType<typeof payloadOf>) =>
      payload.attachments[0]!.blocks;

    it("builds header + context for a title-only notification", () => {
      const payload = payloadOf({});
      expect(payload.text).toBe("ℹ️ Test Alert");
      const blocks = blocksOf(payload);
      expect(blocks.map((b) => b.type)).toEqual(["header", "context"]);
      expect(payload.attachments[0]!.color).toBe("#575C64");
    });

    it("uses the severity colours", () => {
      expect(payloadOf({ importance: "warning" }).attachments[0]!.color).toBe("#B56A00");
      expect(payloadOf({ importance: "critical" }).attachments[0]!.color).toBe("#C42A1C");
    });

    it("renders the full structured payload (snapshot)", () => {
      const payload = payloadOf({
        title: "Incident opened: Checkout",
        body: "Checkout is **down**. See [runbook](https://wiki.test/rb?a=1&b=2).",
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
      });
      expect(payload).toEqual({
        text: "🚨 Incident opened: Checkout",
        attachments: [
          {
            color: "#C42A1C",
            blocks: [
              {
                type: "header",
                text: { type: "plain_text", text: "🚨 Incident opened: Checkout", emoji: true },
              },
              {
                type: "section",
                text: {
                  type: "mrkdwn",
                  text: "Checkout is *down*. See <https://wiki.test/rb?a=1&amp;b=2|runbook>.",
                },
              },
              {
                type: "section",
                fields: [
                  { type: "mrkdwn", text: "*Status*\nInvestigating" },
                  { type: "mrkdwn", text: "*Duration*\n12 min" },
                ],
              },
              { type: "divider" },
              {
                type: "section",
                text: {
                  type: "mrkdwn",
                  text: "*Affected*\n🔴 <https://app.test/systems/s1|Checkout API>",
                },
              },
              {
                type: "image",
                image_url: "https://app.test/chart.png",
                alt_text: "Incident opened: Checkout",
              },
              {
                type: "context",
                elements: [
                  {
                    type: "mrkdwn",
                    text: "Critical · Incidents · <!date^1777628880^{date_short_pretty} {time}|2026-05-01T09:48:00.000Z>",
                  },
                ],
              },
              {
                type: "actions",
                elements: [
                  {
                    type: "button",
                    text: { type: "plain_text", text: "View incident", emoji: true },
                    url: "https://app.test/incidents/1",
                    action_id: "notification_action",
                    style: "danger",
                  },
                ],
              },
            ],
          },
        ],
      });
    });

    it("cannot be made to ping a channel or forge a link through untrusted text", () => {
      const payload = payloadOf({
        title: "<!channel> deploy",
        body: "hey <!here> <@U123> <https://evil.test|click> [x](javascript:alert(1))",
        fields: [{ name: "<!everyone>", value: "<@U9>" }],
        subjects: [{ kind: "catalog.system", id: "1", name: "<!channel>" }],
        source: "<!channel>",
      });
      // The header is `plain_text`, which Slack never parses for mentions, so
      // only the mrkdwn-bearing parts are checked.
      const header = blocksOf(payload)[0] as { text: { type: string } };
      expect(header.text.type).toBe("plain_text");
      const json = JSON.stringify({
        text: payload.text,
        blocks: blocksOf(payload).slice(1),
      });
      expect(json).not.toContain("<!channel>");
      expect(json).not.toContain("<!here>");
      expect(json).not.toContain("<@U");
      expect(json).not.toContain("<https://evil.test");
      expect(json).not.toContain("javascript:");
      expect(payload.text).toContain("&lt;!channel&gt;");
    });

    it("drops a non-web action link instead of rendering a button", () => {
      const types = blocksOf(
        payloadOf({ action: { label: "Open", url: "javascript:alert(1)" } }),
      ).map((b) => b.type);
      expect(types).not.toContain("actions");
    });

    it("enforces Slack's block limits", () => {
      const payload = payloadOf({
        title: "T".repeat(500),
        body: "B".repeat(10_000),
        fields: Array.from({ length: 10 }, (_, i) => ({
          name: "N".repeat(50),
          value: `${i}`.repeat(5000),
        })),
        subjects: Array.from({ length: 200 }, (_, i) => ({
          kind: "catalog.system",
          id: String(i),
          name: `System number ${i}`,
          url: `https://app.test/systems/${i}`,
        })),
        action: { label: "L".repeat(300), url: "https://app.test/x" },
      });
      const blocks = blocksOf(payload);
      expect(blocks.length).toBeLessThanOrEqual(SLACK_LIMITS.blocks);
      const header = blocks[0] as { text: { text: string } };
      expect(header.text.text.length).toBeLessThanOrEqual(SLACK_LIMITS.header);
      for (const b of blocks) {
        const text = (b as { text?: { text?: string } }).text?.text;
        if (b.type === "section" && text) {
          expect(text.length).toBeLessThanOrEqual(SLACK_LIMITS.sectionText);
        }
      }
      const section = blocks.find((b) => Array.isArray((b as { fields?: unknown }).fields)) as {
        fields: Array<{ text: string }>;
      };
      for (const f of section.fields) {
        expect(f.text.length).toBeLessThanOrEqual(SLACK_LIMITS.fieldText);
      }
      const actions = blocks.at(-1) as { elements: Array<{ text: { text: string } }> };
      expect(actions.elements[0]!.text.text.length).toBeLessThanOrEqual(SLACK_LIMITS.buttonText);
      const affected = blocks.find(
        (b) => (b as { text?: { text?: string } }).text?.text?.startsWith("*Affected*"),
      ) as { text: { text: string } };
      expect(affected.text.text).toMatch(/_\+\d+ more_$/);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Webhook API Interaction
  // ─────────────────────────────────────────────────────────────────────────

  describe("webhook API interaction", () => {
    it("sends payload to webhook URL", async () => {
      let capturedBody: string | undefined;
      let capturedUrl: string | undefined;

      const mockFetch = spyOn(globalThis, "fetch").mockImplementation((async (
        url: RequestInfo | URL,
        options?: RequestInit,
      ) => {
        capturedUrl = url.toString();
        capturedBody = options?.body as string;
        return new Response("ok", { status: 200 });
      }) as unknown as typeof fetch);

      try {
        const webhookUrl = "https://hooks.slack.com/services/T00/B00/XXX";
        const payload = buildSlackPayload({
          notification: { title: "Test", importance: "info", type: "test" },
        });

        await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        expect(capturedUrl).toBe(webhookUrl);

        const parsedBody = JSON.parse(capturedBody!);
        expect(parsedBody.attachments[0].blocks).toBeDefined();
        expect(parsedBody.text).toContain("Test");
      } finally {
        mockFetch.mockRestore();
      }
    });

    it("handles API errors gracefully", async () => {
      const mockFetch = spyOn(globalThis, "fetch").mockImplementation(
        (async () => {
          return new Response("invalid_payload", { status: 400 });
        }) as unknown as typeof fetch,
      );

      try {
        const response = await fetch(
          "https://hooks.slack.com/services/invalid",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: "test" }),
          },
        );

        expect(response.ok).toBe(false);
        expect(response.status).toBe(400);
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
        const result = await slackStrategy.send(
          makeContext("http://169.254.169.254/latest/meta-data"),
        );
        expect(result.success).toBe(false);
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it("refuses redirects so a 302 to a blocked host is not followed", async () => {
      const requested: string[] = [];
      const strategy = createSlackStrategy({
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
      const strategy = createSlackStrategy({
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
      const strategy = createSlackStrategy({
        egress: {
          lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
          fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
            method = init?.method;
            return new Response("ok", { status: 200 });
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
