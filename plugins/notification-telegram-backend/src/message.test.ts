import { type NotificationPayload, type NotificationSendContext } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/common";
import {
  buildTelegramMessage,
  isTelegramReachableUrl,
  markdownToTelegramHtml,
  TELEGRAM_MAX_MESSAGE_LENGTH,
  nestTags,
  telegramPlainText,
} from "./message";
import { createTelegramStrategy, type TelegramBotLike } from "./index";

const NOW = new Date("2026-05-01T10:00:00.000Z");

const payload = (overrides: Partial<NotificationPayload> = {}): NotificationPayload => ({
  title: "Test Alert",
  importance: "info",
  type: "notification",
  ...overrides,
});

describe("markdownToTelegramHtml", () => {
  it("converts the supported markdown subset", () => {
    expect(
      markdownToTelegramHtml({
        markdown:
          "# Heading\n**bold** and *it* and ~~gone~~ and `code`\n- one\n- two\n[docs](https://a.test/x?a=1&b=2)",
      }),
    ).toBe(
      '<b>Heading</b>\n<b>bold</b> and <i>it</i> and <s>gone</s> and <code>code</code>\n• one\n• two\n<a href="https://a.test/x?a=1&amp;b=2">docs</a>',
    );
  });

  it("escapes HTML in text so no tag can be injected", () => {
    const out = markdownToTelegramHtml({
      markdown: '<script>alert(1)</script> <a href="x">y</a> & "q"',
    });
    expect(out).not.toContain("<script>");
    expect(out).not.toContain('<a href="x">');
    expect(out).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt; &lt;a href=&quot;x&quot;&gt;y&lt;/a&gt; &amp; &quot;q&quot;",
    );
  });

  it("keeps code verbatim and does not apply emphasis inside it", () => {
    expect(
      markdownToTelegramHtml({ markdown: "run `a_b_c **x**` now\n```\n<b>*raw*</b>\n```" }),
    ).toBe("run <code>a_b_c **x**</code> now\n<pre>&lt;b&gt;*raw*&lt;/b&gt;</pre>");
  });

  it("reduces non-web links to their label", () => {
    expect(
      markdownToTelegramHtml({ markdown: "[bad](javascript:alert(1)) [int](checkstack:x/1)" }),
    ).toBe("bad int");
  });

  it("cannot be tricked by the internal stash markers in the input", () => {
    const out = markdownToTelegramHtml({ markdown: "0 `x`" });
    expect(out).toBe("0 <code>x</code>");
  });
});

describe("isTelegramReachableUrl", () => {
  it("rejects local and private hosts and accepts public ones", () => {
    expect(isTelegramReachableUrl({ url: "https://status.example.com/i/1" })).toBe(true);
    for (const url of [
      "http://localhost:5173/x",
      "http://127.0.0.1/x",
      "http://10.1.2.3/x",
      "http://192.168.1.2/x",
      "http://172.20.0.1/x",
      "http://checkstack.local/x",
      "not a url",
    ]) {
      expect(isTelegramReachableUrl({ url })).toBe(false);
    }
  });
});

