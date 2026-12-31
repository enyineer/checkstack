import { replaceMarkdownLinks } from "@checkstack/common";
import type { NotificationMessageFormat } from "@checkstack/notification-backend-api";

/**
 * Convert markdown to Slack mrkdwn format.
 *
 * Slack uses a different markdown flavor with ~strikethrough~ syntax
 * and different link formatting.
 *
 * @example
 * ```typescript
 * const mrkdwn = markdownToSlackMrkdwn({ markdown: "**Bold** and [link](https://example.com)" });
 * // Returns: "*Bold* and <https://example.com|link>"
 * ```
 */
export function markdownToSlackMrkdwn({
  markdown,
}: {
  markdown: string;
}): string {
  let result = markdown;

  // Convert strikethrough first: ~~text~~ -> ~text~
  result = result.replaceAll(/~~(.+?)~~/g, "~$1~");

  // Convert links: [text](url) -> <url|text>
  result = replaceMarkdownLinks({
    text: result,
    replace: ({ label, target }) => `<${target}|${label}>`,
  });

  // Italic stays as is: Slack uses * for bold and a single *italic* would
  // conflict with the **bold** -> *bold* conversion below.

  // Convert bold: **text** or __text__ -> *text*
  result = result.replaceAll(/\*\*(.+?)\*\*/g, "*$1*");
  result = result.replaceAll(/__(.+?)__/g, "*$1*");

  // Inline code and code blocks are the same in Slack.
  return result;
}

/**
 * Escape text for Slack mrkdwn. Slack treats `&`, `<` and `>` as control
 * characters (`<!channel>`, `<@U123>`, `<url|text>`), so escaping them as
 * entities turns every would-be mention or link in untrusted text into
 * literal text.
 */
export function escapeSlackText({ text }: { text: string }): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Slack's own text format (`mrkdwn`): `<url|name>` links, `*bold*`. The
 * platform names no Slack syntax; this channel declares it as its
 * `messageFormat`.
 */
export const slackMessageFormat: NotificationMessageFormat = {
  id: "slack-mrkdwn",
  syntax: {
    link: ({ name, url }) => `<${url}|${escapeSlackText({ text: name })}>`,
    strong: ({ text }) => `*${text}*`,
  },
  fromMarkdown: markdownToSlackMrkdwn,
};
