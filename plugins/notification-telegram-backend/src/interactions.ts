import { type NotificationInteractionHandler, type NotificationInteractionHttpResponse, type NotificationInteractionOutcome, type NotificationInteractionParseResult } from "@checkstack/notification-backend-api";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { TELEGRAM_ACK_PREFIX } from "./message";

/** Telegram's secret_token charset and length (1-256 of A-Z a-z 0-9 _ -). */
export const TELEGRAM_WEBHOOK_SECRET_PATTERN = /^[\w-]{1,256}$/;

const SECRET_HEADER = "x-telegram-bot-api-secret-token";

const CallbackUpdateSchema = z.object({
  update_id: z.number(),
  callback_query: z
    .object({
      id: z.string(),
      data: z.string().optional(),
      from: z.object({
        id: z.number(),
        first_name: z.string().optional(),
        username: z.string().optional(),
      }),
    })
    .optional(),
});

function json({
  status,
  body,
}: {
  status: number;
  body: unknown;
}): NotificationInteractionHttpResponse {
  return {
    status,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

function reject({
  status,
  error,
}: {
  status: number;
  error: string;
}): NotificationInteractionParseResult {
  return { kind: "respond", response: json({ status, body: { error } }) };
}

/** Constant-time string equality (hashes first so lengths never leak). */
export function secretsEqual({
  a,
  b,
}: {
  a: string;
  b: string;
}): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Telegram shows `answerCallbackQuery.text` up to 200 characters. */
const ANSWER_MAX = 200;

/**
 * What the popup says to someone whose Telegram account is not linked yet. The
 * link and its code do not fit into a popup, so they arrive as a private message.
 */
const UNLINKED_ANSWER =
  "Your Telegram account is not linked yet. The bot sent you a private message with a link. No message? Open the bot, press Start, then press this button again.";

/** The private message with the whole link text; never shortened. */
function linkMessage({
  botToken,
  userId,
  text,
}: {
  botToken: string;
  userId: number;
  text: string;
}): NonNullable<NotificationInteractionHttpResponse["followUp"]> {
  return {
    url: `https://api.telegram.org/bot${botToken}/sendMessage`,
    body: { chat_id: userId, text, link_preview_options: { is_disabled: true } },
  };
}

function answerFor({
  callbackQueryId,
  userId,
  botToken,
  outcome,
}: {
  callbackQueryId: string;
  /** Who pressed; also the id of their private chat with the bot. */
  userId: number;
  botToken: string | undefined;
  outcome: NotificationInteractionOutcome;
}): NotificationInteractionHttpResponse {
  const alert =
    outcome.status === "unlinked" ||
    outcome.status === "forbidden" ||
    outcome.status === "failed";
  const text = outcome.status === "unlinked" ? UNLINKED_ANSWER : outcome.message;
  const answer = json({
    status: 200,
    body: {
      method: "answerCallbackQuery",
      callback_query_id: callbackQueryId,
      text: text.length > ANSWER_MAX ? `${text.slice(0, ANSWER_MAX - 1)}…` : text,
      show_alert: alert,
    },
  });
  return outcome.status === "unlinked" && botToken
    ? {
        ...answer,
        followUp: linkMessage({
          botToken,
          userId,
          text: outcome.message.includes(outcome.linkUrl)
            ? outcome.message
            : `${outcome.message} ${outcome.linkUrl}`,
        }),
      }
    : answer;
}

/**
 * Telegram inbound buttons. Authenticity is the webhook secret token Telegram
 * echoes in `X-Telegram-Bot-Api-Secret-Token` (set via `setWebhook`); Telegram
 * has no request timestamp, so replay protection is the platform's replay
 * table keyed on `update_id`.
 */
export const telegramInteractions: NotificationInteractionHandler<{
  botToken?: string;
  webhookSecret?: string;
}> = {
  isEnabled({ strategyConfig }) {
    return Boolean(strategyConfig.webhookSecret);
  },

  async handle({ request, strategyConfig }) {
    const secret = strategyConfig.webhookSecret;
    if (!secret) return reject({ status: 404, error: "Interactions are not enabled" });
    const presented = request.headers.get(SECRET_HEADER);
    if (!presented || !secretsEqual({ a: presented, b: secret })) {
      return reject({ status: 401, error: "Invalid secret token" });
    }

    let raw: unknown;
    try {
      raw = JSON.parse(request.rawBody);
    } catch {
      return reject({ status: 400, error: "Malformed JSON" });
    }
    const parsed = CallbackUpdateSchema.safeParse(raw);
    if (!parsed.success) return reject({ status: 400, error: "Malformed update" });

    const query = parsed.data.callback_query;
    const data = query?.data;
    if (!query || !data?.startsWith(TELEGRAM_ACK_PREFIX)) {
      // Not ours (a message, another callback): acknowledge receipt, do nothing.
      return { kind: "respond", response: { status: 200, body: "" } };
    }
    const actionId = data.slice(TELEGRAM_ACK_PREFIX.length);
    if (actionId === "") return reject({ status: 400, error: "Missing action id" });

    return {
      kind: "acknowledge",
      actionId,
      actor: {
        externalUserId: String(query.from.id),
        displayName: query.from.username ?? query.from.first_name,
      },
      replayKey: `telegram:${parsed.data.update_id}`,
      reply: (outcome) =>
        answerFor({
          callbackQueryId: query.id,
          userId: query.from.id,
          botToken: strategyConfig.botToken,
          outcome,
        }),
    };
  },
};