describe("buildTelegramMessage", () => {
  it("renders the full structured message (snapshot)", () => {
    const message = buildTelegramMessage({
      notification: payload({
        title: "Incident opened: Checkout",
        body: "Checkout is **down**.",
        importance: "critical",
        action: { label: "View incident", url: "https://app.test/incidents/1" },
        subjects: [
          {
            kind: "catalog.system",
            id: "s1",
            name: "Checkout API",
            url: "https://app.test/systems/s1",
            status: "unhealthy",
          },
        ],
        fields: [
          { name: "Status", value: "Investigating" },
          { name: "Duration", value: "12 min" },
        ],
        source: "Incidents",
        timestamp: "2026-05-01T09:48:00.000Z",
      }),
      now: NOW,
    });
    expect(message).toEqual({
      text: [
        "🚨 <b>Incident opened: Checkout</b>",
        "Checkout is <b>down</b>.",
        "<b>Status:</b> Investigating\n<b>Duration:</b> 12 min",
        '<b>Affected</b>\n🔴 <a href="https://app.test/systems/s1">Checkout API</a>',
        "<i>Critical · Incidents · 2026-05-01 09:48 UTC</i>",
      ].join("\n\n"),
      replyMarkup: {
        inline_keyboard: [[{ text: "View incident", url: "https://app.test/incidents/1" }]],
      },
      linkPreviewOptions: { is_disabled: true },
      disableNotification: false,
    });
  });

  it("escapes markup in titles, fields and subject names", () => {
    const { text } = buildTelegramMessage({
      notification: payload({
        title: "<b>x</b> **y** [z](http://e.test)",
        fields: [{ name: "<i>n</i>", value: "<u>v</u>" }],
        subjects: [{ kind: "catalog.system", id: "1", name: "<script>" }],
      }),
      now: NOW,
    });
    expect(text).toContain("<b>&lt;b&gt;x&lt;/b&gt; **y** [z](http://e.test)</b>");
    expect(text).not.toContain("<script>");
    expect(text).not.toContain("<u>v</u>");
  });

  it("keeps an unreachable (localhost) link as visible text instead of a button", () => {
    const message = buildTelegramMessage({
      notification: payload({ action: { label: "Open", url: "http://localhost:5173/i/1" } }),
      now: NOW,
    });
    expect(message.replyMarkup).toBeUndefined();
    expect(message.text).toContain("📎 Open: http://localhost:5173/i/1");
  });

  it("drops a javascript: link entirely", () => {
    const message = buildTelegramMessage({
      notification: payload({ action: { label: "Open", url: "javascript:alert(1)" } }),
      now: NOW,
    });
    expect(message.replyMarkup).toBeUndefined();
    expect(message.text).not.toContain("javascript:");
  });

  it("uses the image as the (only) link preview and otherwise disables previews", () => {
    expect(
      buildTelegramMessage({
        notification: payload({ imageUrl: "https://app.test/chart.png" }),
        now: NOW,
      }).linkPreviewOptions,
    ).toEqual({
      url: "https://app.test/chart.png",
      prefer_large_media: true,
      show_above_text: false,
    });
  });

  it("stays within 4096 characters and keeps tags balanced for a huge body", () => {
    const message = buildTelegramMessage({
      notification: payload({
        title: "T".repeat(2000),
        body: `**${"word ".repeat(5000)}**\n\n- ${"item ".repeat(2000)}`,
        fields: Array.from({ length: 10 }, (_, i) => ({ name: `f${i}`, value: "v".repeat(2000) })),
        subjects: Array.from({ length: 300 }, (_, i) => ({
          kind: "catalog.system",
          id: String(i),
          name: `System ${i}`,
          url: `https://app.test/systems/${i}`,
        })),
      }),
      now: NOW,
    });
    expect(message.text.length).toBeLessThanOrEqual(TELEGRAM_MAX_MESSAGE_LENGTH);
    const opens = (message.text.match(/<b>/g) ?? []).length;
    const closes = (message.text.match(/<\/b>/g) ?? []).length;
    expect(opens).toBe(closes);
    expect(message.text).toMatch(/\+\d+ more/);
  });
});

describe("buildTelegramMessage worst cases", () => {
  it("falls back to title + footer when even the structure overflows", () => {
    const message = buildTelegramMessage({
      notification: payload({
        title: "&".repeat(300),
        action: { label: "L", url: `http://localhost/${"x".repeat(5000)}` },
      }),
      now: NOW,
    });
    expect(message.text.length).toBeLessThanOrEqual(TELEGRAM_MAX_MESSAGE_LENGTH);
    expect(message.text).toContain("<i>Info · ");
  });
});

