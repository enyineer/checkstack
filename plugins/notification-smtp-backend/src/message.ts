import {
  buildPlainTextMessage,
  escapeHtml,
  formatMessageBody,
  htmlMessageFormat,
  toRichDigest,
  toRichNotification,
  truncateText,
  type NotificationDigest,
  type NotificationPayload,
} from "@checkstack/notification-backend-api";
import { EMAIL_COLORS, wrapInEmailLayout } from "./email-layout";

/** Longest subject line we send (mail clients truncate far earlier; 998 is the RFC hard limit). */
const MAX_SUBJECT_LENGTH = 200;

/** Collapse CR/LF and control characters so a title can never inject a header. */
export function sanitizeSubject({ title }: { title: string }): string {
  // eslint-disable-next-line no-control-regex
  const flat = title.replaceAll(/[\u0000-\u001F\u007F]+/g, " ").trim();
  return truncateText({ text: flat || "Notification", max: MAX_SUBJECT_LENGTH });
}

/**
 * RFC 5322 `From` header. The display name is quoted with `"` and `\` escaped
 * and stripped of line breaks, so a name like `Ops "Team"` cannot break out of
 * the quoted string or add headers.
 */
export function buildFromHeader({
  fromAddress,
  fromName,
}: {
  fromAddress: string;
  fromName?: string;
}): string {
  if (!fromName) return fromAddress;
  const cleaned = fromName
    // eslint-disable-next-line no-control-regex
    .replaceAll(/[\u0000-\u001F\u007F]+/g, " ")
    .replaceAll("\\", String.raw`\\`)
    .replaceAll('"', String.raw`\"`)
    .trim();
  return cleaned ? `"${cleaned}" <${fromAddress}>` : fromAddress;
}

/** Build the subject, text and HTML parts of the notification email. */
export function buildEmailMessage({
  notification,
  layout,
  now,
}: {
  notification: NotificationPayload;
  layout: {
    logoUrl?: string;
    primaryColor?: string;
    accentColor?: string;
    footerText?: string;
  };
  now?: Date;
}): { subject: string; text: string; html: string } {
  const rich = toRichNotification({ notification, now });
  const html = wrapInEmailLayout({
    title: notification.title,
    bodyHtml: rich.body
      ? formatMessageBody({ format: htmlMessageFormat, markdown: rich.body })
      : "",
    importance: notification.importance,
    action: rich.link,
    subjects: rich.subjects,
    fields: rich.fields.map((f) => ({ name: f.name, value: f.value })),
    source: rich.source,
    timestamp: rich.timestamp,
    imageUrl: rich.imageUrl,
    logoUrl: layout.logoUrl,
    primaryColor: layout.primaryColor,
    accentColor: layout.accentColor,
    footerText: layout.footerText,
  });
  return {
    subject: sanitizeSubject({ title: notification.title }),
    text: buildPlainTextMessage({ notification, now, includeTitle: true }),
    html,
  };
}

/** Layout settings shared by every email the strategy builds. */
export interface EmailLayoutInput {
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  footerText?: string;
}

