import type { NotificationDigest } from "@checkstack/backend-api";
import {
  DISCORD_NO_MENTIONS,
  escapeDiscordText,
  toRichDigest,
  truncateText,
  type RichDigestItem,
} from "@checkstack/notification-backend";

export interface DiscordDigestField {
  name: string;
  value: string;
  inline: boolean;
}

export interface DiscordDigestEmbed {
  title?: string;
  url?: string;
  description?: string;
  color: number;
  fields?: DiscordDigestField[];
  footer?: { text: string };
  timestamp?: string;
}

export interface DiscordDigestMessage {
  embeds: DiscordDigestEmbed[];
  allowed_mentions: { parse: string[] };
}

export const DISCORD_DIGEST_LIMITS = {
  title: 256,
  description: 4096,
  fieldName: 256,
  fieldValue: 1024,
  /** Items per embed. */
  fieldsPerEmbed: 10,
  /** Embeds per digest message. */
  embeds: 3,
  /** Discord rejects a message whose embeds together exceed this. */
  total: 6000,
  footer: 2048,
} as const;

/** Total budget kept below the hard 6000 so the footer always fits. */
const TOTAL_BUDGET = 5800;

const SEVERITY_COLORS = {
  info: 0x3B_82_F6,
  warning: 0xF5_9E_0B,
  critical: 0xEF_44_44,
} as const;

function itemField({ item }: { item: RichDigestItem }): DiscordDigestField {
  const name = truncateText({
    text: `${item.emoji} ${escapeDiscordText({ text: item.title })}`,
    max: DISCORD_DIGEST_LIMITS.fieldName,
  });
  const parts: string[] = [];
  if (item.link) {
    parts.push(
      `[${escapeDiscordText({ text: item.link.label })}](${item.link.url})`,
    );
  }
  if (item.snippet) parts.push(escapeDiscordText({ text: item.snippet }));
  const value = truncateText({
    text: parts.join(" · ") || "​",
    max: DISCORD_DIGEST_LIMITS.fieldValue,
  });
  return { name, value, inline: false };
}

/**
 * Build the Discord digest: up to 3 embeds of up to 10 item fields each (the
 * first carries the title, reason and inbox link), a "+N more" footer, all
 * under Discord's 6000 character total and with every mention neutralised.
 */
export function buildDiscordDigestMessage({
  digest,
  now,
}: {
  digest: NotificationDigest;
  now?: Date;
}): DiscordDigestMessage {
  const rich = toRichDigest({ digest, now });
  const color = SEVERITY_COLORS[rich.severity];

  const title = truncateText({
    text: `${rich.emoji} ${rich.title}`,
    max: DISCORD_DIGEST_LIMITS.title,
  });
  const description = truncateText({
    text: `${escapeDiscordText({ text: rich.reasonLabel })}`,
    max: DISCORD_DIGEST_LIMITS.description,
  });
  const first: DiscordDigestEmbed = {
    title,
    description,
    color,
    timestamp: rich.windowEnd.toISOString(),
    ...(rich.inboxUrl ? { url: rich.inboxUrl } : {}),
  };

  let budget = TOTAL_BUDGET - title.length - description.length;
  const embeds: DiscordDigestEmbed[] = [first];
  let current = first;
  let shown = 0;
  const maxItems =
    DISCORD_DIGEST_LIMITS.fieldsPerEmbed * DISCORD_DIGEST_LIMITS.embeds;
  for (const item of rich.items.slice(0, maxItems)) {
    const field = itemField({ item });
    const cost = field.name.length + field.value.length;
    if (cost > budget) break;
    if ((current.fields?.length ?? 0) >= DISCORD_DIGEST_LIMITS.fieldsPerEmbed) {
      current = { color, fields: [] };
      embeds.push(current);
    }
    current.fields = [...(current.fields ?? []), field];
    budget -= cost;
    shown += 1;
  }

  const hidden = rich.moreCount + (rich.items.length - shown);
  const footerText = truncateText({
    text:
      hidden > 0
        ? `+${hidden} more in your inbox · Checkstack`
        : "Checkstack",
    max: DISCORD_DIGEST_LIMITS.footer,
  });
  embeds.at(-1)!.footer = { text: footerText };

  return { embeds, allowed_mentions: DISCORD_NO_MENTIONS };
}
