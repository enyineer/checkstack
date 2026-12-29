import { type NotificationDeliveryResult, type NotificationInteractionParseResult, type NotificationSendContext } from "@checkstack/notification-backend-api";
import { describe, it, expect } from "bun:test";
import type { Logger } from "@checkstack/common";
import { telegramInteractions } from "./interactions";
import {
  buildAcknowledgeButton,
  buildTelegramMessage,
  TELEGRAM_MAX_CALLBACK_DATA_BYTES,
} from "./message";
import {
  createTelegramStrategy,
  telegramConfigSchemaV1,
  type TelegramBotLike,
} from "./index";

const SECRET = "s3cret_-token";
const ACTION_ID = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
const logger: Logger = { info() {}, error() {}, warn() {}, debug() {} };
const config: { botToken: string; webhookSecret?: string } = {
  botToken: "1:a",
  webhookSecret: SECRET,
};

function request({
  body,
  secret,
}: {
  body: string;
  secret?: string;
}) {
  const headers = new Headers({ "content-type": "application/json" });
  if (secret !== undefined) headers.set("X-Telegram-Bot-Api-Secret-Token", secret);
  return { method: "POST", url: "https://c.test/api/notification/interactions/x", headers, rawBody: body };
}

const callbackUpdate = (data: string, updateId = 100) =>
  JSON.stringify({
    update_id: updateId,
    callback_query: {
      id: "cbq-1",
      data,
      from: { id: 4242, first_name: "Ada", username: "ada" },
    },
  });

const handle = (req: ReturnType<typeof request>, cfg = config) =>
  telegramInteractions.handle({
    request: req,
    strategyConfig: cfg,
    now: new Date(),
    logger,
  });

function expectRespond(result: NotificationInteractionParseResult, status: number) {
  expect(result.kind).toBe("respond");
  if (result.kind !== "respond") throw new Error("unreachable");
  expect(result.response.status).toBe(status);
}

describe("telegram interactions", () => {
  it("accepts a matching secret and parses an ack click", async () => {
    const result = await handle(request({ body: callbackUpdate(`ack:${ACTION_ID}`), secret: SECRET }));
    expect(result.kind).toBe("acknowledge");
    if (result.kind !== "acknowledge") return;
    expect(result.actionId).toBe(ACTION_ID);
    expect(result.actor).toEqual({ externalUserId: "4242", displayName: "ada" });
    expect(result.replayKey).toBe("telegram:100");
  });

  it("rejects a wrong or missing secret with 401", async () => {
    expectRespond(await handle(request({ body: callbackUpdate(`ack:${ACTION_ID}`), secret: "nope" })), 401);
    expectRespond(await handle(request({ body: callbackUpdate(`ack:${ACTION_ID}`) })), 401);
    expectRespond(await handle(request({ body: callbackUpdate(`ack:${ACTION_ID}`), secret: `${SECRET}x` })), 401);
  });

  it("returns 404 when no secret is configured", async () => {
    expectRespond(
      await handle(request({ body: "{}", secret: SECRET }), { botToken: "1:a" }),
      404,
    );
  });

  it("answers 400 to malformed JSON or a malformed update", async () => {
    expectRespond(await handle(request({ body: "{nope", secret: SECRET })), 400);
    expectRespond(await handle(request({ body: JSON.stringify({ hello: 1 }), secret: SECRET })), 400);
  });

  it("ignores updates that are not our callback", async () => {
    expectRespond(
      await handle(request({ body: JSON.stringify({ update_id: 1, message: { text: "hi" } }), secret: SECRET })),
      200,
    );
    expectRespond(await handle(request({ body: callbackUpdate("other:1"), secret: SECRET })), 200);
  });

  it("rejects an ack callback without an action id", async () => {
    expectRespond(await handle(request({ body: callbackUpdate("ack:"), secret: SECRET })), 400);
  });

  it("renders the outcome as an answerCallbackQuery webhook response", async () => {
    const result = await handle(request({ body: callbackUpdate(`ack:${ACTION_ID}`), secret: SECRET }));
    if (result.kind !== "acknowledge") throw new Error("expected ack");
    const done = result.reply({ status: "done", message: "Acknowledged" });
    expect(done.status).toBe(200);
    expect(done.headers?.["Content-Type"]).toBe("application/json");
    expect(JSON.parse(done.body)).toEqual({
      method: "answerCallbackQuery",
      callback_query_id: "cbq-1",
      text: "Acknowledged",
      show_alert: false,
    });
    const long = JSON.parse(result.reply({ status: "failed", message: "x".repeat(500) }).body);
    expect(long.text.length).toBeLessThanOrEqual(200);
  });

  it("sends the whole link text privately to the person who pressed", async () => {
    const result = await handle(request({ body: callbackUpdate(`ack:${ACTION_ID}`), secret: SECRET }));
    if (result.kind !== "acknowledge") throw new Error("expected ack");
    // Longer than a popup may be, with the code at the end.
    const linkUrl = `https://checkstack.example.com/settings/chat-links?${"x".repeat(200)}`;
    const message = `This alert was sent to Ada. Open ${linkUrl} and enter code 1234 5678.`;
    const reply = result.reply({ status: "unlinked", message, linkUrl });
    const popup = JSON.parse(reply.body);
    expect(popup.show_alert).toBe(true);
    expect(popup.text).toContain("private message");
    expect(popup.text.length).toBeLessThanOrEqual(200);
    expect(popup.text).not.toContain("…");
    expect(reply.followUp?.url).toBe(`https://api.telegram.org/bot${config.botToken}/sendMessage`);
    expect(reply.followUp?.body).toMatchObject({ chat_id: 4242, text: message });
  });

  it("isEnabled follows the configured secret", () => {
    expect(telegramInteractions.isEnabled({ strategyConfig: config })).toBe(true);
    expect(telegramInteractions.isEnabled({ strategyConfig: { botToken: "1:a" } })).toBe(false);
  });
});

