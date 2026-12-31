import {
  markdownSubjectSyntax,
  renderSubjectsAsMarkup,
  type NotificationSubject,
  type SubjectMarkupSyntax,
} from "@checkstack/notification-common";
import { escapeHtml } from "./rich-message";
import { markdownToHtml, markdownToPlainText } from "./markdown";

/**
 * The text format a channel renders messages in. The platform writes a message
 * body as markdown; the channel's format says how that body (and the inline
 * markup around it: links, emphasis) looks in the channel.
 *
 * The contract is OPEN: the platform names no product. It ships the generic
 * formats ({@link markdownMessageFormat}, {@link plainTextMessageFormat},
 * {@link htmlMessageFormat}); a channel whose format is its own (Slack
 * `mrkdwn`) defines the object next to its `send` and declares it as its
 * `messageFormat`.
 */
export interface NotificationMessageFormat {
  /**
   * Open format id (`"markdown"`, `"plain"`, `"html"`, or the channel's own,
   * e.g. `"slack-mrkdwn"`). Shown in diagnostics; nothing branches on it.
   */
  id: string;
  /** How the format writes a link and bold text (used to render lists of subjects). */
  syntax: SubjectMarkupSyntax;
  /** Convert a markdown body to this format. Must never throw on odd input. */
  fromMarkdown(args: { markdown: string }): string;
}

/** Standard markdown, passed through unchanged. */
export const markdownMessageFormat: NotificationMessageFormat = {
  id: "markdown",
  syntax: markdownSubjectSyntax,
  fromMarkdown: ({ markdown }) => markdown,
};

/** Plain text: links read `name (url)`, emphasis is dropped. */
export const plainTextMessageFormat: NotificationMessageFormat = {
  id: "plain",
  syntax: {
    link: ({ name, url }) => `${name} (${url})`,
    strong: ({ text }) => text,
  },
  fromMarkdown: ({ markdown }) => markdownToPlainText({ markdown }),
};

/** Sanitized HTML (email, rich chat): `<a href>` links and `<b>` emphasis. */
export const htmlMessageFormat: NotificationMessageFormat = {
  id: "html",
  syntax: {
    link: ({ name, url }) =>
      `<a href="${escapeHtml({ text: url })}">${escapeHtml({ text: name })}</a>`,
    strong: ({ text }) => `<b>${escapeHtml({ text })}</b>`,
  },
  fromMarkdown: ({ markdown }) => markdownToHtml({ markdown }),
};

/** Render a markdown message body in a channel's format. */
export function formatMessageBody({
  format,
  markdown,
}: {
  format: NotificationMessageFormat;
  markdown: string;
}): string {
  return format.fromMarkdown({ markdown });
}

/**
 * Render the affected subjects as a bullet list in a channel's format. Returns
 * an empty string for an empty list so callers can append unconditionally.
 */
export function formatMessageSubjects({
  format,
  subjects,
  bullet,
  heading,
}: {
  format: NotificationMessageFormat;
  subjects: NotificationSubject[];
  bullet?: string;
  heading?: string | null;
}): string {
  return renderSubjectsAsMarkup({
    subjects,
    syntax: format.syntax,
    bullet,
    heading,
  });
}
