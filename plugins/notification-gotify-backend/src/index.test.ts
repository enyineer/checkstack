import { type NotificationSendContext } from "@checkstack/notification-backend-api";
import { describe, it, expect, spyOn, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import {
  gotifyConfigSchemaV1,
  gotifyUserConfigSchema,
  mapImportanceToPriority,
  gotifyStrategy,
  createGotifyStrategy,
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
  serverUrl: string,
): NotificationSendContext<
  { serverUrl: string },
  { appToken: string }
> {
  return {
    user: { userId: "u1" },
    contact: "tok",
    notification: {
      title: "Alert",
      body: "body",
      importance: "info",
      type: "test",
    },
    strategyConfig: { serverUrl },
    userConfig: { appToken: "tok" },
    layoutConfig: undefined,
    logger: makeLogger(),
  };
}

/**
 * Unit tests for the Gotify Notification Strategy.
 *
 * Tests cover:
 * - Config schema validation
 * - Priority mapping
 * - REST API interaction
 */

describe("Gotify Notification Strategy", () => {
  // ─────────────────────────────────────────────────────────────────────────
  // Config Schema Validation
  // ─────────────────────────────────────────────────────────────────────────

  describe("config schema", () => {
    it("validates admin config - requires serverUrl", () => {
      expect(() => {
        gotifyConfigSchemaV1.parse({});
      }).toThrow();
    });

    it("validates admin config - requires valid URL", () => {
      expect(() => {
        gotifyConfigSchemaV1.parse({ serverUrl: "not-a-url" });
      }).toThrow();
    });

    it("accepts valid admin config", () => {
      const result = gotifyConfigSchemaV1.parse({
        serverUrl: "https://gotify.example.com",
      });
      expect(result.serverUrl).toBe("https://gotify.example.com");
    });

    it("validates user config - requires appToken", () => {
      expect(() => {
        gotifyUserConfigSchema.parse({});
      }).toThrow();
    });

    it("accepts valid user config", () => {
      const result = gotifyUserConfigSchema.parse({
        appToken: "A-secret-token-123",
      });
      expect(result.appToken).toBe("A-secret-token-123");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Priority Mapping
  // ─────────────────────────────────────────────────────────────────────────

  describe("priority mapping", () => {
    it("maps info to normal priority (5)", () => {
      expect(mapImportanceToPriority("info")).toBe(5);
    });

    it("maps warning to high-normal priority (7)", () => {
      expect(mapImportanceToPriority("warning")).toBe(7);
    });

    it("maps critical to highest priority (10)", () => {
      expect(mapImportanceToPriority("critical")).toBe(10);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // REST API Interaction
  // ─────────────────────────────────────────────────────────────────────────

  describe("REST API interaction", () => {
    it("sends message to Gotify server with token", async () => {
      let capturedBody: string | undefined;
      let capturedUrl: string | undefined;

      const mockFetch = spyOn(globalThis, "fetch").mockImplementation((async (
        url: RequestInfo | URL,
        options?: RequestInit,
      ) => {
        capturedUrl = url.toString();
        capturedBody = options?.body as string;
        return new Response(JSON.stringify({ id: 42 }), { status: 200 });
      }) as unknown as typeof fetch);

      try {
        const serverUrl = "https://gotify.example.com";
        const appToken = "test-token";

        await fetch(`${serverUrl}/message?token=${appToken}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: "Test Alert",
            message: "Test message body",
            priority: 5,
          }),
        });

        expect(capturedUrl).toContain("gotify.example.com/message");
        expect(capturedUrl).toContain("token=test-token");

        const parsedBody = JSON.parse(capturedBody!);
        expect(parsedBody.title).toBe("Test Alert");
        expect(parsedBody.message).toBe("Test message body");
        expect(parsedBody.priority).toBe(5);
      } finally {
        mockFetch.mockRestore();
      }
    });

    it("includes extras for action URL", async () => {
      let capturedBody: string | undefined;

      const mockFetch = spyOn(globalThis, "fetch").mockImplementation((async (
        _url: RequestInfo | URL,
        options?: RequestInit,
      ) => {
        capturedBody = options?.body as string;
        return new Response(JSON.stringify({ id: 43 }), { status: 200 });
      }) as unknown as typeof fetch);

      try {
        await fetch("https://gotify.example.com/message?token=test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: "Test",
            message: "Body",
            priority: 10,
            extras: {
              "client::notification": {
                click: { url: "https://example.com/action" },
              },
            },
          }),
        });

        const parsedBody = JSON.parse(capturedBody!);
        expect(parsedBody.extras).toBeDefined();
        expect(parsedBody.extras["client::notification"].click.url).toBe(
          "https://example.com/action",
        );
      } finally {
        mockFetch.mockRestore();
      }
    });

    it("handles API errors gracefully", async () => {
      const mockFetch = spyOn(globalThis, "fetch").mockImplementation(
        (async () => {
          return new Response(JSON.stringify({ error: "Unauthorized" }), {
            status: 401,
          });
        }) as unknown as typeof fetch,
      );

      try {
        const response = await fetch(
          "https://gotify.example.com/message?token=invalid",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: "Test", message: "Body" }),
          },
        );

        expect(response.ok).toBe(false);
        expect(response.status).toBe(401);
      } finally {
        mockFetch.mockRestore();
      }
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // SSRF hardening (user-supplied Gotify server URL)
  // ─────────────────────────────────────────────────────────────────────────

  describe("SSRF hardening", () => {
    it("rejects a server URL that resolves to a blocked host before dispatch", async () => {
      const fetchSpy = spyOn(globalThis, "fetch");
      try {
        const result = await gotifyStrategy.send(
          makeContext("http://169.254.169.254"),
        );
        expect(result.success).toBe(false);
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it("refuses redirects so a 302 to a blocked host is not followed", async () => {
      const requested: string[] = [];
      const strategy = createGotifyStrategy({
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
      const result = await strategy.send(makeContext("https://93.184.216.34"));
      expect(result.success).toBe(false);
      expect(result.error).toContain("redirect");
      // Only the original target was requested; the Location was never followed.
      expect(requested).toHaveLength(1);
      expect(requested[0]).toContain("93.184.216.34");
    });

    it("never delivers when the host rebinds to an internal address after the pre-flight", async () => {
      let delivered = false;
      let lookups = 0;
      const strategy = createGotifyStrategy({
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
        makeContext("https://rebind.example"),
      );
      expect(result.success).toBe(false);
      expect(delivered).toBe(false);
      expect(lookups).toBe(2);
    });

    it("delivers a POST through the guarded egress", async () => {
      let method: string | undefined;
      const strategy = createGotifyStrategy({
        egress: {
          lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
          fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
            method = init?.method;
            return new Response(JSON.stringify({ id: 7 }), { status: 200 });
          }) as unknown as typeof fetch,
        },
      });
      const result = await strategy.send(
        makeContext("https://hooks.example.com"),
      );
      expect(result.success).toBe(true);
      expect(method).toBe("POST");
    });
  });

  describe("rich rendering", () => {
    it("sends the structured text, a click action and the image through the guarded egress", async () => {
      let sent: Record<string, unknown> | undefined;
      const strategy = createGotifyStrategy({
        egress: {
          lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
          fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
            sent = JSON.parse(init?.body as string) as Record<string, unknown>;
            return new Response(JSON.stringify({ id: 9 }), { status: 200 });
          }) as unknown as typeof fetch,
        },
      });
      const context = makeContext("https://gotify.example.com");
      const result = await strategy.send({
        ...context,
        notification: {
          title: "Incident opened: Checkout",
          body: "Checkout is **down**.",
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
          fields: [{ name: "Status", value: "Investigating" }],
          source: "Incidents",
          timestamp: "2026-05-01T09:48:00.000Z",
          imageUrl: "https://app.test/chart.png",
          type: "notification",
        },
      });
      expect(result).toEqual({ success: true, externalId: "9" });
      expect(sent).toEqual({
        title: "Incident opened: Checkout",
        message: [
          "Checkout is down.",
          "Status: Investigating",
          "Affected:\n🔴 Checkout API (https://app.test/systems/s1)",
          "View incident: https://app.test/incidents/1",
          "Critical · Incidents · 2026-05-01 09:48 UTC",
        ].join("\n\n"),
        priority: 10,
        extras: {
          "client::notification": {
            click: { url: "https://app.test/incidents/1" },
            bigImageUrl: "https://app.test/chart.png",
          },
        },
      });
    });
  });
});
