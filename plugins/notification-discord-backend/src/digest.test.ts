import { type NotificationDigest, type NotificationPayload } from "@checkstack/notification-backend-api";
import { describe, it, expect } from "bun:test";
import { buildDiscordDigestMessage, DISCORD_DIGEST_LIMITS } from "./digest";

function item(n: number, overrides: Partial<NotificationPayload> = {}): NotificationPayload {
  return {
    title: `Incident ${n}`,
    body: `Something **${n}** happened`,
    importance: "info",
    type: "notification",
    action: { label: "View", url: `https://checkstack.example/i/${n}` },
    ...overrides,
  };
}

function digest(items: NotificationPayload[], overrides: Partial<NotificationDigest> = {}): NotificationDigest {
  return {
    reason: "daily",
    items,
    totalCount: items.length,
    importance: "critical",
    windowStart: "2026-01-01T00:00:00Z",
    windowEnd: "2026-01-02T00:00:00Z",
    inboxUrl: "https://checkstack.example/notifications",
    ...overrides,
  };
}

function totalChars(message: ReturnType<typeof buildDiscordDigestMessage>): number {
  return message.embeds.reduce(
    (n, e) =>
      n +
      (e.title?.length ?? 0) +
      (e.description?.length ?? 0) +
      (e.footer?.text.length ?? 0) +
      (e.fields ?? []).reduce((m, f) => m + f.name.length + f.value.length, 0),
    0,
  );
}

describe("buildDiscordDigestMessage", () => {
  it("builds one embed with title, inbox url, colour and an item field per notification", () => {
    const message = buildDiscordDigestMessage({ digest: digest([item(1), item(2)]) });
    expect(message.embeds).toHaveLength(1);
    const [embed] = message.embeds;
    expect(embed!.title).toContain("Digest: 2 notifications");
    expect(embed!.url).toBe("https://checkstack.example/notifications");
    expect(embed!.color).toBe(0xef_44_44);
    expect(embed!.fields).toHaveLength(2);
    expect(embed!.fields![0]!.value).toContain("(https://checkstack.example/i/1)");
    expect(embed!.footer?.text).toBe("Checkstack");
    expect(message.allowed_mentions).toEqual({ parse: [] });
  });

  it("escapes markdown and mentions in titles and snippets", () => {
    const message = buildDiscordDigestMessage({
      digest: digest([item(1, { title: "@everyone *x*", body: "<@123> hi" })]),
    });
    const field = message.embeds[0]!.fields![0]!;
    expect(field.name).not.toContain("@everyone");
    expect(field.name).toContain("\\*x\\*");
    expect(field.value).not.toContain("<@123>");
  });

  it("splits into at most 3 embeds of 10 fields and reports the rest", () => {
    const items = Array.from({ length: 40 }, (_, n) => item(n));
    const message = buildDiscordDigestMessage({ digest: digest(items, { totalCount: 60 }) });
    expect(message.embeds.length).toBeLessThanOrEqual(DISCORD_DIGEST_LIMITS.embeds);
    for (const embed of message.embeds) {
      expect(embed.fields!.length).toBeLessThanOrEqual(DISCORD_DIGEST_LIMITS.fieldsPerEmbed);
    }
    const shown = message.embeds.reduce((n, e) => n + (e.fields?.length ?? 0), 0);
    // The shared digest model caps items at 25.
    expect(shown).toBe(25);
    expect(message.embeds.at(-1)!.footer?.text).toContain("+35 more");
  });

  it("respects the 6000 character total and field value limit for huge items", () => {
    const items = Array.from({ length: 30 }, (_, n) =>
      item(n, { title: "t".repeat(400), body: "b".repeat(5000) }),
    );
    const message = buildDiscordDigestMessage({ digest: digest(items) });
    expect(totalChars(message)).toBeLessThanOrEqual(DISCORD_DIGEST_LIMITS.total);
    for (const embed of message.embeds) {
      for (const field of embed.fields ?? []) {
        expect(field.name.length).toBeLessThanOrEqual(DISCORD_DIGEST_LIMITS.fieldName);
        expect(field.value.length).toBeLessThanOrEqual(DISCORD_DIGEST_LIMITS.fieldValue);
      }
    }
    const shown = message.embeds.reduce((n, e) => n + (e.fields?.length ?? 0), 0);
    expect(message.embeds.at(-1)!.footer?.text).toContain(`+${30 - shown} more`);
  });

  it("renders an empty digest as a single embed without fields", () => {
    const message = buildDiscordDigestMessage({
      digest: digest([], { inboxUrl: undefined, importance: "info" }),
    });
    expect(message.embeds).toHaveLength(1);
    expect(message.embeds[0]!.fields).toBeUndefined();
    expect(message.embeds[0]!.url).toBeUndefined();
  });
});