describe("Telegram strategy send", () => {
  const logger: Logger = { info() {}, error() {}, warn() {}, debug() {} };
  const context = (
    overrides: Partial<NotificationSendContext<{ botToken: string }, { chatId: string }>> = {},
  ): NotificationSendContext<{ botToken: string }, { chatId: string }> => ({
    user: { userId: "u" },
    contact: "42",
    notification: payload({ importance: "warning", action: { label: "Open", url: "https://app.test/x" } }),
    strategyConfig: { botToken: "123:abc" },
    userConfig: { chatId: "42" },
    layoutConfig: undefined,
    logger,
    ...overrides,
  });

  it("sends HTML with a link button and disabled previews through the bot (no network)", async () => {
    const calls: Array<{ chatId: string; text: string; options: Record<string, unknown> }> = [];
    const bot: TelegramBotLike = {
      api: {
        sendMessage: async (chatId, text, options) => {
          calls.push({ chatId, text, options });
          return { message_id: 7 };
        },
      },
    };
    const strategy = createTelegramStrategy({ createBot: () => bot });
    const result = await strategy.send(context());
    expect(result).toEqual({ ok: true, externalId: "7" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.chatId).toBe("42");
    expect(calls[0]!.options.parse_mode).toBe("HTML");
    expect(calls[0]!.options.link_preview_options).toEqual({ is_disabled: true });
    expect(calls[0]!.options.disable_notification).toBe(false);
    expect(calls[0]!.options.reply_markup).toEqual({
      inline_keyboard: [[{ text: "Open", url: "https://app.test/x" }]],
    });
  });

  it("reports a bot failure without throwing", async () => {
    const strategy = createTelegramStrategy({
      createBot: () => ({
        api: {
          sendMessage: async () => {
            throw new Error("Bad Request: chat not found");
          },
        },
      }),
    });
    const result = await strategy.send(context());
    expect(result.ok).toBe(false);
    expect(result.error).toContain("chat not found");
  });

  it("fails fast without a token or chat id", async () => {
    const strategy = createTelegramStrategy({ createBot: () => { throw new Error("must not be called"); } });
    expect((await strategy.send(context({ strategyConfig: { botToken: "" } }))).ok).toBe(false);
    expect((await strategy.send(context({ userConfig: undefined }))).ok).toBe(false);
  });
});

describe("tag nesting", () => {
  /** Whether every closing tag closes the innermost open one. */
  const isNested = (html: string): boolean => {
    const open: string[] = [];
    for (const [, slash, name] of html.matchAll(/<(\/?)([a-z]+)[^<>]*>/g)) {
      if (slash === "") open.push(name);
      else if (open.pop() !== name) return false;
    }
    return open.length === 0;
  };

  it("keeps overlapping emphasis as properly nested tags", () => {
    const html = markdownToTelegramHtml({ markdown: "**bold *both** italic*" });
    expect(html).toBe("<b>bold <i>both</i></b><i> italic</i>");
  });

  it("reopens a link with its address", () => {
    expect(nestTags({ html: '<b>x <a href="https://e.test">y</b> z</a>' })).toBe(
      '<b>x <a href="https://e.test">y</a></b><a href="https://e.test"> z</a>',
    );
    expect(nestTags({ html: "a</b> <i>c" })).toBe("a <i>c</i>");
  });

  it("nests whatever mix of markers a body has", () => {
    const parts = ["**", "__", "~~", "*", "_", "`", "a", " ", "\n", "# ", "[l](https://e.test)", "- "];
    let state = 7;
    const next = (): number => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state >>> 8;
    };
    for (let n = 0; n < 5000; n++) {
      const markdown = Array.from({ length: next() % 16 }, () => parts[next() % parts.length]).join("");
      const html = markdownToTelegramHtml({ markdown });
      expect({ markdown, html, nested: isNested(html) }).toEqual({ markdown, html, nested: true });
    }
  });

  it("plain text drops the tags and keeps the words", () => {
    expect(telegramPlainText({ html: '<b>a &lt;b&gt;</b> <a href="https://e.test?a=1&amp;b=2">c</a> &amp;lt;' })).toBe(
      "a <b> c &lt;",
    );
  });
});
