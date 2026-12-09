import {
  markdownToHtml,
  wrapInEmailLayout,
  type NotificationPayload,
} from "@checkstack/backend-api";
import {
  buildPlainTextMessage,
  toRichNotification,
  truncateText,
} from "@checkstack/notification-backend";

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
    bodyHtml: rich.body ? markdownToHtml(rich.body) : "",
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