describe("telegram acknowledge button", () => {
  it("fits Telegram's callback_data cap with a UUID", () => {
    const button = buildAcknowledgeButton({ actionId: ACTION_ID });
    expect("callback_data" in button && button.callback_data).toBe(`ack:${ACTION_ID}`);
    expect(new TextEncoder().encode(`ack:${ACTION_ID}`).length).toBeLessThanOrEqual(
      TELEGRAM_MAX_CALLBACK_DATA_BYTES,
    );
  });

  it("refuses an action id that would exceed 64 bytes", () => {
    expect(() => buildAcknowledgeButton({ actionId: "x".repeat(70) })).toThrow();
  });

  it("sits in the same row as the link button, with a custom label", () => {
    const m = buildTelegramMessage({
      notification: {
        title: "Incident",
        importance: "critical",
        type: "n",
        action: { label: "Open", url: "https://app.test/i/1" },
        interactive: { acknowledge: { actionId: ACTION_ID, label: "Got it" } },
      },
    });
    expect(m.replyMarkup).toEqual({
      inline_keyboard: [
        [
          { text: "Open", url: "https://app.test/i/1" },
          { text: "Got it", callback_data: `ack:${ACTION_ID}` },
        ],
      ],
    });
  });

  it("is shown even when the link is unreachable", () => {
    const m = buildTelegramMessage({
      notification: {
        title: "Incident",
        importance: "info",
        type: "n",
        action: { label: "Open", url: "http://localhost/i" },
        interactive: { acknowledge: { actionId: ACTION_ID } },
      },
    });
    expect(m.replyMarkup?.inline_keyboard[0]).toEqual([
      { text: "Acknowledge", callback_data: `ack:${ACTION_ID}` },
    ]);
  });
});

describe("telegram webhookSecret config", () => {
  it("accepts the secret_token charset and rejects others", () => {
    const ok = (s: string) =>
      telegramConfigSchemaV1.safeParse({ botToken: "1:a", webhookSecret: s }).success;
    expect(ok("abc_DEF-123")).toBe(true);
    expect(ok("has space")).toBe(false);
    expect(ok("")).toBe(false);
    expect(ok("x".repeat(257))).toBe(false);
    expect(telegramConfigSchemaV1.safeParse({ botToken: "1:a" }).success).toBe(true);
  });
});

