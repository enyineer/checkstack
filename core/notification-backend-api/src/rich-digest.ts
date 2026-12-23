import { markdownToPlainText } from "./markdown";
import type {
  NotificationDigest,
  NotificationDigestReason,
  NotificationPayload,
} from "./strategy";
import { IMPORTANCE_EMOJI } from "./render";
import {
  safeHttpUrl,
  stripUnsafeMarkdownLinks,
  truncateText,
} from "./rich-message";

/** Most items a rendered digest shows; the rest is summarized as "+N more". */
export const DIGEST_MAX_ITEMS = 25;

const REASON_LABEL: Record<NotificationDigestReason, string> = {
  "quiet-hours-ended": "Held during your quiet hours",
  hourly: "Hourly digest",
  daily: "Daily digest",
};

/** One line of a rendered digest. Text is NOT escaped (each renderer escapes). */
export interface RichDigestItem {
  title: string;
  /** Single-line plain-text snippet of the body ("" when none). */
  snippet: string;
  severity: NotificationPayload["importance"];
  emoji: string;
  /** Where the item links: its action, else its first subject. http(s) only. */
  link?: { label: string; url: string };
  source?: string;
  timestamp: Date;
}

/** Channel-neutral view of a digest; every digest renderer starts here. */
export interface RichDigest {
  /** `Digest: 12 notifications` */
  title: string;
  reasonLabel: string;
  severity: NotificationPayload["importance"];
  emoji: string;
  items: RichDigestItem[];
  /** Notifications held but not shown (cap or truncation). */
  moreCount: number;
  totalCount: number;
  windowStart: Date;
  windowEnd: Date;
  inboxUrl?: string;
}

function safeDate({ iso, fallback }: { iso: string; fallback: Date }): Date {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

/** Derive the shared rich digest model, with bounded, http(s)-only output. */
export function toRichDigest({
  digest,
  now = new Date(),
  maxItems = DIGEST_MAX_ITEMS,
}: {
  digest: NotificationDigest;
  now?: Date;
  maxItems?: number;
}): RichDigest {
  const shown = digest.items.slice(0, maxItems);
  const items = shown.map((item): RichDigestItem => {
    const actionUrl = safeHttpUrl({ url: item.action?.url });
    const subject = (item.subjects ?? []).find((s) =>
      safeHttpUrl({ url: s.url }),
    );
    const link = actionUrl
      ? { label: item.action?.label ?? "Open", url: actionUrl }
      : subject?.url
        ? { label: subject.name, url: subject.url }
        : undefined;
    const body = item.body
      ? markdownToPlainText({
          markdown: stripUnsafeMarkdownLinks({ markdown: item.body }),
        })
          .replaceAll(/\s+/g, " ")
          .trim()
      : "";
    const timestamp = item.timestamp
      ? safeDate({ iso: item.timestamp, fallback: now })
      : now;
    return {
      title: item.title,
      snippet: truncateText({ text: body, max: 140 }),
      severity: item.importance,
      emoji: IMPORTANCE_EMOJI[item.importance],
      link,
      source: item.source?.trim() || undefined,
      timestamp,
    };
  });
  const total = Math.max(digest.totalCount, digest.items.length);
  return {
    title: `Digest: ${total} ${total === 1 ? "notification" : "notifications"}`,
    reasonLabel: REASON_LABEL[digest.reason],
    severity: digest.importance,
    emoji: IMPORTANCE_EMOJI[digest.importance],
    items,
    moreCount: Math.max(0, total - items.length),
    totalCount: total,
    windowStart: safeDate({ iso: digest.windowStart, fallback: now }),
    windowEnd: safeDate({ iso: digest.windowEnd, fallback: now }),
    inboxUrl: safeHttpUrl({ url: digest.inboxUrl }),
  };
}

/**
 * Fold a digest into ONE ordinary notification, for strategies without a
 * native `sendDigest()`. The body is a markdown list (title, optional link,
 * one-line snippet) so every channel's existing renderer shows it correctly.
 */
export function buildDigestPlainPayload({
  digest,
  now,
}: {
  digest: NotificationDigest;
  now?: Date;
}): NotificationPayload {
  const rich = toRichDigest({ digest, now });
  const lines = rich.items.map((item) => {
    const title = item.link
      ? `[${item.title.replaceAll(/[[\]]/g, "")}](${item.link.url})`
      : `**${item.title}**`;
    const snippet = item.snippet ? `: ${item.snippet}` : "";
    return `- ${item.emoji} ${title}${snippet}`;
  });
  if (rich.moreCount > 0) lines.push(`- and ${rich.moreCount} more`);
  return {
    title: rich.title,
    body: `${rich.reasonLabel}.\n\n${lines.join("\n")}`,
    importance: rich.severity,
    action: rich.inboxUrl
      ? { label: "Open inbox", url: rich.inboxUrl }
      : undefined,
    source: "Notifications",
    timestamp: rich.windowEnd.toISOString(),
    type: "digest",
  };
}
