import type { NotificationPayload } from "@checkstack/backend-api";
import {
  SUBJECT_STATUS_EMOJI,
  escapeHtml,
  omittedSubjectCount,
  stripUnsafeMarkdownLinks,
  toRichNotification,
  truncateText,
} from "@checkstack/notification-backend";

/** Telegram's cap on the text of one message. */
export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;
/** Cap on the affected-subjects block, so it can never starve the body. */
const SUBJECTS_BUDGET = 1200;
/** Cap on the key/value fields block, for the same reason. */
const FIELDS_BUDGET = 1200;
/** Longest body (in markdown characters) tried before shrinking to fit. */
const INITIAL_BODY_BUDGET = 3200;

// Private-use markers that protect already-converted code from the inline
// markdown passes. They cannot occur in untrusted text we keep (stripped below).
const MARK_OPEN = "";
const MARK_CLOSE = "";

/**
 * Convert the markdown subset notification bodies use into Telegram's HTML
 * subset (`b i s code pre a`). All text is HTML-escaped FIRST, so nothing in a
 * title or body can inject a tag; only the tags this function emits exist in
 * the output. Non-web links are reduced to their label.
 */
export function markdownToTelegramHtml({
  markdown,
}: {
  markdown: string;
}): string {
  const stash: string[] = [];
  const keep = (html: string): string => {
    stash.push(html);
    return `${MARK_OPEN}${stash.length - 1}${MARK_CLOSE}`;
  };

  let text = stripUnsafeMarkdownLinks({ markdown })
    .replaceAll(MARK_OPEN, "")
    .replaceAll(MARK_CLOSE, "");

  // Fenced code blocks, then inline code: verbatim, escaped, never re-parsed.
  text = text.replaceAll(/```[^\n`]*\n?([\s\S]*?)```/g, (_m, code: string) =>
    keep(`<pre>${escapeHtml({ text: code.replace(/\n$/, "") })}</pre>`),
  );
  text = text.replaceAll(/`([^`\n]+)`/g, (_m, code: string) =>
    keep(`<code>${escapeHtml({ text: code })}</code>`),
  );

  // Links: label and URL escaped separately, then stashed so the label's own
  // emphasis markers are still processed below.
  text = text.replaceAll(
    /\[([^\]]+)\]\(\s*([^)\s]+)[^)]*\)/g,
    (_m, label: string, url: string) =>
      `${keep(`<a href="${escapeHtml({ text: url })}">`)}${label}${keep("</a>")}`,
  );

  text = escapeHtml({ text });

  // Block level: headings become bold lines, bullets a dot, quotes a bar.
  text = text
    .replaceAll(/^#{1,6}\s+(.+)$/gm, "<b>$1</b>")
    .replaceAll(/^\s*[-*+]\s+/gm, "• ")
    .replaceAll(/^&gt;\s?/gm, "▎");

  // Inline emphasis.
  text = text
    .replaceAll(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replaceAll(/__(.+?)__/g, "<b>$1</b>")
    .replaceAll(/~~(.+?)~~/g, "<s>$1</s>")
    .replaceAll(/(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])/g, "<i>$1</i>")
    .replaceAll(/(?<![\w_])_(?!\s)(.+?)(?<!\s)_(?![\w_])/g, "<i>$1</i>");

  return text.replaceAll(
    new RegExp(String.raw`${MARK_OPEN}(\d+)${MARK_CLOSE}`, "g"),
    (_m, index: string) => stash[Number(index)] ?? "",
  );
}

/** Telegram refuses buttons whose URL points at a local / private host. */
export function isTelegramReachableUrl({ url }: { url: string }): boolean {
  try {
    const { hostname } = new URL(url);
    const host = hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "[::1]" ||
      host === "0.0.0.0"
    ) {
      return false;
    }
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) {
      return false;
    }
    return !/^172\.(1[6-9]|2\d|3[01])\./.test(host);
  } catch {
    return false;
  }
}

/** One inline keyboard button: a link, or a callback the bot webhook receives. */
export type TelegramInlineButton =
  | { text: string; url: string }
  | { text: string; callback_data: string };

/** Telegram's cap on `callback_data` (bytes). */
export const TELEGRAM_MAX_CALLBACK_DATA_BYTES = 64;
/** Prefix of the Acknowledge button's `callback_data`. */
export const TELEGRAM_ACK_PREFIX = "ack:";

/** Build the Acknowledge button, refusing an id that would not fit Telegram's cap. */
export function buildAcknowledgeButton({
  actionId,
  label,
}: {
  actionId: string;
  label?: string;
}): TelegramInlineButton {
  const data = `${TELEGRAM_ACK_PREFIX}${actionId}`;
  if (new TextEncoder().encode(data).length > TELEGRAM_MAX_CALLBACK_DATA_BYTES) {
    throw new Error(
      `Acknowledge callback_data exceeds ${TELEGRAM_MAX_CALLBACK_DATA_BYTES} bytes`,
    );
  }
  return {
    text: truncateText({ text: label ?? "Acknowledge", max: 64 }),
    callback_data: data,
  };
}

export interface TelegramMessage {
  /** HTML text, always within Telegram's 4096-character limit. */
  text: string;
  /** Inline keyboard with the link and Acknowledge buttons, when present. */
  replyMarkup?: { inline_keyboard: TelegramInlineButton[][] };
  /** Link-preview settings: disabled unless the notification has an image. */
  linkPreviewOptions: {
    is_disabled?: boolean;
    url?: string;
    prefer_large_media?: boolean;
    show_above_text?: boolean;
  };
  /** Info notifications arrive silently; warnings and criticals ping. */
  disableNotification: boolean;
}

