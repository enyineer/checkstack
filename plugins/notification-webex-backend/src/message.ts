import {
  omittedSubjectCount,
  stripUnsafeMarkdownLinks,
  toRichNotification,
  truncateText,
  type NotificationPayload,
} from "@checkstack/notification-backend-api";
import { SUBJECT_STATUS_EMOJI } from "@checkstack/notification-common";

/** Webex rejects a markdown message above 7439 bytes. */
export const WEBEX_MAX_MARKDOWN_BYTES = 7439;
/** Characters of key/value fields kept (the rest is summarised). */
const FIELDS_BUDGET = 1500;
/** Headroom for multi-byte characters when truncating by characters. */
const BODY_START_BUDGET = 3500;

const encoder = new TextEncoder();
const byteLength = (text: string): number => encoder.encode(text).length;

/**
 * Neutralize Webex markup in untrusted text: `<` / `>` become entities (so
 * `<@all>` and `<@personEmail:...>` can never raise a mention) and markdown
 * control characters are backslash-escaped.
 */
export function escapeWebexMarkdown({ text }: { text: string }): string {
  return text
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll(/([\\`*_~[\]()#])/g, String.raw`\$1`);
}

/** Body markdown with mentions and non-web links removed (formatting kept). */
function safeBodyMarkdown({ markdown }: { markdown: string }): string {
  return stripUnsafeMarkdownLinks({ markdown })
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Build the Webex markdown message: emoji + bold title, the body, bold-label
 * fields, the affected list, a link, and an italic severity / source / time
 * line. Untrusted text is escaped (no `@all` mentions, no forged links) and the
 * whole message stays under Webex's byte limit by shrinking only the body.
 */
export function buildWebexMarkdown({
  notification,
  now,
}: {
  notification: NotificationPayload;
  now?: Date;
}): string {
  const rich = toRichNotification({ notification, now });

  const header = `${rich.emoji} **${escapeWebexMarkdown({
    text: truncateText({ text: rich.title, max: 300 }),
  })}**`;
  const fieldLines: string[] = [];
  let fieldChars = 0;
  for (const f of rich.fields) {
    const line = `**${escapeWebexMarkdown({ text: truncateText({ text: f.name, max: 100 }) })}:** ${escapeWebexMarkdown({
      text: truncateText({ text: f.value, max: 300 }),
    })}`;
    if (fieldChars + line.length + 1 > FIELDS_BUDGET) {
      fieldLines.push(`_+${rich.fields.length - fieldLines.length} more fields_`);
      break;
    }
    fieldLines.push(line);
    fieldChars += line.length + 1;
  }
  const fields = fieldLines.join("\n");
  const omitted = omittedSubjectCount({ notification });
  const subjects =
    rich.subjects.length > 0
      ? [
          "**Affected**",
          ...rich.subjects.map((s) => {
            const emoji = s.status ? SUBJECT_STATUS_EMOJI[s.status] : "•";
            const name = escapeWebexMarkdown({ text: s.name });
            return s.url ? `- ${emoji} [${name}](${s.url})` : `- ${emoji} ${name}`;
          }),
          ...(omitted > 0 ? [`- _+${omitted} more_`] : []),
        ].join("\n")
      : "";
  const link = rich.link
    ? `[${escapeWebexMarkdown({ text: rich.link.label })}](${rich.link.url})`
    : "";
  const footer = `_${[
    rich.severityLabel,
    ...(rich.source ? [escapeWebexMarkdown({ text: rich.source })] : []),
    `${rich.timestamp.toISOString().slice(0, 16).replace("T", " ")} UTC`,
  ].join(" · ")}_`;

  const assemble = (body: string): string =>
    [header, body, fields, subjects, link, footer]
      .filter((part) => part !== "")
      .join("\n\n");

  let budget = BODY_START_BUDGET;
  let message = assemble(
    rich.body
      ? truncateText({ text: safeBodyMarkdown({ markdown: rich.body }), max: budget })
      : "",
  );
  while (byteLength(message) > WEBEX_MAX_MARKDOWN_BYTES && budget > 0) {
    budget = Math.floor(budget * 0.7);
    message = assemble(
      budget > 0
        ? truncateText({ text: safeBodyMarkdown({ markdown: rich.body }), max: budget })
        : "",
    );
  }
  return message;
}
