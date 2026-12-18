import { type NotificationDigest, type NotificationPayload } from "@checkstack/notification-backend-api";
import { describe, it, expect } from "bun:test";
import { buildSlackDigestPayload, SLACK_DIGEST_LIMITS } from "./digest";

function item(
  n: number,
  overrides: Partial<NotificationPayload> = {},
): NotificationPayload {
  return {
    title: `Incident ${n}`,
    body: `Body **${n}** with [link](https://example.com/${n})`,
    importance: "info",
    type: "notification",
    action: { label: "View", url: `https://checkstack.example/i/${n}` },
    timestamp: "2026-01-01T10:00:00Z",
    ...overrides,
  };
}

function digest(
  items: NotificationPayload[],
  overrides: Partial<NotificationDigest> = {},
): NotificationDigest {
  return {
    reason: "quiet-hours-ended",
    items,
    totalCount: items.length,
    importance: "warning",
    windowStart: "2026-01-01T00:00:00Z",
    windowEnd: "2026-01-01T07:00:00Z",
    inboxUrl: "https://checkstack.example/notifications",
    ...overrides,
  };
}

describe("buildSlackDigestPayload", () => {
  it("builds header, context, item section and inbox button in a coloured attachment", () => {
    const payload = buildSlackDigestPayload({ digest: digest([item(1), item(2)]) });
    expect(payload.text).toContain("Digest: 2 notifications");
    const [attachment] = payload.attachments;
    expect(attachment!.color).toBe("#B56A00");
    const types = attachment!.blocks.map((b) => b.type);
    expect(types).toEqual(["header", "context", "section", "actions"]);
    const section = attachment!.blocks[2] as { text: { text: string } };
    expect(section.text.text).toContain("<https://checkstack.example/i/1|Incident 1>");
    expect(section.text.text).toContain("Incident 2");
    const actions = attachment!.blocks[3] as { elements: Array<{ url: string }> };
    expect(actions.elements[0]!.url).toBe("https://checkstack.example/notifications");
  });

  it("escapes untrusted text so it cannot ping or forge links", () => {
    const payload = buildSlackDigestPayload({
      digest: digest([
        item(1, {
          title: "<!channel> & <@U1>",
          body: "<!here> look",
          action: undefined,
        }),
      ]),
    });
    const section = payload.attachments[0]!.blocks[2] as { text: { text: string } };
    expect(section.text.text).not.toContain("<!channel>");
    expect(section.text.text).toContain("&lt;!channel&gt; &amp; &lt;@U1&gt;");
    expect(section.text.text).not.toContain("<!here>");
  });

  it("neutralises `|` and `>` inside a link url", () => {
    const payload = buildSlackDigestPayload({
      digest: digest([item(1, { action: { label: "x", url: "https://e.com/a|b>c" } })]),
    });
    const section = payload.attachments[0]!.blocks[2] as { text: { text: string } };
    expect(section.text.text).toContain("<https://e.com/a%7Cb%3Ec|Incident 1>");
  });

  it("says +N more when more were held than shown", () => {
    const payload = buildSlackDigestPayload({
      digest: digest([item(1)], { totalCount: 14 }),
    });
    const blocks = payload.attachments[0]!.blocks;
    const more = blocks.find(
      (b) => b.type === "context" && JSON.stringify(b).includes("more"),
    );
    expect(JSON.stringify(more)).toContain("+13 more");
  });

  it("stays within 50 blocks and 3000 characters per section for a large digest", () => {
    const items = Array.from({ length: 200 }, (_, n) =>
      item(n, { body: "x".repeat(600), title: "t".repeat(200) }),
    );
    const payload = buildSlackDigestPayload({ digest: digest(items, { totalCount: 500 }) });
    const blocks = payload.attachments[0]!.blocks;
    expect(blocks.length).toBeLessThanOrEqual(SLACK_DIGEST_LIMITS.blocks);
    for (const block of blocks) {
      if (block.type === "section") {
        const text = (block as { text: { text: string } }).text.text;
        expect(text.length).toBeLessThanOrEqual(SLACK_DIGEST_LIMITS.sectionText);
      }
    }
    expect(JSON.stringify(blocks)).toContain("more");
  });

  it("renders an empty digest without item sections", () => {
    const payload = buildSlackDigestPayload({
      digest: digest([], { inboxUrl: undefined, importance: "info" }),
    });
    const types = payload.attachments[0]!.blocks.map((b) => b.type);
    expect(types).toEqual(["header", "context"]);
  });

  it("drops a non-http inbox url", () => {
    const payload = buildSlackDigestPayload({
      digest: digest([item(1)], { inboxUrl: "javascript:alert(1)" }),
    });
    expect(payload.attachments[0]!.blocks.some((b) => b.type === "actions")).toBe(false);
  });
});
