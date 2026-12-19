import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import {
  buildWebexMarkdown,
  escapeWebexMarkdown,
  WEBEX_MAX_MARKDOWN_BYTES,
} from "./message";

const NOW = new Date("2026-05-01T10:00:00.000Z");
const payload = (o: Partial<NotificationPayload> = {}): NotificationPayload => ({
  title: "Incident opened: Checkout",
  importance: "critical",
  type: "notification",
  ...o,
});

describe("buildWebexMarkdown", () => {
  it("renders the full structured message (snapshot)", () => {
    expect(
      buildWebexMarkdown({
        notification: payload({
          body: "Checkout is **down**.",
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
        }),
        now: NOW,
      }),
    ).toBe(
      [
        "🚨 **Incident opened: Checkout**",
        "Checkout is **down**.",
        "**Status:** Investigating",
        "**Affected**\n- 🔴 [Checkout API](https://app.test/systems/s1)",
        "[View incident](https://app.test/incidents/1)",
        "_Critical · Incidents · 2026-05-01 09:48 UTC_",
      ].join("\n\n"),
    );
  });

  it("cannot raise a mention or forge markup through untrusted text", () => {
    const md = buildWebexMarkdown({
      notification: payload({
        title: "<@all> **x**",
        body: "ping <@personEmail:boss@corp.test> [bad](javascript:alert(1))",
        fields: [{ name: "<@all>", value: "<@all>" }],
        subjects: [{ kind: "catalog.system", id: "1", name: "<@all>" }],
      }),
      now: NOW,
    });
    expect(md).not.toContain("<@");
    expect(md).not.toContain("javascript:");
  });

  it("stays under Webex's byte limit with multi-byte content", () => {
    const md = buildWebexMarkdown({
      notification: payload({
        body: "日本語のテキスト。".repeat(3000),
        fields: Array.from({ length: 10 }, (_, i) => ({ name: `f${i}`, value: "値".repeat(500) })),
        subjects: Array.from({ length: 25 }, (_, i) => ({
          kind: "catalog.system",
          id: String(i),
          name: `System ${i}`,
          url: `https://app.test/systems/${i}`,
        })),
      }),
      now: NOW,
    });
    expect(new TextEncoder().encode(md).length).toBeLessThanOrEqual(WEBEX_MAX_MARKDOWN_BYTES);
    expect(md).toContain("_Critical");
  });

  it("escapes markdown control characters", () => {
    expect(escapeWebexMarkdown({ text: "a*b_c[d](e)<f>" })).toBe(String.raw`a\*b\_c\[d\]\(e\)&lt;f&gt;`);
  });
});