describe("telegram threading", () => {
  type Call = { text: string; options: Record<string, unknown> };
  function setup({
    failReplyOnce = false,
    failEdit = false,
  }: { failReplyOnce?: boolean; failEdit?: boolean } = {}) {
    const calls: Call[] = [];
    const edits: Array<{ chatId: string; messageId: number }> = [];
    let next = 100;
    const bot: TelegramBotLike = {
      api: {
        sendMessage: async (_chatId, text, options) => {
          calls.push({ text, options });
          if (failReplyOnce && options.reply_parameters) {
            failReplyOnce = false;
            throw new Error("Bad Request: message to be replied not found");
          }
          return { message_id: next++ };
        },
        editMessageReplyMarkup: async (chatId, messageId) => {
          edits.push({ chatId, messageId });
          if (failEdit) throw new Error("message can't be edited");
          return true;
        },
      },
    };
    const strategy = createTelegramStrategy({ createBot: () => bot });
    const send = (
      thread: NonNullable<NotificationSendContext<unknown>["notification"]["thread"]> | undefined,
    ): Promise<NotificationDeliveryResult> =>
      strategy.send({
        user: { userId: "u" },
        contact: "42",
        notification: { title: "T", importance: "info", type: "n", thread },
        strategyConfig: { botToken: "1:a" },
        userConfig: { chatId: "42" },
        layoutConfig: undefined,
        logger,
      });
    return { calls, edits, send };
  }

  it("a start message returns its id as the thread root", async () => {
    const { send, calls } = setup();
    const result = await send({ event: "start" });
    expect(result).toEqual({ ok: true, externalId: "100", threadRoot: { externalId: "100" } });
    expect(calls[0]!.options.reply_parameters).toBeUndefined();
  });

  it("an update replies to the root and does not replace it", async () => {
    const { send, calls } = setup();
    const result = await send({ event: "update", root: { externalId: "55" } });
    expect(result).toEqual({ ok: true, externalId: "100" });
    expect(calls[0]!.options.reply_parameters).toEqual({
      message_id: 55,
      allow_sending_without_reply: true,
    });
  });

  it("an update without a stored root becomes the root", async () => {
    const { send } = setup();
    const result = await send({ event: "update" });
    expect(result.threadRoot).toEqual({ externalId: "100" });
  });

  it("falls back to a fresh message when the replied message is gone", async () => {
    const { send, calls } = setup({ failReplyOnce: true });
    const result = await send({ event: "update", root: { externalId: "55" } });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.options.reply_parameters).toBeUndefined();
    expect(result).toEqual({ ok: true, externalId: "100", threadRoot: { externalId: "100" } });
  });

  it("resolve replies and removes the root's keyboard, ignoring edit errors", async () => {
    const ok = setup();
    await ok.send({ event: "resolve", root: { externalId: "55" } });
    expect(ok.edits).toEqual([{ chatId: "42", messageId: 55 }]);
    const failing = setup({ failEdit: true });
    const result = await failing.send({ event: "resolve", root: { externalId: "55" } });
    expect(result.ok).toBe(true);
  });

  it("reports other send errors as failures", async () => {
    const strategy = createTelegramStrategy({
      createBot: () => ({
        api: {
          sendMessage: async () => {
            throw new Error("Forbidden: bot was blocked");
          },
        },
      }),
    });
    const result = await strategy.send({
      user: { userId: "u" },
      contact: "42",
      notification: { title: "T", importance: "info", type: "n", thread: { event: "update", root: { externalId: "5" } } },
      strategyConfig: { botToken: "1:a" },
      userConfig: { chatId: "42" },
      layoutConfig: undefined,
      logger,
    });
    expect(result.ok).toBe(false);
  });
});

describe("telegram sendDigest", () => {
  it("sends one message through the bot", async () => {
    const calls: string[] = [];
    const strategy = createTelegramStrategy({
      createBot: () => ({
        api: {
          sendMessage: async (_c, text) => {
            calls.push(text);
            return { message_id: 9 };
          },
        },
      }),
    });
    const result = await strategy.sendDigest!({
      user: { userId: "u" },
      contact: "42",
      digest: {
        reason: "daily",
        items: [{ title: "A", importance: "info", type: "n" }],
        totalCount: 1,
        importance: "info",
        windowStart: "2026-05-01T00:00:00.000Z",
        windowEnd: "2026-05-01T09:00:00.000Z",
      },
      strategyConfig: { botToken: "1:a" },
      userConfig: { chatId: "42" },
      layoutConfig: undefined,
      logger,
    });
    expect(result.ok).toBe(true);
    expect(result.threadRoot).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("Daily digest");
  });

  it("fails without token or chat id", async () => {
    const strategy = createTelegramStrategy({ createBot: () => { throw new Error("no"); } });
    const base = {
      user: { userId: "u" },
      contact: "42",
      digest: {
        reason: "daily" as const,
        items: [],
        totalCount: 0,
        importance: "info" as const,
        windowStart: "2026-05-01T00:00:00.000Z",
        windowEnd: "2026-05-01T09:00:00.000Z",
      },
      layoutConfig: undefined,
      logger,
    };
    expect((await strategy.sendDigest!({ ...base, strategyConfig: { botToken: "" }, userConfig: { chatId: "1" } })).ok).toBe(false);
    expect((await strategy.sendDigest!({ ...base, strategyConfig: { botToken: "1:a" }, userConfig: undefined })).ok).toBe(false);
  });
});
