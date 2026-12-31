import {
  escapeHtml,
  markdownToPlainText,
  type NotificationMessageFormat,
  omittedSubjectCount,
  stripUnsafeMarkdownLinks,
  toRichNotification,
  truncateText,
  type NotificationPayload,
} from "@checkstack/notification-backend-api";
import { SUBJECT_STATUS_EMOJI } from "@checkstack/notification-common";

/** Pushover's documented request limits. */
export const PUSHOVER_LIMITS = {
  title: 250,
  message: 1024,
  url: 512,
  urlTitle: 100,
} as const;

/**
 * Pushover's HTML subset (`html: 1` allows `<b> <i> <u> <a> <font>`), declared
 * as this channel's `messageFormat`. The body is flattened to plain text and
 * escaped; the structure around it (bold labels, linked subjects) is the
 * channel's own HTML.
 */
export const pushoverMessageFormat: NotificationMessageFormat = {
  id: "pushover-html",
  syntax: {
    link: ({ name, url }) =>
      `<a href="${escapeHtml({ text: url })}">${escapeHtml({ text: name })}</a>`,
    strong: ({ text }) => `<b>${escapeHtml({ text })}</b>`,
  },
  fromMarkdown: ({ markdown }) =>
    escapeHtml({
      text: markdownToPlainText({ markdown: stripUnsafeMarkdownLinks({ markdown }) }),
    }),
};

/**
 * The visible, HTML-formatted message (Pushover `html=1` allows only
 * `<b> <i> <u> <a> <font>`). All untrusted text is escaped; the structure is
 * fixed, so the body is the only part shrunk to fit the 1024-character cap.
 */
function buildMessageHtml({
  notification,
  now,
}: {
  notification: NotificationPayload;
  now?: Date;
}): string {
  const rich = toRichNotification({ notification, now });

  const fieldLines = rich.fields.map(
    (f) => `<b>${escapeHtml({ text: f.name })}:</b> ${escapeHtml({ text: f.value })}`,
  );
  const subjectLines = rich.subjects.map((s) => {
    const emoji = s.status ? SUBJECT_STATUS_EMOJI[s.status] : "•";
    const name = escapeHtml({ text: s.name });
    return s.url
      ? `${emoji} <a href="${escapeHtml({ text: s.url })}">${name}</a>`
      : `${emoji} ${name}`;
  });
  const omitted = omittedSubjectCount({ notification });

  const footer = `<i>${[
    rich.severityLabel,
    ...(rich.source ? [escapeHtml({ text: rich.source })] : []),
    `${rich.timestamp.toISOString().slice(0, 16).replace("T", " ")} UTC`,
  ].join(" · ")}</i>`;

  const bodyPlain = rich.body
    ? markdownToPlainText({ markdown: stripUnsafeMarkdownLinks({ markdown: rich.body }) })
    : "";

  const assemble = ({
    body,
    subjectCount,
  }: {
    body: string;
    subjectCount: number;
  }): string => {
    const shown = subjectLines.slice(0, subjectCount);
    const hidden = subjectLines.length - shown.length + omitted;
    return [
      escapeHtml({ text: body }),
      fieldLines.join("\n"),
      shown.length > 0
        ? `<b>Affected</b>\n${shown.join("\n")}${hidden > 0 ? `\n<i>+${hidden} more</i>` : ""}`
        : "",
      footer,
    ]
      .filter((part) => part !== "")
      .join("\n\n");
  };

  // Shrink the body first, then the affected list, until the message fits.
  let subjectCount = subjectLines.length;
  let budget = Math.max(bodyPlain.length, 1);
  let text = assemble({ body: bodyPlain, subjectCount });
  while (text.length > PUSHOVER_LIMITS.message && (budget > 0 || subjectCount > 0)) {
    if (budget > 0) {
      budget = budget > 40 ? Math.floor(budget * 0.7) : 0;
    } else {
      subjectCount = Math.floor(subjectCount / 2);
    }
    text = assemble({
      body: budget > 0 ? truncateText({ text: bodyPlain, max: budget }) : "",
      subjectCount,
    });
  }
  // Last resort (entity-heavy fields): the footer alone always fits.
  return text.length > PUSHOVER_LIMITS.message
    ? truncateText({ text: footer, max: PUSHOVER_LIMITS.message })
    : text;
}

/** Pushover priority per importance (2 = emergency, needs retry/expire). */
export function mapImportanceToPriority(
  importance: NotificationPayload["importance"],
): -1 | 0 | 1 | 2 {
  return { info: 0, warning: 1, critical: 2 }[importance] as -1 | 0 | 1 | 2;
}

/**
 * The Pushover message-API parameters for a notification (without the
 * credentials). Title, message and URL fields respect Pushover's limits so a
 * long incident title can never make the API reject (and so drop) the push; the
 * event time is sent as `timestamp`.
 */
export function buildPushoverParams({
  notification,
  now,
}: {
  notification: NotificationPayload;
  now?: Date;
}): Record<string, string | number> {
  const rich = toRichNotification({ notification, now });
  const params: Record<string, string | number> = {
    title: truncateText({
      text: `${rich.emoji} ${rich.title}`,
      max: PUSHOVER_LIMITS.title,
    }),
    message: buildMessageHtml({ notification, now }),
    priority: mapImportanceToPriority(rich.severity),
    html: 1,
    timestamp: Math.floor(rich.timestamp.getTime() / 1000),
  };
  if (rich.link && rich.link.url.length <= PUSHOVER_LIMITS.url) {
    params.url = rich.link.url;
    params.url_title = truncateText({
      text: rich.link.label,
      max: PUSHOVER_LIMITS.urlTitle,
    });
  }
  return params;
}
