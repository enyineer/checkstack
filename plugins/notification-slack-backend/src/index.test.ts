import { describe, it, expect, spyOn, mock } from "bun:test";
import type {
  Logger,
  NotificationSendContext,
} from "@checkstack/backend-api";
import {
  slackConfigSchemaV1,
  slackUserConfigSchema,
  buildSlackPayload,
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
    it("builds payload with title only", () => {
      const payload = buildSlackPayload({
        title: "Test Alert",
        importance: "info",
      });

      expect(payload.text).toContain("Test Alert");
      expect(payload.text).toContain("ℹ️");
      expect(payload.blocks).toHaveLength(1);
      expect(payload.blocks[0].type).toBe("section");
      expect(payload.attachments).toHaveLength(1);
      expect(payload.attachments![0].color).toBe("#575C64");
    });

    it("builds payload with title and body", () => {
      const payload = buildSlackPayload({
        title: "System Alert",
        body: "The system has recovered.",
        importance: "warning",
      });

      expect(payload.text).toContain("⚠️");
      expect(payload.blocks).toHaveLength(2);
      expect(payload.attachments![0].color).toBe("#B56A00");
    });

    it("builds payload with action button", () => {
      const payload = buildSlackPayload({
        title: "Incident Created",
        body: "A new incident requires attention.",
        importance: "critical",
        action: {
          label: "View Incident",
          url: "https://example.com/incident/123",
        },
      });

      expect(payload.text).toContain("🚨");
      expect(payload.blocks).toHaveLength(3); // header + body + actions

      const actionsBlock = payload.blocks[2];
      expect(actionsBlock.type).toBe("actions");

      const elements = actionsBlock.elements as Array<Record<string, unknown>>;
      expect(elements).toHaveLength(1);
      expect(elements[0].type).toBe("button");
      expect(elements[0].url).toBe("https://example.com/incident/123");
    });

    it("uses correct colors for importance levels", () => {
      const infoPayload = buildSlackPayload({
        title: "Info",
        importance: "info",
      });
      const warningPayload = buildSlackPayload({
        title: "Warning",
        importance: "warning",
      });
      const criticalPayload = buildSlackPayload({
        title: "Critical",
        importance: "critical",
      });

      expect(infoPayload.attachments![0].color).toBe("#575C64");
      expect(warningPayload.attachments![0].color).toBe("#B56A00");
      expect(criticalPayload.attachments![0].color).toBe("#C42A1C");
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
          title: "Test",
          importance: "info",
        });

        await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        expect(capturedUrl).toBe(webhookUrl);

        const parsedBody = JSON.parse(capturedBody!);
        expect(parsedBody.blocks).toBeDefined();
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
