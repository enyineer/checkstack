import { describe, expect, it } from "bun:test";
import {
  buildEmailMessage,
  buildFromHeader,
  sanitizeSubject,
} from "./message";

const NOW = new Date("2026-05-01T10:00:00.000Z");

const full = {
  title: "Incident opened: Checkout",
  body: "Checkout is **down**. [runbook](https://wiki.test/rb) [bad](javascript:alert(1))",
  importance: "critical" as const,
  action: { label: "View incident", url: "https://app.test/incidents/1" },
  subjects: [
    {
      kind: "catalog.system",
      id: "s1",
      name: "Checkout API",
      url: "https://app.test/systems/s1",
      status: "unhealthy" as const,
    },
  ],
  fields: [{ name: "Status", value: "Investigating" }],
  source: "Incidents",
  timestamp: "2026-05-01T09:48:00.000Z",
  type: "notification",
};

describe("plain-text part", () => {
  it("carries body, fields, affected list, link and source/time (snapshot)", () => {
    expect(buildEmailMessage({ notification: full, layout: {}, now: NOW }).text).toBe(
      [
        "Incident opened: Checkout",
        "Checkout is down. runbook bad",
        "Status: Investigating",
        "Affected:\n🔴 Checkout API (https://app.test/systems/s1)",
        "View incident: https://app.test/incidents/1",
        "Critical · Incidents · 2026-05-01 09:48 UTC",
      ].join("\n\n"),
    );
  });
});

describe("buildEmailMessage", () => {
  const message = buildEmailMessage({
    notification: full,
    layout: { footerText: "Footer" },
    now: NOW,
  });

  it("uses the title as the subject and renders the rich HTML", () => {
    expect(message.subject).toBe("Incident opened: Checkout");
    expect(message.html).toContain("Investigating");
    expect(message.html).toContain("Incidents · 2026-05-01 09:48 UTC");
    expect(message.html).toContain("https://app.test/incidents/1");
    expect(message.html).not.toContain("javascript:");
  });
});

describe("header hardening", () => {
  it("flattens CR/LF in the subject so a title cannot inject headers", () => {
    expect(sanitizeSubject({ title: "Hi\r\nBcc: attacker@evil.test" })).toBe(
      "Hi Bcc: attacker@evil.test",
    );
    expect(sanitizeSubject({ title: "x".repeat(500) }).length).toBeLessThanOrEqual(200);
    expect(sanitizeSubject({ title: "\n" })).toBe("Notification");
  });

  it("quotes the display name safely", () => {
    expect(buildFromHeader({ fromAddress: "a@b.test", fromName: 'Ops "Team"\r\nBcc: x' })).toBe(
      String.raw`"Ops \"Team\" Bcc: x" <a@b.test>`,
    );
    expect(buildFromHeader({ fromAddress: "a@b.test" })).toBe("a@b.test");
  });
});
