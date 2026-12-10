import { describe, expect, it } from "bun:test";
import {
  buildEmailMessage,
  buildFromHeader,
  generateMessageId,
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

import {
  buildDigestEmail,
  buildThreadHeaders,
  generateMessageId,
} from "./message";
import type { NotificationDigest } from "@checkstack/backend-api";

const digestBase = (over: Partial<NotificationDigest> = {}): NotificationDigest => ({
  reason: "hourly",
  items: [
    {
      title: "DB <down>",
      body: "Primary & replica unreachable",
      importance: "critical",
      type: "n",
      source: "Incidents",
      timestamp: "2026-05-01T09:48:00.000Z",
      action: { label: "View", url: "https://app.test/i/1" },
    },
    {
      title: "Bad link",
      importance: "info",
      type: "n",
      action: { label: "x", url: "javascript:alert(1)" },
    },
  ],
  totalCount: 2,
  importance: "critical",
  windowStart: "2026-05-01T09:00:00.000Z",
  windowEnd: "2026-05-01T10:00:00.000Z",
  inboxUrl: "https://app.test/notifications",
  ...over,
});

describe("digest email", () => {
  const build = (digest: NotificationDigest) =>
    buildDigestEmail({ digest, layout: {}, now: NOW });

  it("has the count in the subject and html + plain parts", () => {
    const m = build(digestBase());
    expect(m.subject).toBe("Digest: 2 notifications");
    expect(m.html).toContain("Hourly digest");
    expect(m.html).toContain('href="https://app.test/i/1"');
    expect(m.html).toContain("Open inbox");
    expect(m.text).toContain("1. 🚨 DB <down>");
    expect(m.text).toContain("https://app.test/i/1");
    expect(m.text).toContain("Open inbox: https://app.test/notifications");
  });

  it("escapes html and never emits a non-http href", () => {
    const m = build(digestBase());
    expect(m.html).toContain("DB &lt;down&gt;");
    expect(m.html).not.toContain("DB <down>");
    expect(m.html).toContain("Primary &amp; replica");
    expect(m.html).not.toContain("javascript:");
  });

  it("states how many more were held", () => {
    const m = build(digestBase({ totalCount: 30 }));
    expect(m.html).toContain("and 28 more");
    expect(m.text).toContain("and 28 more");
  });

  it("handles an empty digest and a singular count", () => {
    expect(build(digestBase({ items: [], totalCount: 0 })).subject).toBe(
      "Digest: 0 notifications",
    );
    expect(
      build(digestBase({ items: [digestBase().items[0]!], totalCount: 1 })).subject,
    ).toBe("Digest: 1 notification");
  });
});

describe("message ids and thread headers", () => {
  it("builds <uuid@domain> from the From domain", () => {
    expect(
      generateMessageId({ fromAddress: "ops@example.com", uuid: "abc" }),
    ).toBe("<abc@example.com>");
  });

  it("sanitises the domain and falls back", () => {
    expect(
      generateMessageId({ fromAddress: "a@ex ample>.com\r\nBcc: x", uuid: "u" }),
    ).toMatch(/^<u@[\w.-]+>$/);
    expect(generateMessageId({ fromAddress: "nodomain", uuid: "u" })).toBe(
      "<u@checkstack.local>",
    );
  });

  it("references the root in both headers and rejects malformed ids", () => {
    expect(buildThreadHeaders({ rootMessageId: "<r@h.test>" })).toEqual({
      inReplyTo: "<r@h.test>",
      references: "<r@h.test>",
    });
    expect(buildThreadHeaders({ rootMessageId: "r@h.test" })).toBeUndefined();
    expect(buildThreadHeaders({ rootMessageId: "<a@b>\r\nX: y" })).toBeUndefined();
    expect(buildThreadHeaders({ rootMessageId: undefined })).toBeUndefined();
  });
});

describe("generateMessageId", () => {
  it("strips leading and trailing dots from the domain", () => {
    expect(
      generateMessageId({ fromAddress: "a@..mail.example.com..", uuid: "u" }),
    ).toBe("<u@mail.example.com>");
  });

  it("falls back when only dots remain, and stays fast on long dot runs", () => {
    expect(generateMessageId({ fromAddress: "a@....", uuid: "u" })).toBe(
      "<u@checkstack.local>",
    );
    const started = performance.now();
    generateMessageId({ fromAddress: `a@${".".repeat(100_000)}x`, uuid: "u" });
    expect(performance.now() - started).toBeLessThan(200);
  });
});
