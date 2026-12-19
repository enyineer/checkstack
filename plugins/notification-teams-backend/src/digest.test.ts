import { type NotificationDigest, type NotificationPayload } from "@checkstack/notification-backend-api";
import { describe, it, expect } from "bun:test";
import { buildDigestCard, TEAMS_DIGEST_LIMITS } from "./digest";
import { buildAdaptiveCard } from "./index";

const NOW = new Date("2026-05-01T10:00:00.000Z");

function item(over: Partial<NotificationPayload> = {}): NotificationPayload {
  return { title: "Item", importance: "info", type: "notification", ...over };
}

function digestOf({
  items,
  total,
  importance = "info",
}: {
  items: NotificationPayload[];
  total?: number;
  importance?: NotificationDigest["importance"];
}): NotificationDigest {
  return {
    reason: "daily",
    items,
    totalCount: total ?? items.length,
    importance,
    windowStart: "2026-05-01T06:00:00.000Z",
    windowEnd: NOW.toISOString(),
    inboxUrl: "https://checkstack.example/notifications",
  };
}

type Card = {
  version: string;
  body: Array<Record<string, unknown>>;
  actions?: Array<Record<string, unknown>>;
  fallbackText: string;
};

const cardOf = (digest: NotificationDigest) =>
  buildDigestCard({ digest, now: NOW }) as Card;

describe("Teams digest card", () => {
  it("has a header, one container per item and an inbox action", () => {
    const card = cardOf(
      digestOf({
        items: [
          item({
            title: "DB down",
            importance: "critical",
            body: "**Primary** is unreachable",
            action: { label: "View", url: "https://x.test/i/1" },
          }),
          item({ title: "Cert expiring" }),
        ],
        importance: "critical",
      }),
    );
    expect(card.version).toBe("1.4");
    expect(card.body).toHaveLength(3);
    const header = card.body[0] as { style: string; items: Array<{ text: string }> };
    expect(header.style).toBe("attention");
    expect(header.items[0]?.text).toContain("Digest: 2 notifications");
    const first = card.body[1] as { items: Array<{ text: string }> };
    expect(first.items[0]?.text).toContain("[DB down](https://x.test/i/1)");
    expect(first.items[1]?.text).toContain("Primary is unreachable");
    expect(card.actions).toEqual([
      {
        type: "Action.OpenUrl",
        title: "Open inbox",
        url: "https://checkstack.example/notifications",
      },
    ]);
  });

  it("escapes markdown in titles and snippets", () => {
    const card = cardOf(
      digestOf({ items: [item({ title: "[x](javascript:evil) *b*", body: "a_b_c" })] }),
    );
    const row = card.body[1] as { items: Array<{ text: string }> };
    expect(row.items[0]?.text).not.toContain("[x](javascript");
    expect(row.items[0]?.text).toContain(String.raw`\[x\]`);
    expect(row.items[1]?.text).toContain(String.raw`a\_b\_c`);
  });

  it("drops non-http links", () => {
    const card = cardOf(
      digestOf({
        items: [item({ title: "T", action: { label: "x", url: "javascript:alert(1)" } })],
      }),
    );
    const row = card.body[1] as { items: Array<{ text: string }> };
    expect(row.items[0]?.text).not.toContain("javascript");
  });

  it("says how many more were held and bounds long text", () => {
    const card = cardOf(
      digestOf({
        items: [item({ title: "t".repeat(1000), body: "b".repeat(1000) })],
        total: 14,
      }),
    );
    const last = card.body.at(-1) as { text: string };
    expect(last.text).toBe("+13 more");
    const row = card.body[1] as { items: Array<{ text: string }> };
    expect(row.items[0]!.text.length).toBeLessThan(TEAMS_DIGEST_LIMITS.itemTitle + 20);
    expect(row.items[1]!.text.length).toBeLessThanOrEqual(TEAMS_DIGEST_LIMITS.itemSnippet);
  });

  it("handles an empty digest and a missing inbox url", () => {
    const digest = { ...digestOf({ items: [] }), inboxUrl: undefined };
    const card = cardOf(digest);
    expect(card.body).toHaveLength(1);
    expect(card.actions).toBeUndefined();
  });

  it("stays under the Teams card size for a full digest", () => {
    const items = Array.from({ length: 25 }, (_, i) =>
      item({ title: `Incident ${i} ${"x".repeat(300)}`, body: "y".repeat(500) }),
    );
    const size = JSON.stringify(cardOf(digestOf({ items, total: 80 }))).length;
    expect(size).toBeLessThan(28_000);
  });
});

describe("Teams follow-up title prefix", () => {
  const titleOf = (event?: "start" | "update" | "resolve") => {
    const card = buildAdaptiveCard({
      notification: {
        title: "Incident",
        importance: "info",
        type: "n",
        ...(event ? { thread: { event } } : {}),
      },
      now: NOW,
    }) as Card;
    return (card.body[0] as { items: Array<{ text: string }> }).items[0]!.text;
  };
  it("prefixes update and resolve only", () => {
    expect(titleOf("update")).toContain("Update: Incident");
    expect(titleOf("resolve")).toContain("Resolved: Incident");
    expect(titleOf("start")).not.toContain(":");
    expect(titleOf()).not.toContain("Update");
  });
});
