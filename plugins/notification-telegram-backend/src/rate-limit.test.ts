import { describe, expect, it } from "bun:test";
import { GrammyError } from "grammy";
import { createTelegramStrategy, telegramFailure, telegramRetryAfterMs, type TelegramBotLike } from "./index";

const floodControl = ({ retryAfter }: { retryAfter?: number }) =>
  new GrammyError(
    "Call to 'sendMessage' failed!",
    {
      ok: false,
      error_code: 429,
      description: "Too Many Requests: retry after 7",
      ...(retryAfter === undefined ? {} : { parameters: { retry_after: retryAfter } }),
    },
    "sendMessage",
    {},
  );

describe("telegramRetryAfterMs", () => {
  it("reads parameters.retry_after seconds from a 429 GrammyError", () => {
    expect(telegramRetryAfterMs({ error: floodControl({ retryAfter: 7 }) })).toBe(7000);
  });
  it("falls back to 60s for a 429 without parameters", () => {
    expect(telegramRetryAfterMs({ error: floodControl({}) })).toBe(60_000);
  });
  it("is undefined for other errors", () => {
    expect(telegramRetryAfterMs({ error: new Error("boom") })).toBeUndefined();
    expect(telegramRetryAfterMs({ error: { error_code: 403 } })).toBeUndefined();
  });
});

describe("Telegram 429 mapping", () => {
  const strategy = (error: unknown) =>
    createTelegramStrategy({
      createBot: () =>
        ({
          api: {
            sendMessage: async () => {
              throw error;
            },
          },
        }) as unknown as TelegramBotLike,
    });
  const context = {
    user: { userId: "u1" },
    contact: "42",
    notification: { title: "t", importance: "info", type: "n" },
    strategyConfig: { botToken: "1:abc" },
    userConfig: { chatId: "42" },
    layoutConfig: undefined,
    logger: console as never,
  } as never;

  it("send returns retryAfterMs from flood control", async () => {
    const result = await strategy(floodControl({ retryAfter: 7 })).send(context);
    expect(result).toMatchObject({ ok: false, retryAfterMs: 7000 });
  });
  it("a generic failure carries no retryAfterMs", async () => {
    expect((await strategy(new Error("boom")).send(context)).retryAfterMs).toBeUndefined();
  });
});

describe("a message Telegram cannot read", () => {
  it("is sent once more as plain text", async () => {
    const sent: Array<{ text: string; parseMode?: string }> = [];
    const strategy = createTelegramStrategy({
      createBot: () => ({
        api: {
          sendMessage: async (_chatId, text, options) => {
            sent.push({ text, parseMode: options.parse_mode });
            if (options.parse_mode) {
              throw new Error("400: Bad Request: can't parse entities: Unmatched end tag at byte offset 9");
            }
            return { message_id: 5 };
          },
        },
      }),
    });
    const result = await strategy.send({
      user: { userId: "u1" },
      contact: "42",
      notification: { title: "Disk full", importance: "critical", type: "n" },
      strategyConfig: { botToken: "1:abc" },
      userConfig: { chatId: "42" },
      layoutConfig: undefined,
      logger: { debug() {}, info() {}, warn() {}, error() {} },
    });
    expect(result).toMatchObject({ ok: true, externalId: "5" });
    expect(sent).toHaveLength(2);
    expect(sent[1]?.parseMode).toBeUndefined();
    expect(sent[1]?.text).toContain("Disk full");
    expect(sent[1]?.text).not.toContain("<b>");
  });
});

describe("telegramFailure", () => {
  it("tells a person who blocked the bot from a refusal and an outage", () => {
    expect(telegramFailure({ error: { error_code: 403 } })).toBe("recipient-gone");
    expect(telegramFailure({ error: { error_code: 401 } })).toBe("permanent");
    expect(telegramFailure({ error: { error_code: 429 } })).toBe("retryable");
    expect(telegramFailure({ error: new Error("ECONNRESET") })).toBe("retryable");
  });
});