function buildKeyboard({
  link,
  acknowledge,
}: {
  link?: { text: string; url: string };
  acknowledge?: { actionId: string; label?: string };
}): TelegramMessage["replyMarkup"] {
  const row: TelegramInlineButton[] = [];
  if (link) row.push(link);
  if (acknowledge) row.push(buildAcknowledgeButton(acknowledge));
  return row.length > 0 ? { inline_keyboard: [row] } : undefined;
}

function subjectsBlock({
  notification,
}: {
  notification: NotificationPayload;
}): string {
  const rich = toRichNotification({ notification });
  if (rich.subjects.length === 0) return "";
  const lines: string[] = [];
  let used = 0;
  let shown = 0;
  for (const subject of rich.subjects) {
    const emoji = subject.status ? SUBJECT_STATUS_EMOJI[subject.status] : "•";
    const name = escapeHtml({ text: subject.name });
    const line = subject.url
      ? `${emoji} <a href="${escapeHtml({ text: subject.url })}">${name}</a>`
      : `${emoji} ${name}`;
    if (used + line.length + 1 > SUBJECTS_BUDGET) break;
    lines.push(line);
    used += line.length + 1;
    shown += 1;
  }
  const hidden = rich.subjects.length - shown + omittedSubjectCount({ notification });
  if (hidden > 0) lines.push(`<i>+${hidden} more</i>`);
  return `<b>Affected</b>\n${lines.join("\n")}`;
}

function formatTimestamp({ date }: { date: Date }): string {
  // "2026-05-01 10:00 UTC": unambiguous for a reader in any timezone.
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/**
 * Build the Telegram message for a notification: severity emoji + bold title,
 * the formatted body, key/value fields, the affected list, a footer with
 * severity, source and time, a link button (inline keyboard) and link previews
 * disabled. The result is always within the 4096-character limit: the body is
 * shrunk (never the structure) until the whole message fits.
 */
export function buildTelegramMessage({
  notification,
  now,
}: {
  notification: NotificationPayload;
  now?: Date;
}): TelegramMessage {
  const rich = toRichNotification({ notification, now });

  const reachable = rich.link
    ? isTelegramReachableUrl({ url: rich.link.url })
    : false;

  const header = `${rich.emoji} <b>${escapeHtml({
    text: truncateText({ text: rich.title, max: 300 }),
  })}</b>`;

  const fieldLines: string[] = [];
  let fieldChars = 0;
  for (const f of rich.fields) {
    const line = `<b>${escapeHtml({ text: truncateText({ text: f.name, max: 100 }) })}:</b> ${escapeHtml({
      text: truncateText({ text: f.value, max: 300 }),
    })}`;
    if (fieldChars + line.length + 1 > FIELDS_BUDGET) {
      fieldLines.push(`<i>+${rich.fields.length - fieldLines.length} more fields</i>`);
      break;
    }
    fieldLines.push(line);
    fieldChars += line.length + 1;
  }

  // A link Telegram cannot turn into a button is kept as visible text so the
  // recipient can still copy it (never a clickable local link).
  const unreachableLink =
    rich.link && !reachable
      ? `📎 ${escapeHtml({ text: rich.link.label })}: ${escapeHtml({ text: rich.link.url })}`
      : "";

  const footerParts = [
    rich.severityLabel,
    ...(rich.source ? [escapeHtml({ text: rich.source })] : []),
    formatTimestamp({ date: rich.timestamp }),
  ];
  const footer = `<i>${footerParts.join(" · ")}</i>`;

  const assemble = ({ body }: { body: string }): string =>
    [
      header,
      body,
      fieldLines.join("\n"),
      subjectsBlock({ notification }),
      unreachableLink,
      footer,
    ]
      .filter((part) => part !== "")
      .join("\n\n");

  let budget = INITIAL_BODY_BUDGET;
  let text = assemble({
    body: rich.body
      ? markdownToTelegramHtml({
          markdown: truncateText({ text: rich.body, max: budget }),
        })
      : "",
  });
  // Truncating the markdown (not the HTML) keeps every tag balanced; shrink
  // until the rendered message fits.
  while (text.length > TELEGRAM_MAX_MESSAGE_LENGTH && budget > 0) {
    budget = Math.floor(budget * 0.75);
    text = assemble({
      body:
        rich.body && budget > 0
          ? markdownToTelegramHtml({
              markdown: truncateText({ text: rich.body, max: budget }),
            })
          : "",
    });
  }

  if (text.length > TELEGRAM_MAX_MESSAGE_LENGTH) {
    // Adversarial case: the structure alone (entity-heavy title, huge link)
    // overflows. Deliver the essentials rather than lose the notification.
    text = [
      `${rich.emoji} <b>${escapeHtml({ text: truncateText({ text: rich.title, max: 200 }) })}</b>`,
      footer,
    ].join("\n\n");
  }

  return {
    text,
    replyMarkup: buildKeyboard({
      link:
        rich.link && reachable
          ? {
              text: truncateText({ text: rich.link.label, max: 64 }),
              url: rich.link.url,
            }
          : undefined,
      acknowledge: notification.interactive?.acknowledge,
    }),
    linkPreviewOptions: rich.imageUrl
      ? { url: rich.imageUrl, prefer_large_media: true, show_above_text: false }
      : { is_disabled: true },
    disableNotification: rich.severity === "info",
  };
}
