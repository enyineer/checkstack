import type { NotificationDigest } from "@checkstack/backend-api";
import {
  escapeSlackText,
  toRichDigest,
  truncateText,
  type RichDigestItem,
} from "@checkstack/notification-backend";

type SlackBlock = Record<string, unknown>;

export interface SlackDigestPayload {
  text: string;
  attachments: Array<{ color: string; blocks: SlackBlock[] }>;
}

const DIGEST_LIMITS = {
  header: 150,
  sectionText: 3000,
  /** Leave headroom below Slack's 3000 characters per section. */
  sectionBudget: 2800,
  line: 480,
  blocks: 50,
  buttonText: 75,
  fallbackText: 3000,
} as const;

const SEVERITY_COLORS = {
  info: "#575C64",
  warning: "#B56A00",
  critical: "#C42A1C",
} as const;

/** Make a URL safe inside Slack's `<url|label>` syntax. */
function slackUrl({ url }: { url: string }): string {
  return url
    .replaceAll("<", "%3C")
    .replaceAll(">", "%3E")
    .replaceAll("|", "%7C");
}

function itemLine({ item }: { item: RichDigestItem }): string {
  const title = escapeSlackText({ text: item.title });
  const head = item.link
    ? `${item.emoji} <${slackUrl({ url: item.link.url })}|${title}>`
    : `${item.emoji} *${title}*`;
  const snippet = item.snippet
    ? `\n${escapeSlackText({ text: item.snippet })}`
    : "";
  return truncateText({ text: `${head}${snippet}`, max: DIGEST_LIMITS.line });
}

/**
 * Build the Slack Block Kit digest: a header, a context line (why it was held
 * and the window), the items packed into sections under Slack's 3000 character
 * limit, a "+N more" context line and an inbox button, in a severity-coloured
 * attachment. Untrusted text is entity-escaped.
 */
export function buildSlackDigestPayload({
  digest,
  now,
}: {
  digest: NotificationDigest;
  now?: Date;
}): SlackDigestPayload {
  const rich = toRichDigest({ digest, now });
  const blocks: SlackBlock[] = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: truncateText({
          text: `${rich.emoji} ${rich.title}`,
          max: DIGEST_LIMITS.header,
        }),
        emoji: true,
      },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `${escapeSlackText({ text: rich.reasonLabel })} · <!date^${Math.floor(rich.windowStart.getTime() / 1000)}^{date_short_pretty} {time}|${rich.windowStart.toISOString()}> to <!date^${Math.floor(rich.windowEnd.getTime() / 1000)}^{date_short_pretty} {time}|${rich.windowEnd.toISOString()}>`,
        },
      ],
    },
  ];

  // Reserve: header + context + (more) + actions.
  const maxSections = DIGEST_LIMITS.blocks - 4;
  const sections: string[] = [];
  let current: string[] = [];
  let used = 0;
  let shownItems = 0;
  for (const item of rich.items) {
    const line = itemLine({ item });
    if (used + line.length + 1 > DIGEST_LIMITS.sectionBudget) {
      sections.push(current.join("\n"));
      current = [];
      used = 0;
      if (sections.length >= maxSections) break;
    }
    current.push(line);
    used += line.length + 1;
    shownItems += 1;
  }
  if (current.length > 0 && sections.length < maxSections) {
    sections.push(current.join("\n"));
  }
  for (const text of sections) {
    blocks.push({ type: "section", text: { type: "mrkdwn", text } });
  }

  const hidden = rich.moreCount + (rich.items.length - shownItems);
  if (hidden > 0) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `_+${hidden} more_` }],
    });
  }
  if (rich.inboxUrl) {
    blocks.push({
      type: "actions",
      elements: [
        {
          type: "button",
          text: {
            type: "plain_text",
            text: truncateText({
              text: "Open inbox",
              max: DIGEST_LIMITS.buttonText,
            }),
          },
          url: rich.inboxUrl,
          action_id: "notification_action",
        },
      ],
    });
  }

  return {
    text: truncateText({
      text: escapeSlackText({ text: `${rich.emoji} ${rich.title}` }),
      max: DIGEST_LIMITS.fallbackText,
    }),
    attachments: [
      {
        color: SEVERITY_COLORS[rich.severity],
        blocks: blocks.slice(0, DIGEST_LIMITS.blocks),
      },
    ],
  };
}

export { DIGEST_LIMITS as SLACK_DIGEST_LIMITS };
