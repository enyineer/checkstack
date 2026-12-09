import {
  markdownToPlainText,
  type NotificationField,
  NotificationPayload,
  NotificationSubject,
} from "@checkstack/backend-api";
import { IMPORTANCE_EMOJI, SUBJECT_STATUS_EMOJI } from "./render";

/**
 * Channel-neutral view of a notification, derived ONCE from the delivery
 * payload so every channel renderer (Discord embed, Slack blocks, Teams
 * Adaptive Card, Telegram HTML, webhook JSON, ...) starts from the same
 * validated, bounded input instead of re-deriving severity, links and
 * timestamps itself.
 *
 * Guarantees:
 * - every URL (action, subjects, image) is a plain `http(s)` URL or dropped, so
 *   a `javascript:` / `data:` link can never reach a button or a card;
 * - `fields` and `subjects` are bounded;
 * - text is NOT escaped here: escaping depends on the target format, so each
 *   renderer applies its own (see the `escape*` helpers).
 */
export interface RichNotification {
  title: string;
  /** Markdown body, "" when absent. */
  body: string;
  severity: NotificationPayload["importance"];
  severityLabel: string;
  emoji: string;
  /** Origin of the notification, e.g. "Incidents". */
  source?: string;
  /** Primary call to action. */
  link?: { label: string; url: string };
  subjects: NotificationSubject[];
  fields: Array<Pick<NotificationField, "name" | "value"> & { inline: boolean }>;
  /** Event time (the payload's, else dispatch time). */
  timestamp: Date;
  imageUrl?: string;
}

/** Hard bounds shared by every renderer before channel-specific limits apply. */
export const RICH_MAX_FIELDS = 10;
export const RICH_MAX_SUBJECTS = 25;

const SEVERITY_LABEL: Record<NotificationPayload["importance"], string> = {
  info: "Info",
  warning: "Warning",
  critical: "Critical",
};

/** Return `url` only when it is a parseable `http(s)` URL. */
export function safeHttpUrl({
  url,
}: {
  url: string | undefined;
}): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Truncate `text` to at most `max` UTF-16 code units, ending with an ellipsis
 * when something was cut. Never splits a surrogate pair.
 */
export function truncateText({
  text,
  max,
}: {
  text: string;
  max: number;
}): string {
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, max);
  let end = max - 1;
  const code = text.codePointAt(end - 1);
  // `end - 1` landed on the first half of a pair that would be cut: step back.
  if (code !== undefined && code > 0xFF_FF) end -= 1;
  return `${text.slice(0, end).trimEnd()}…`;
}

/** Derive the shared rich model from a delivery payload. */
export function toRichNotification({
  notification,
  now = new Date(),
}: {
  notification: NotificationPayload;
  now?: Date;
}): RichNotification {
  const severity = notification.importance;
  const actionUrl = safeHttpUrl({ url: notification.action?.url });
  const parsedTimestamp = notification.timestamp
    ? new Date(notification.timestamp)
    : undefined;
  return {
    title: notification.title,
    body: notification.body ?? "",
    severity,
    severityLabel: SEVERITY_LABEL[severity],
    emoji: IMPORTANCE_EMOJI[severity],
    source: notification.source?.trim() || undefined,
    link:
      notification.action && actionUrl
        ? { label: notification.action.label, url: actionUrl }
        : undefined,
    subjects: (notification.subjects ?? [])
      .slice(0, RICH_MAX_SUBJECTS)
      .map((s) => ({ ...s, url: safeHttpUrl({ url: s.url }) })),
    fields: (notification.fields ?? [])
      .slice(0, RICH_MAX_FIELDS)
      .filter((f) => f.name.trim() !== "" && f.value.trim() !== "")
      .map((f) => ({ name: f.name, value: f.value, inline: f.inline ?? false })),
    timestamp:
      parsedTimestamp && !Number.isNaN(parsedTimestamp.getTime())
        ? parsedTimestamp
        : now,
    imageUrl: safeHttpUrl({ url: notification.imageUrl }),
  };
}

/**
 * Number of subjects dropped by {@link RICH_MAX_SUBJECTS}, so a renderer can say
 * "+N more" instead of silently truncating the affected list.
 */
export function omittedSubjectCount({
  notification,
}: {
  notification: NotificationPayload;
}): number {
  return Math.max(
    0,
    (notification.subjects?.length ?? 0) - RICH_MAX_SUBJECTS,
  );
}

/**
 * Replace markdown links whose target is not `http(s)` (`javascript:`, `data:`,
 * the internal `checkstack:` scheme, ...) with their bare label, so a channel
 * that renders markdown links never emits a clickable non-web link. Run it on a
 * body BEFORE converting it to a channel format.
 */
export function stripUnsafeMarkdownLinks({
  markdown,
}: {
  markdown: string;
}): string {
  let out = "";
  let copied = 0;
  let index = markdown.indexOf("[");
  while (index !== -1) {
    const link = matchMarkdownLink({ text: markdown, start: index });
    if (link) {
      if (!safeHttpUrl({ url: link.url })) {
        out += markdown.slice(copied, index) + link.label;
        copied = link.end;
      }
      index = markdown.indexOf("[", link.end);
    } else {
      index = markdown.indexOf("[", index + 1);
    }
  }
  return copied === 0 ? markdown : out + markdown.slice(copied);
}

