import {
  escapeHtml,
  type NotificationMessageFormat,
  omittedSubjectCount,
  stripUnsafeMarkdownLinks,
  toRichNotification,
  truncateText,
  type NotificationPayload,
} from "@checkstack/notification-backend-api";
import { SUBJECT_STATUS_EMOJI } from "@checkstack/notification-common";
import { replaceMarkdownLinks } from "@checkstack/common";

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
  text = replaceFencedCode({
    text,
    replace: (code) => keep(`<pre>${escapeHtml({ text: code.replace(/\n$/, "") })}</pre>`),
  });
  text = text.replaceAll(/`([^`\n]+)`/g, (_m, code: string) =>
    keep(`<code>${escapeHtml({ text: code })}</code>`),
  );

  // Links: label and URL escaped separately, then stashed so the label's own
  // emphasis markers are still processed below.
  // The URL is the first word of the target; a blank target is no link.
  text = replaceMarkdownLinks({
    text,
    replace: ({ label, target }) => {
      const url = /\S+/.exec(target)?.[0];
      return url === undefined
        ? undefined
        : `${keep(`<a href="${escapeHtml({ text: url })}">`)}${label}${keep("</a>")}`;
    },
  });

  text = escapeHtml({ text });

  // Block level: headings become bold lines, bullets a dot, quotes a bar.
  // The heading regex is `/^#{1,6}\s+(.+)$/gm` split into its two outcomes so
  // the quantifiers never overlap (no polynomial backtracking): the text from
  // the first non-space character to the end of its line, or, when only
  // whitespace is left in the message, its last non-newline whitespace char.
  text = replaceBulletMarkers({
    text: text.replaceAll(
      /^#{1,6}\s+(?:(\S.*)|([^\S\n\r\u2028\u2029])(?=[\n\r\u2028\u2029]*(?![\s\S])))$/gm,
      (_m, heading: string | undefined, blank: string | undefined) =>
        `<b>${heading ?? blank ?? ""}</b>`,
    ),
  }).replaceAll(/^&gt;\s?/gm, "▎");

  // Inline emphasis.
  text = text
    .replaceAll(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replaceAll(/__(.+?)__/g, "<b>$1</b>")
    .replaceAll(/~~(.+?)~~/g, "<s>$1</s>")
    .replaceAll(/(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])/g, "<i>$1</i>")
    .replaceAll(/(?<![\w_])_(?!\s)(.+?)(?<!\s)_(?![\w_])/g, "<i>$1</i>");

  return nestTags({
    html: text.replaceAll(
      new RegExp(String.raw`${MARK_OPEN}(\d+)${MARK_CLOSE}`, "g"),
      (_m, index: string) => stash[Number(index)] ?? "",
    ),
  });
}

/**
 * Put the tags of already converted text into a proper tree. Emphasis markers
 * may overlap in markdown (`**a *b** c*`), but Telegram refuses a whole message
 * whose tags do. A tag that closes too early closes the ones inside it and
 * reopens them after it; a closing tag without an opening one is dropped, and
 * what is still open at the end is closed.
 */
export function nestTags({ html }: { html: string }): string {
  const open: Array<{ name: string; tag: string }> = [];
  const nested = html.replaceAll(/<(\/?)([a-z]+)(?:\s[^<>]*)?>/g, (tag, slash: string, name: string) => {
    if (slash === "") {
      open.push({ name, tag });
      return tag;
    }
    const index = open.findLastIndex((entry) => entry.name === name);
    if (index === -1) return "";
    const inner = open.slice(index + 1);
    open.splice(index, 1);
    return [
      ...inner.toReversed().map((entry) => `</${entry.name}>`),
      tag,
      ...inner.map((entry) => entry.tag),
    ].join("");
  });
  return nested + open.toReversed().map((entry) => `</${entry.name}>`).join("");
}

/** The words of an HTML message this module built, without its formatting. */
export function telegramPlainText({ html }: { html: string }): string {
  return html
    .replaceAll(/<\/?[a-z]+(?:\s[^<>]*)?>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

/**
 * Telegram's HTML parse mode (`b i s code pre a`), declared as this channel's
 * `messageFormat`: the body is converted by {@link markdownToTelegramHtml} and
 * lists of subjects are written with its own tags.
 */
export const telegramMessageFormat: NotificationMessageFormat = {
  id: "telegram-html",
  syntax: {
    link: ({ name, url }) =>
      `<a href="${escapeHtml({ text: url })}">${escapeHtml({ text: name })}</a>`,
    strong: ({ text }) => `<b>${escapeHtml({ text })}</b>`,
  },
  fromMarkdown: markdownToTelegramHtml,
};

const LINE_TERMINATOR = /[\n\r\u2028\u2029]/;

function isWhitespace(char: string): boolean {
  return char !== "" && /\s/.test(char);
}

/** The first line start (index 0 or just after a line terminator) at or after `from`. */
function nextLineStart({ text, from }: { text: string; from: number }): number {
  if (from === 0) return 0;
  for (let index = from - 1; index < text.length; index++) {
    if (LINE_TERMINATOR.test(text.charAt(index))) return index + 1;
  }
  return text.length + 1;
}

/**
 * Fenced code blocks: the matches of ``/```[^\n`]*\n?([\s\S]*?)```/g``
 * (an info string, an optional newline, the code up to the next fence), found
 * with `indexOf` in linear time. The regex rescans to the end from every
 * unclosed fence (quadratic).
 */
export function replaceFencedCode({
  text,
  replace,
}: {
  text: string;
  replace: (code: string) => string;
}): string {
  let out = "";
  let emitted = 0;
  for (;;) {
    const open = text.indexOf("```", emitted);
    if (open === -1) break;
    let codeStart = open + 3;
    while (codeStart < text.length && text.charAt(codeStart) !== "\n" && text.charAt(codeStart) !== "`") {
      codeStart++;
    }
    if (text.charAt(codeStart) === "\n") codeStart++;
    // No closing fence here means no later fence can close either.
    const close = text.indexOf("```", codeStart);
    if (close === -1) break;
    out += text.slice(emitted, open) + replace(text.slice(codeStart, close));
    emitted = close + 3;
  }
  return emitted === 0 ? text : out + text.slice(emitted);
}

/**
 * Bullet markers to `• `: the matches of `/^\s*[-*+]\s+/gm` in linear time.
 * Like the regex, a match starts at the first line start of the whitespace
 * before the marker (so blank lines right above a bullet are folded into it).
 * The regex's `^\s*` rescans every run of blank lines from each line start
 * (quadratic).
 */
export function replaceBulletMarkers({ text }: { text: string }): string {
  let out = "";
  let emitted = 0;
  let lineStart = 0;
  while (lineStart <= text.length) {
    let marker = lineStart;
    while (marker < text.length && isWhitespace(text.charAt(marker))) marker++;
    const char = text.charAt(marker);
    if (char !== "" && "-*+".includes(char) && isWhitespace(text.charAt(marker + 1))) {
      let after = marker + 1;
      while (after < text.length && isWhitespace(text.charAt(after))) after++;
      out += `${text.slice(emitted, lineStart)}• `;
      emitted = after;
      lineStart = nextLineStart({ text, from: after });
    } else {
      // Every line start up to `marker` sees the same character, so it fails too.
      lineStart = nextLineStart({ text, from: marker + 1 });
    }
  }
  return emitted === 0 ? text : out + text.slice(emitted);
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
