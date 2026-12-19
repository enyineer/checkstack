/**
 * Contract tests: the Telegram strategy, driven through the REAL grammY client,
 * against an in-process stub of the Telegram Bot API.
 *
 * The strategy's `createBot` seam lets tests build the same grammY `Bot` it uses
 * in production but with `apiRoot` pointing at the stub, so the wire format
 * (`POST /bot<token>/<method>` with a JSON body, `{ok, result}` / `{ok:false,
 * error_code, description}` envelopes) is grammY's own.
 */
import { type NotificationPayload } from "@checkstack/notification-backend-api";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { Bot } from "grammy";
import {
  createMockLogger,
  describeItInProcess,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";

import { createTelegramStrategy, type TelegramBotLike } from "./index";

const logger = createMockLogger() as Logger;
const TOKEN = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ok = (messageId: number) =>
  json({ ok: true, result: { message_id: messageId, date: 1_700_000_000, chat: { id: 42, type: "private" } } });

const notification: NotificationPayload = {
  title: "Checkout <down> & out",
  body: "p95 above **5s**",
  importance: "critical",
  type: "healthcheck.alert",
  action: { label: "Open incident", url: "https://checkstack.example.test/incidents/1" },
  subjects: [{ kind: "catalog.system", id: "s1", name: "Checkout", url: "https://checkstack.example.test/s/1" }],
  fields: [{ name: "Region", value: "eu" }],
  source: "Incidents",
};

describeItInProcess("notification-telegram: Telegram Bot API contract (stub)", () => {
  let stub: TestHttpServer;
  let strategy: ReturnType<typeof createTelegramStrategy>;

  beforeAll(() => {
    stub = startTestHttpServer();
    strategy = createTelegramStrategy({
      createBot: (token) => new Bot(token, { client: { apiRoot: stub.url } }) as unknown as TelegramBotLike,
    });
  });
  afterAll(async () => {
    await stub.stop();
  });
  afterEach(() => {
    stub.clear();
    stub.setHandler(() => ok(1));
  });

  const send = ({
    override = {},
    chatId = "42",
    botToken = TOKEN,
  }: { override?: Partial<NotificationPayload>; chatId?: string; botToken?: string } = {}) =>
    strategy.send({
      user: { userId: "u1" },
      contact: chatId,
      notification: { ...notification, ...override },
      strategyConfig: { botToken } as never,
      userConfig: { chatId },
      layoutConfig: undefined,
      logger,
    });

  type SendBody = {
    chat_id: string | number;
    text: string;
    parse_mode: string;
    disable_notification: boolean;
    reply_markup?: { inline_keyboard: Array<Array<{ text: string; url?: string; callback_data?: string }>> };
    link_preview_options?: { is_disabled?: boolean };
    reply_parameters?: { message_id: number; allow_sending_without_reply: boolean };
  };

  it("calls sendMessage with HTML parse mode, escaped text, a link button and previews off", async () => {
    stub.setHandler(() => ok(77));
    const result = await send();
    expect(result).toEqual({ success: true, externalId: "77" });
    const req = stub.requests[0]!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe(`/bot${TOKEN}/sendMessage`);
    expect(req.headers["content-type"]).toContain("application/json");
    const body = req.json as SendBody;
    expect(String(body.chat_id)).toBe("42");
    expect(body.parse_mode).toBe("HTML");
    expect(body.text).toContain("<b>");
    expect(body.text).toContain("Checkout &lt;down&gt; &amp; out");
    expect(body.text).not.toContain("<down>");
    expect(body.text).toContain("Region");
    expect(body.text.length).toBeLessThanOrEqual(4096);
    expect(body.reply_markup?.inline_keyboard[0]).toEqual([
      { text: "Open incident", url: "https://checkstack.example.test/incidents/1" },
    ]);
    expect(body.link_preview_options?.is_disabled).toBe(true);
  });

  it("pings for critical and warning notifications and sends info silently", async () => {
    await send({ override: { importance: "critical" } });
    await send({ override: { importance: "info" } });
    const flags = stub.requests.map((r) => (r.json as SendBody).disable_notification);
    expect(flags).toEqual([false, true]);
  });

  it("starts a thread root on `start` and replies to it on `update` with reply_parameters", async () => {
    stub.setHandler(() => ok(100));
    const start = await send({ override: { thread: { event: "start", key: "inc.1" } } });
    expect(start.threadRoot).toEqual({ externalId: "100" });

    stub.clear();
    stub.setHandler(() => ok(101));
    const update = await send({ override: { thread: { event: "update", key: "inc.1", root: start.threadRoot } } });
    expect(update).toEqual({ success: true, externalId: "101" });
    expect((stub.requests[0]!.json as SendBody).reply_parameters).toEqual({
      message_id: 100,
      allow_sending_without_reply: true,
    });
  });

  it("removes the root's buttons with editMessageReplyMarkup on resolve", async () => {
    stub.setHandler((request) =>
      request.url.endsWith("/editMessageReplyMarkup") ? json({ ok: true, result: true }) : ok(102),
    );
    await send({ override: { thread: { event: "resolve", key: "inc.1", root: { externalId: "100" } } } });
    expect(stub.requests.map((r) => r.path.split("/").pop())).toEqual(["sendMessage", "editMessageReplyMarkup"]);
    expect(stub.requests[1]!.json).toMatchObject({ chat_id: "42", message_id: 100, reply_markup: { inline_keyboard: [] } });
  });

  it("falls back to a fresh message that becomes the new root when the replied-to message is gone", async () => {
    let calls = 0;
    stub.setHandler(() => {
      calls += 1;
      return calls === 1
        ? json({ ok: false, error_code: 400, description: "Bad Request: message to be replied not found" }, 400)
        : ok(200);
    });
    const result = await send({ override: { thread: { event: "update", key: "k", root: { externalId: "5" } } } });
    expect(result).toEqual({ success: true, externalId: "200", threadRoot: { externalId: "200" } });
    expect((stub.requests[0]!.json as SendBody).reply_parameters?.message_id).toBe(5);
    expect((stub.requests[1]!.json as SendBody).reply_parameters).toBeUndefined();
  });

  it("surfaces Telegram's error description (403 bot blocked / 400 chat not found)", async () => {
    stub.setHandler(() => json({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }, 403));
    const blocked = await send();
    expect(blocked.success).toBe(false);
    expect(blocked.error).toContain("Failed to send Telegram message");
    expect(blocked.error).toContain("Forbidden: bot was blocked by the user");

    stub.setHandler(() => json({ ok: false, error_code: 400, description: "Bad Request: chat not found" }, 400));
    expect((await send()).error).toContain("chat not found");
  });

  it("surfaces a 401 for an invalid bot token", async () => {
    stub.setHandler(() => json({ ok: false, error_code: 401, description: "Unauthorized" }, 401));
    const result = await send({ botToken: "000:wrong" });
    expect(result.success).toBe(false);
    expect(result.error).toContain("Unauthorized");
    expect(stub.requests[0]!.path).toBe("/bot000:wrong/sendMessage");
  });

  it("reports 429 flood control with Telegram's retry_after as retryAfterMs", async () => {
    stub.setHandler(() =>
      json(
        { ok: false, error_code: 429, description: "Too Many Requests: retry after 7", parameters: { retry_after: 7 } },
        429,
      ),
    );
    const result = await send();
    expect(result.success).toBe(false);
    expect(result.error).toContain("retry after 7");
    expect(result.retryAfterMs).toBe(7000);
  });

  it("sends a digest as one message", async () => {
    const result = await strategy.sendDigest!({
      user: { userId: "u1" },
      contact: "42",
      digest: {
        reason: "hourly",
        totalCount: 2,
        importance: "warning",
        windowStart: "2026-12-16T09:00:00.000Z",
        windowEnd: "2026-12-16T10:00:00.000Z",
        items: [
          { title: "First held", importance: "warning", type: "t" },
          { title: "Second held", importance: "info", type: "t" },
        ],
      },
      strategyConfig: { botToken: TOKEN } as never,
      userConfig: { chatId: "42" },
      layoutConfig: undefined,
      logger,
    });
    expect(result.success).toBe(true);
    expect(stub.requests).toHaveLength(1);
    const body = stub.requests[0]!.json as SendBody;
    expect(body.text).toContain("First held");
    expect(body.text).toContain("Second held");
  });

  it("does not call Telegram without a bot token or chat id", async () => {
    expect((await send({ botToken: "" })).error).toBe("Telegram bot token not configured");
    const noChat = await strategy.send({
      user: { userId: "u1" },
      contact: "",
      notification,
      strategyConfig: { botToken: TOKEN } as never,
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    expect(noChat.error).toBe("User has not configured their Telegram chat ID");
    expect(stub.requests).toHaveLength(0);
  });
});
