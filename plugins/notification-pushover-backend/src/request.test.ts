import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { buildPushoverParams, PUSHOVER_LIMITS } from "./request";

const NOW = new Date("2026-05-01T10:00:00.000Z");
const payload = (o: Partial<NotificationPayload> = {}): NotificationPayload => ({
  title: "Incident opened: Checkout",
  importance: "critical",
  type: "notification",
  ...o,
});

describe("buildPushoverParams", () => {
  it("builds the full request (snapshot)", () => {
    expect(
      buildPushoverParams({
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
    ).toEqual({
      title: "🚨 Incident opened: Checkout",
      message: [
        "Checkout is down.",
        "<b>Status:</b> Investigating",
        '<b>Affected</b>\n🔴 <a href="https://app.test/systems/s1">Checkout API</a>',
        "<i>Critical · Incidents · 2026-05-01 09:48 UTC</i>",
      ].join("\n\n"),
      priority: 2,
      html: 1,
      timestamp: 1_777_628_880,
      url: "https://app.test/incidents/1",
      url_title: "View incident",
    });
  });

  it("escapes HTML in body, fields and subject names", () => {
    const { message } = buildPushoverParams({
      notification: payload({
        body: "<script>x</script> & <b>y</b>",
        fields: [{ name: "<i>n</i>", value: "<u>v</u>" }],
        subjects: [{ kind: "catalog.system", id: "1", name: "<a href=x>" }],
      }),
      now: NOW,
    });
    expect(String(message)).not.toContain("<script>");
    expect(String(message)).not.toContain("<a href=x>");
    expect(String(message)).not.toContain("<u>");
    // Raw HTML in the body is stripped by the plain-text conversion, and any
    // remaining `&` is escaped for Pushover's HTML parser.
    expect(String(message)).toContain("&amp; y");
  });

  it("respects Pushover's length limits for oversized content", () => {
    const params = buildPushoverParams({
      notification: payload({
        title: "T".repeat(1000),
        body: "word ".repeat(2000),
        fields: Array.from({ length: 10 }, (_, i) => ({ name: `f${i}`, value: "v".repeat(300) })),
        subjects: Array.from({ length: 100 }, (_, i) => ({
          kind: "catalog.system",
          id: String(i),
          name: `System ${i}`,
          url: `https://app.test/systems/${i}`,
        })),
        action: { label: "L".repeat(300), url: "https://app.test/x" },
      }),
      now: NOW,
    });
    expect(String(params.title).length).toBeLessThanOrEqual(PUSHOVER_LIMITS.title);
    expect(String(params.message).length).toBeLessThanOrEqual(PUSHOVER_LIMITS.message);
    expect(String(params.url_title).length).toBeLessThanOrEqual(PUSHOVER_LIMITS.urlTitle);
    expect(String(params.message)).toContain("<i>Critical");
  });

  it("drops a too-long or non-web link instead of sending a request Pushover rejects", () => {
    expect(
      buildPushoverParams({
        notification: payload({
          action: { label: "x", url: `https://app.test/${"a".repeat(600)}` },
        }),
        now: NOW,
      }).url,
    ).toBeUndefined();
    expect(
      buildPushoverParams({
        notification: payload({ action: { label: "x", url: "javascript:alert(1)" } }),
        now: NOW,
      }).url,
    ).toBeUndefined();
  });
});