/** The characters `\s` matches (`String#trim` strips the same set). */
const isWhitespace = (char: string): boolean =>
  char !== "" && char.trim() === "";

/**
 * Match one markdown link `[label](url "title")` starting at `start`, the same
 * text the regex `\[([^\]]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))*)[^)]*\)`
 * matches there, in linear time. (That regex backtracks polynomially on input
 * like "[](" followed by many "\\" or nested brackets: CodeQL
 * js/polynomial-redos.) The url is a run of characters that are not
 * parentheses or whitespace, with one level of balanced `(...)` groups; anything
 * after it up to the next `)` (a title) is ignored.
 */
function matchMarkdownLink({
  text,
  start,
}: {
  text: string;
  start: number;
}): { label: string; url: string; end: number } | undefined {
  const labelEnd = text.indexOf("]", start + 1);
  if (labelEnd === -1 || text[labelEnd + 1] !== "(") return undefined;
  const label = text.slice(start + 1, labelEnd);
  let pos = labelEnd + 2;
  while (pos < text.length && isWhitespace(text[pos] ?? "")) pos++;
  const urlStart = pos;
  // The start and closing ")" of the last `(...)` group the url consumed: if no
  // ")" follows the url, the regex backtracks to just before that group.
  let lastGroupStart = -1;
  let lastGroupClose = -1;
  while (pos < text.length) {
    const char = text[pos] ?? "";
    if (char === "(") {
      let close = pos + 1;
      while (
        close < text.length &&
        text[close] !== "(" &&
        text[close] !== ")" &&
        !isWhitespace(text[close] ?? "")
      ) {
        close++;
      }
      if (text[close] !== ")") break;
      lastGroupStart = pos;
      lastGroupClose = close;
      pos = close + 1;
    } else if (char === ")" || isWhitespace(char)) {
      break;
    } else {
      pos++;
    }
  }
  const close = text.indexOf(")", pos);
  if (close !== -1) {
    return { label, url: text.slice(urlStart, pos), end: close + 1 };
  }
  if (lastGroupStart === -1) return undefined;
  return {
    label,
    url: text.slice(urlStart, lastGroupStart),
    end: lastGroupClose + 1,
  };
}

/**
 * Render a notification as plain text, the shared fallback for channels without
 * native structure (Gotify, Webex, the plain part of an email, Pushover text).
 * Sections, in order: title (optional), body, `Name: value` facts, the affected
 * list, the link (optional), and a `Severity · source · time` line. Every part
 * a structured channel would show is present, so a text-only recipient loses
 * nothing.
 */
export function buildPlainTextMessage({
  notification,
  now,
  includeTitle = false,
  includeLink = true,
}: {
  notification: NotificationPayload;
  now?: Date;
  includeTitle?: boolean;
  includeLink?: boolean;
}): string {
  const rich = toRichNotification({ notification, now });
  const sections: string[] = [];
  if (includeTitle) sections.push(rich.title);
  if (rich.body) {
    sections.push(
      markdownToPlainText(stripUnsafeMarkdownLinks({ markdown: rich.body })),
    );
  }
  if (rich.fields.length > 0) {
    sections.push(rich.fields.map((f) => `${f.name}: ${f.value}`).join("\n"));
  }
  if (rich.subjects.length > 0) {
    const omitted = omittedSubjectCount({ notification });
    sections.push(
      [
        "Affected:",
        ...rich.subjects.map((s) => {
          const emoji = s.status ? SUBJECT_STATUS_EMOJI[s.status] : "•";
          return `${emoji} ${s.name}${s.url ? ` (${s.url})` : ""}`;
        }),
        ...(omitted > 0 ? [`+${omitted} more`] : []),
      ].join("\n"),
    );
  }
  if (includeLink && rich.link) {
    sections.push(`${rich.link.label}: ${rich.link.url}`);
  }
  sections.push(
    [
      rich.severityLabel,
      ...(rich.source ? [rich.source] : []),
      `${rich.timestamp.toISOString().slice(0, 16).replace("T", " ")} UTC`,
    ].join(" · "),
  );
  return sections.join("\n\n");
}

// ─── Escaping, one function per target syntax ────────────────────────────────

/** Escape text for HTML (Telegram HTML parse mode, email, Pushover). */
export function escapeHtml({ text }: { text: string }): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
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

const ZERO_WIDTH_SPACE = "​";

/**
 * Neutralize Discord markup and mentions in untrusted text: backslash-escape
 * markdown control characters and break `@everyone` / `@here` / `<@id>` /
 * `<@&role>` / `<#channel>` with a zero-width space. This is defence in depth;
 * the primary protection is `allowed_mentions: { parse: [] }` on the message.
 */
export function escapeDiscordText({ text }: { text: string }): string {
  return text
    .replaceAll(/([\\*_~`|>[\]])/g, String.raw`\$1`)
    .replaceAll("@", `@${ZERO_WIDTH_SPACE}`)
    .replaceAll("<", `<${ZERO_WIDTH_SPACE}`);
}

/** Discord message option that makes every mention in the content inert. */
export const DISCORD_NO_MENTIONS = { parse: [] as string[] };

/** Escape for Telegram MarkdownV2 (reserved characters per the Bot API). */
export function escapeTelegramMarkdownV2({ text }: { text: string }): string {
  return text.replaceAll(/([_*[\]()~`>#+\-=|{}.!\\])/g, String.raw`\$1`);
}
