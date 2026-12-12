import type { NotificationDigest } from "@checkstack/backend-api";
import {
  toRichDigest,
  truncateText,
} from "@checkstack/notification-backend";
import { escapeTeamsMarkdown } from "./markdown";

/** Text bounds that keep a digest card well under Teams' ~28 KB card limit. */
export const TEAMS_DIGEST_LIMITS = {
  title: 300,
  itemTitle: 200,
  itemSnippet: 200,
  actionTitle: 100,
} as const;

const CONTAINER_STYLE = {
  info: "accent",
  warning: "warning",
  critical: "attention",
} as const;

/**
 * Build ONE Adaptive Card (schema 1.4) for a digest: a severity-coloured header
 * (count, reason, window), one row per held notification (emoji, linked title,
 * one-line snippet), a "+N more" line and an `Action.OpenUrl` to the inbox.
 * Every text is markdown-escaped and only http(s) links survive (the rich
 * digest model already drops the rest).
 */
export function buildDigestCard({
  digest,
  now,
}: {
  digest: NotificationDigest;
  now?: Date;
}): object {
  const rich = toRichDigest({ digest, now });
  const startIso = rich.windowStart.toISOString();
  const endIso = rich.windowEnd.toISOString();

  const body: object[] = [
    {
      type: "Container",
      style: CONTAINER_STYLE[rich.severity],
      bleed: true,
      items: [
        {
          type: "TextBlock",
          text: truncateText({
            text: `${rich.emoji} ${escapeTeamsMarkdown({ text: rich.title })}`,
            max: TEAMS_DIGEST_LIMITS.title,
          }),
          weight: "bolder",
          size: "large",
          wrap: true,
        },
        {
          type: "TextBlock",
          text: `${escapeTeamsMarkdown({ text: rich.reasonLabel })} · {{DATE(${startIso},SHORT)}} {{TIME(${startIso})}} to {{DATE(${endIso},SHORT)}} {{TIME(${endIso})}}`,
          isSubtle: true,
          spacing: "none",
          size: "small",
          wrap: true,
        },
      ],
    },
  ];

  for (const item of rich.items) {
    const title = escapeTeamsMarkdown({
      text: truncateText({ text: item.title, max: TEAMS_DIGEST_LIMITS.itemTitle }),
    });
    const titleText = item.link ? `[${title}](${item.link.url})` : title;
    const rows: object[] = [
      {
        type: "TextBlock",
        text: `${item.emoji} **${titleText}**`,
        wrap: true,
      },
    ];
    if (item.snippet) {
      rows.push({
        type: "TextBlock",
        text: escapeTeamsMarkdown({
          text: truncateText({
            text: item.snippet,
            max: TEAMS_DIGEST_LIMITS.itemSnippet,
          }),
        }),
        isSubtle: true,
        spacing: "none",
        wrap: true,
      });
    }
    body.push({
      type: "Container",
      separator: true,
      spacing: "small",
      items: rows,
    });
  }

  if (rich.moreCount > 0) {
    body.push({
      type: "TextBlock",
      text: `+${rich.moreCount} more`,
      isSubtle: true,
      wrap: true,
    });
  }

  const card: Record<string, unknown> = {
    type: "AdaptiveCard",
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    version: "1.4",
    fallbackText: truncateText({
      text: `${rich.emoji} ${rich.title}`,
      max: TEAMS_DIGEST_LIMITS.title,
    }),
    msteams: { width: "Full" },
    body,
  };
  if (rich.inboxUrl) {
    card.actions = [
      {
        type: "Action.OpenUrl",
        title: "Open inbox",
        url: rich.inboxUrl,
      },
    ];
  }
  return card;
}