function formatUtc({ date }: { date: Date }): string {
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/**
 * Build ONE email for a digest: subject `Digest: N notifications`, an HTML
 * section list (linked title, severity emoji, one-line snippet, time) inside
 * the branded layout, and a complete plain-text part. All text is HTML-escaped
 * and only http(s) links reach an `href` (the rich digest model drops others).
 */
export function buildDigestEmail({
  digest,
  layout,
  now,
}: {
  digest: NotificationDigest;
  layout: EmailLayoutInput;
  now?: Date;
}): { subject: string; text: string; html: string } {
  const rich = toRichDigest({ digest, now });

  const itemsHtml = rich.items
    .map((item) => {
      const title = escapeHtml({ text: item.title });
      const linked = item.link
        ? `<a href="${escapeHtml({ text: item.link.url })}" style="color:${EMAIL_COLORS.link};text-decoration:underline;">${title}</a>`
        : title;
      const snippet = item.snippet
        ? `<div style="color:${EMAIL_COLORS.muted};font-size:13px;margin-top:2px;">${escapeHtml({ text: item.snippet })}</div>`
        : "";
      const meta = [item.source, formatUtc({ date: item.timestamp })]
        .filter(Boolean)
        .map((part) => escapeHtml({ text: part ?? "" }))
        .join(" &middot; ");
      return `<li style="margin:0 0 12px 0;"><strong>${item.emoji} ${linked}</strong>${snippet}<div style="color:${EMAIL_COLORS.muted};font-size:12px;margin-top:2px;">${meta}</div></li>`;
    })
    .join("");
  const moreHtml =
    rich.moreCount > 0
      ? `<p style="color:${EMAIL_COLORS.muted};">and ${rich.moreCount} more</p>`
      : "";
  const bodyHtml = `<p style="margin:0 0 12px 0;">${escapeHtml({ text: rich.reasonLabel })}. ${escapeHtml({ text: formatUtc({ date: rich.windowStart }) })} to ${escapeHtml({ text: formatUtc({ date: rich.windowEnd }) })}.</p><ol style="padding-left:20px;margin:0;">${itemsHtml}</ol>${moreHtml}`;

  const html = wrapInEmailLayout({
    title: rich.title,
    bodyHtml,
    importance: rich.severity,
    action: rich.inboxUrl
      ? { label: "Open inbox", url: rich.inboxUrl }
      : undefined,
    source: "Notifications",
    timestamp: rich.windowEnd,
    logoUrl: layout.logoUrl,
    primaryColor: layout.primaryColor,
    accentColor: layout.accentColor,
    footerText: layout.footerText,
  });

  const textLines = [
    rich.title,
    `${rich.reasonLabel}. ${formatUtc({ date: rich.windowStart })} to ${formatUtc({ date: rich.windowEnd })}.`,
    "",
    ...rich.items.flatMap((item, index) => [
      `${index + 1}. ${item.emoji} ${item.title}`,
      ...(item.snippet ? [`   ${item.snippet}`] : []),
      ...(item.link ? [`   ${item.link.url}`] : []),
      `   ${[item.source, formatUtc({ date: item.timestamp })].filter(Boolean).join(" · ")}`,
    ]),
    ...(rich.moreCount > 0 ? ["", `and ${rich.moreCount} more`] : []),
    ...(rich.inboxUrl ? ["", `Open inbox: ${rich.inboxUrl}`] : []),
  ];

  return {
    subject: sanitizeSubject({ title: rich.title }),
    text: textLines.join("\n"),
    html,
  };
}

/**
 * A stable RFC 5322 `Message-ID` (`<uuid@host>`). `host` is the sender domain,
 * reduced to a safe domain-like token so a configured value can never inject
 * characters into the header.
 */
export function generateMessageId({
  fromAddress,
  host,
  uuid = crypto.randomUUID(),
}: {
  fromAddress: string;
  host?: string;
  uuid?: string;
}): string {
  const domainSource = fromAddress.includes("@")
    ? fromAddress.slice(fromAddress.lastIndexOf("@") + 1)
    : (host ?? "");
  const domain =
    trimDots({ value: domainSource.replaceAll(/[^\w.-]/g, "") }) ||
    "checkstack.local";
  return `<${uuid}@${domain}>`;
}

/**
 * Threading headers for a follow-up: `In-Reply-To` and `References` both point
 * at the root so mail clients group the messages. The subject is left alone.
 * A root that is not a single well-formed `<id@host>` is ignored.
 */
export function buildThreadHeaders({
  rootMessageId,
}: {
  rootMessageId: string | undefined;
}): { inReplyTo: string; references: string } | undefined {
  if (!rootMessageId || !/^<[^\s<>@]+@[^\s<>@]+>$/.test(rootMessageId)) {
    return undefined;
  }
  return { inReplyTo: rootMessageId, references: rootMessageId };
}

/** Strip leading and trailing dots in linear time (no backtracking regex). */
function trimDots({ value }: { value: string }): string {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === ".") start++;
  while (end > start && value[end - 1] === ".") end--;
  return value.slice(start, end);
}
