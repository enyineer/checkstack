import { type NotificationDigest, type NotificationPayload } from "@checkstack/notification-backend-api";
import { describe, it, expect } from "bun:test";
import { buildTelegramDigest } from "./digest";
import { TELEGRAM_MAX_MESSAGE_LENGTH } from "./message";

const NOW = new Date("2026-05-01T10:00:00.000Z");

function item(over: Partial<NotificationPayload> = {}): NotificationPayload {
  return { title: "Item", importance: "info", type: "n", ...over };
}

function digestOf({
  items,
  total,
  importance = "info",
  inboxUrl = "https://checkstack.example/notifications",
}: {
  items: NotificationPayload[];
  total?: number;
  importance?: NotificationDigest["importance"];
  inboxUrl?: string;
}): NotificationDigest {
  return {
    reason: "quiet-hours-ended",
    items,
    totalCount: total ?? items.length,
    importance,
    windowStart: "2026-05-01T00:00:00.000Z",
    windowEnd: NOW.toISOString(),
    inboxUrl,
  };
}

describe("buildTelegramDigest", () => {
  it("renders a header, numbered linked items and an inbox button", () => {
    const m = buildTelegramDigest({
      digest: digestOf({
        items: [
          item({
            title: "DB down",
            importance: "critical",
            body: "**Primary** unreachable",
            action: { label: "View", url: "https://x.test/i/1" },
          }),
          item({ title: "Plain" }),
        ],
        importance: "critical",
      }),
      now: NOW,
    });
    expect(m.text).toContain("<b>Digest: 2 notifications</b>");
    expect(m.text).toContain("Held during your quiet hours");
    expect(m.text).toContain('1. 🚨 <a href="https://x.test/i/1">DB down</a>');
    expect(m.text).toContain("Primary unreachable");
    expect(m.text).toContain("2. ℹ️ <b>Plain</b>");
    expect(m.replyMarkup).toEqual({
      inline_keyboard: [
        [{ text: "Open inbox", url: "https://checkstack.example/notifications" }],
      ],
    });
    expect(m.disableNotification).toBe(false);
  });

  it("escapes HTML in titles and snippets", () => {
    const m = buildTelegramDigest({
      digest: digestOf({ items: [item({ title: "<script>x</script>", body: "salt & pepper" })] }),
      now: NOW,
    });
    expect(m.text).not.toContain("<script>");
    expect(m.text).toContain("&lt;script&gt;");
    expect(m.text).toContain("salt &amp; pepper");
  });

  it("never emits a non-http link", () => {
    const m = buildTelegramDigest({
      digest: digestOf({
        items: [item({ action: { label: "x", url: "javascript:alert(1)" } })],
      }),
      now: NOW,
    });
    expect(m.text).not.toContain("javascript");
  });

  it("drops items from the end to fit 4096 characters and counts them", () => {
    const items = Array.from({ length: 25 }, (_, i) =>
      item({ title: `Incident ${i} ${"t".repeat(150)}`, body: "b".repeat(400) }),
    );
    const m = buildTelegramDigest({ digest: digestOf({ items, total: 60 }), now: NOW });
    expect(m.text.length).toBeLessThanOrEqual(TELEGRAM_MAX_MESSAGE_LENGTH);
    const match = /and (\d+) more/.exec(m.text);
    expect(match).not.toBeNull();
    const shownCount = (m.text.match(/^\d+\. /gm) ?? []).length;
    expect(Number(match![1]) + shownCount).toBe(60);
    expect(m.text).toContain("1. ");
  });

  it("says how many more were held beyond the passed items", () => {
    const m = buildTelegramDigest({ digest: digestOf({ items: [item()], total: 5 }), now: NOW });
    expect(m.text).toContain("and 4 more");
  });

  it("handles an empty digest and an unreachable inbox url", () => {
    const m = buildTelegramDigest({
      digest: digestOf({ items: [], inboxUrl: "http://localhost:3000/notifications" }),
      now: NOW,
    });
    expect(m.text).toContain("Digest: 0 notifications");
    expect(m.replyMarkup).toBeUndefined();
  });
});
