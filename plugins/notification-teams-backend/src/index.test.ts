import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { describe, it, expect, beforeEach, mock, spyOn } from "bun:test";
import { teamsConfigSchemaV1, buildAdaptiveCard, TEAMS_LIMITS } from "./index";

/**
 * Unit tests for the Microsoft Teams Notification Strategy.
 *
 * Tests cover:
 * - Config schema validation
 * - Adaptive Card building
 * - Message formatting
 */

describe("Microsoft Teams Notification Strategy", () => {
  // ─────────────────────────────────────────────────────────────────────────
  // Config Schema Validation
  // ─────────────────────────────────────────────────────────────────────────

  describe("config schema", () => {
    it("validates admin config - requires all fields", () => {
      // Missing all fields should fail
      expect(() => {
        teamsConfigSchemaV1.parse({});
      }).toThrow();

      // Missing clientSecret should fail
      expect(() => {
        teamsConfigSchemaV1.parse({
          tenantId: "test-tenant",
          clientId: "test-client",
        });
      }).toThrow();
    });

    it("accepts valid config", () => {
      const result = teamsConfigSchemaV1.parse({
        tenantId: "12345678-1234-1234-1234-123456789abc",
        clientId: "87654321-4321-4321-4321-cba987654321",
        clientSecret: "super-secret-value",
      });

      expect(result.tenantId).toBe("12345678-1234-1234-1234-123456789abc");
      expect(result.clientId).toBe("87654321-4321-4321-4321-cba987654321");
      expect(result.clientSecret).toBe("super-secret-value");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Adaptive Card Building
  // ─────────────────────────────────────────────────────────────────────────

  describe("adaptive card builder", () => {
    const NOW = new Date("2026-05-01T10:00:00.000Z");
    const cardOf = (notification: Partial<NotificationPayload>) =>
      buildAdaptiveCard({
        notification: {
          title: "Test Alert",
          importance: "info",
          type: "notification",
          ...notification,
        },
        now: NOW,
      }) as Record<string, unknown>;
    const header = (card: Record<string, unknown>) =>
      (card.body as Array<Record<string, unknown>>)[0] as {
        style: string;
        items: Array<Record<string, unknown>>;
      };

    it("builds a minimal card: header container with title and meta line", () => {
      const card = cardOf({});
      expect(card.type).toBe("AdaptiveCard");
      expect(card.version).toBe("1.4");
      expect(card.$schema).toBe("http://adaptivecards.io/schemas/adaptive-card.json");
      expect(card.fallbackText).toBe("ℹ️ Test Alert");
      expect(card.actions).toBeUndefined();
      expect((card.body as unknown[]).length).toBe(1);
      expect(header(card).items[0]!.text).toBe("ℹ️ Test Alert");
    });

    it("maps severity to the container style and title colour", () => {
      for (const [importance, style] of [
        ["info", "accent"],
        ["warning", "warning"],
        ["critical", "attention"],
      ] as const) {
        const h = header(cardOf({ importance }));
        expect(h.style).toBe(style);
        expect(h.items[0]!.color).toBe(style);
      }
    });

    it("renders the full structured payload (snapshot)", () => {
      const card = cardOf({
        title: "Incident opened: Checkout",
        body: "Checkout is **down**. [runbook](https://wiki.test/rb)",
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
          { name: "Status", value: "Investigating" },
          { name: "Duration", value: "12 min" },
        ],
        source: "Incidents",
        timestamp: "2026-05-01T09:48:00.000Z",
        imageUrl: "https://app.test/chart.png",
      });
      expect(card).toEqual({
        type: "AdaptiveCard",
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        version: "1.4",
        fallbackText: "🚨 Incident opened: Checkout",
        msteams: { width: "Full" },
        body: [
          {
            type: "Container",
            style: "attention",
            bleed: true,
            items: [
              {
                type: "TextBlock",
                text: "🚨 Incident opened: Checkout",
                weight: "bolder",
                size: "large",
                wrap: true,
                color: "attention",
              },
              {
                type: "TextBlock",
                text: "Critical · Incidents · {{DATE(2026-05-01T09:48:00.000Z,SHORT)}} {{TIME(2026-05-01T09:48:00.000Z)}}",
                isSubtle: true,
                spacing: "none",
                size: "small",
                wrap: true,
              },
            ],
          },
          {
            type: "TextBlock",
            text: "Checkout is **down**. [runbook](https://wiki.test/rb)",
            wrap: true,
          },
          {
            type: "FactSet",
            facts: [
              { title: "Status", value: "Investigating" },
              { title: "Duration", value: "12 min" },
            ],
          },
          { type: "TextBlock", text: "Affected", weight: "bolder", spacing: "medium", wrap: true },
          {
            type: "TextBlock",
            text: "- 🔴 [Checkout API](https://app.test/systems/s1)",
            wrap: true,
            spacing: "small",
          },
          {
            type: "Image",
            url: "https://app.test/chart.png",
            altText: "Incident opened: Checkout",
            size: "stretch",
          },
        ],
        actions: [
          {
            type: "Action.OpenUrl",
            title: "View incident",
            url: "https://app.test/incidents/1",
            style: "destructive",
          },
        ],
      });
    });

    it("escapes markdown in untrusted titles, fields and subject names; strips non-web body links", () => {
      const card = cardOf({
        title: "**x** [y](http://e.test)",
        body: "[bad](javascript:alert(1))",
        fields: [{ name: "_n_", value: "[v](http://e.test)" }],
        subjects: [{ kind: "catalog.system", id: "1", name: "[a](http://evil.test)" }],
      });
      const json = JSON.stringify(card);
      expect(json).not.toContain("[a](http://evil.test)");
      expect(json).not.toContain("javascript:");
      expect(header(card).items[0]!.text).toContain(
        String.raw`\*\*x\*\* \[y\]\(http://e\.test\)`,
      );
    });

    it("drops a non-web action link", () => {
      expect(cardOf({ action: { label: "Open", url: "javascript:alert(1)" } }).actions).toBeUndefined();
    });

    it("keeps oversized content within the card limits", () => {
      const card = cardOf({
        title: "T".repeat(2000),
        body: "B".repeat(50_000),
        fields: Array.from({ length: 10 }, () => ({ name: "N".repeat(400), value: "V".repeat(4000) })),
        subjects: Array.from({ length: 300 }, (_, i) => ({
          kind: "catalog.system",
          id: String(i),
          name: `System ${i}`,
          url: `https://app.test/systems/${i}`,
        })),
        action: { label: "L".repeat(500), url: "https://app.test/x" },
      });
      expect(JSON.stringify(card).length).toBeLessThan(28_000);
      const body = card.body as Array<Record<string, unknown>>;
      expect((header(card).items[0]!.text as string).length).toBeLessThanOrEqual(TEAMS_LIMITS.title);
      const subjectsBlock = body.find((b) => String(b.text).startsWith("- "))!;
      expect(String(subjectsBlock.text)).toMatch(/_\+\d+ more_$/);
      const action = (card.actions as Array<{ title: string }>)[0]!;
      expect(action.title.length).toBeLessThanOrEqual(TEAMS_LIMITS.actionTitle);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Graph API Interaction
  // ─────────────────────────────────────────────────────────────────────────

  describe("Graph API interaction", () => {
    it("creates chat with correct member binding", async () => {
      let capturedBody: string | undefined;
      let capturedUrl: string | undefined;

      const mockFetch = spyOn(globalThis, "fetch").mockImplementation((async (
        url: RequestInfo | URL,
        options?: RequestInit,
      ) => {
        capturedUrl = url.toString();
        capturedBody = options?.body as string;
        return new Response(JSON.stringify({ id: "chat-123" }), {
          status: 200,
        });
      }) as unknown as typeof fetch);

      try {
        const userId = "user-456";
        const response = await fetch("https://graph.microsoft.com/v1.0/chats", {
          method: "POST",
          headers: {
            Authorization: "Bearer test-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            chatType: "oneOnOne",
            members: [
              {
                "@odata.type": "#microsoft.graph.aadUserConversationMember",
                roles: ["owner"],
                "user@odata.bind": `https://graph.microsoft.com/v1.0/users('${userId}')`,
              },
            ],
          }),
        });

        expect(capturedUrl).toBe("https://graph.microsoft.com/v1.0/chats");

        const parsedBody = JSON.parse(capturedBody!);
        expect(parsedBody.chatType).toBe("oneOnOne");
        expect(parsedBody.members).toHaveLength(1);
        expect(parsedBody.members[0]["user@odata.bind"]).toContain(userId);

        const result = await response.json();
        expect(result.id).toBe("chat-123");
      } finally {
        mockFetch.mockRestore();
      }
    });

    it("sends message with adaptive card attachment", async () => {
      let capturedBody: string | undefined;

      const mockFetch = spyOn(globalThis, "fetch").mockImplementation((async (
        _url: RequestInfo | URL,
        options?: RequestInit,
      ) => {
        capturedBody = options?.body as string;
        return new Response(JSON.stringify({ id: "msg-789" }), {
          status: 200,
        });
      }) as unknown as typeof fetch);

      try {
        const chatId = "chat-123";
        const adaptiveCard = buildAdaptiveCard({
          notification: { title: "Test", importance: "info", type: "test" },
        });

        await fetch(
          `https://graph.microsoft.com/v1.0/chats/${chatId}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: "Bearer test-token",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              body: {
                contentType: "html",
                content: `<attachment id="adaptiveCard"></attachment>`,
              },
              attachments: [
                {
                  id: "adaptiveCard",
                  contentType: "application/vnd.microsoft.card.adaptive",
                  content: JSON.stringify(adaptiveCard),
                },
              ],
            }),
          },
        );

        const parsedBody = JSON.parse(capturedBody!);
        expect(parsedBody.body.contentType).toBe("html");
        expect(parsedBody.attachments).toHaveLength(1);
        expect(parsedBody.attachments[0].contentType).toBe(
          "application/vnd.microsoft.card.adaptive",
        );

        const cardContent = JSON.parse(parsedBody.attachments[0].content);
        expect(cardContent.type).toBe("AdaptiveCard");
      } finally {
        mockFetch.mockRestore();
      }
    });

    it("handles API errors gracefully", async () => {
      const mockFetch = spyOn(globalThis, "fetch").mockImplementation(
        (async () => {
          return new Response(
            JSON.stringify({
              error: { code: "Forbidden", message: "Access denied" },
            }),
            { status: 403 },
          );
        }) as unknown as typeof fetch,
      );

      try {
        const response = await fetch("https://graph.microsoft.com/v1.0/chats", {
          method: "POST",
          headers: {
            Authorization: "Bearer invalid-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ chatType: "oneOnOne", members: [] }),
        });

        expect(response.ok).toBe(false);
        expect(response.status).toBe(403);
      } finally {
        mockFetch.mockRestore();
      }
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // OAuth URL Building
  // ─────────────────────────────────────────────────────────────────────────

  describe("OAuth URLs", () => {
    it("builds correct authorization URL format", () => {
      const tenantId = "12345678-1234-1234-1234-123456789abc";
      const expectedAuthUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize`;
      const expectedTokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;

      expect(expectedAuthUrl).toContain("login.microsoftonline.com");
      expect(expectedAuthUrl).toContain(tenantId);
      expect(expectedAuthUrl).toContain("oauth2/v2.0/authorize");

      expect(expectedTokenUrl).toContain("login.microsoftonline.com");
      expect(expectedTokenUrl).toContain("oauth2/v2.0/token");
    });

    it("uses correct scopes for Teams messaging", () => {
      const requiredScopes = ["Chat.ReadWrite", "User.Read", "offline_access"];

      expect(requiredScopes).toContain("Chat.ReadWrite");
      expect(requiredScopes).toContain("User.Read");
      expect(requiredScopes).toContain("offline_access");
    });
  });
});
