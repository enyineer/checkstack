import type { NotificationDigest } from "@checkstack/backend-api";
import {
  escapeHtml,
  toRichDigest,
  truncateText,
} from "@checkstack/notification-backend";
import {
  isTelegramReachableUrl,
  TELEGRAM_MAX_MESSAGE_LENGTH,
  type TelegramMessage,
} from "./message";

/**
 * Build ONE Telegram HTML message for a digest: a bold header (count), the
 * reason and window, then a numbered list (emoji, linked title, one-line
 * snippet). Items are dropped from the END until the message fits Telegram's
 * 4096-character cap, and the dropped count joins the "and N more" line. A
 * button opens the inbox when its URL is one Telegram accepts.
 */
export function buildTelegramDigest({
  digest,
  now,
}: {
  digest: NotificationDigest;
  now?: Date;
}): TelegramMessage {
  const rich = toRichDigest({ digest, now });
  const header = `${rich.emoji} <b>${escapeHtml({ text: rich.title })}</b>\n<i>${escapeHtml({ text: rich.reasonLabel })}</i>`;

  const lines = rich.items.map((item, index) => {
    const title = escapeHtml({ text: truncateText({ text: item.title, max: 200 }) });
    const linked = item.link
      ? `<a href="${escapeHtml({ text: item.link.url })}">${title}</a>`
      : `<b>${title}</b>`;
    const snippet = item.snippet
      ? `\n    ${escapeHtml({ text: item.snippet })}`
      : "";
    return `${index + 1}. ${item.emoji} ${linked}${snippet}`;
  });

  const assemble = ({ shown }: { shown: number }): string => {
    const hidden = rich.moreCount + (lines.length - shown);
    return [
      header,
      ...(shown > 0 ? [lines.slice(0, shown).join("\n")] : []),
      ...(hidden > 0 ? [`<i>and ${hidden} more</i>`] : []),
    ].join("\n\n");
  };

  let shown = lines.length;
  let text = assemble({ shown });
  while (text.length > TELEGRAM_MAX_MESSAGE_LENGTH && shown > 0) {
    shown -= 1;
    text = assemble({ shown });
  }
  if (text.length > TELEGRAM_MAX_MESSAGE_LENGTH) {
    text = truncateText({ text: header, max: TELEGRAM_MAX_MESSAGE_LENGTH });
  }

  const inbox =
    rich.inboxUrl && isTelegramReachableUrl({ url: rich.inboxUrl })
      ? rich.inboxUrl
      : undefined;
  return {
    text,
    replyMarkup: inbox
      ? { inline_keyboard: [[{ text: "Open inbox", url: inbox }]] }
      : undefined,
    linkPreviewOptions: { is_disabled: true },
    disableNotification: rich.severity === "info",
  };
}
