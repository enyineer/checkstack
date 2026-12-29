import { describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/common";
import {
  createDiscordStrategy,
  discordChannelOptions,
  discordTargetOf,
  DISCORD_CHANNEL_CONTACT_PREFIX,
} from "./index";

const logger: Logger = {
  info: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
};

const GUILD = "123456789012345678";
const CHANNEL = "223456789012345678";

/** A scripted Discord bot API. */
function fakeDiscord({ channels = [] as unknown[] } = {}) {
  const calls: Array<{ url: string; method: string; auth: string | null; body?: unknown }> = [];
  const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const href = String(url);
    calls.push({
      url: href,
      method: init?.method ?? "GET",
      auth: new Headers(init?.headers).get("authorization"),
      ...(init?.body ? { body: JSON.parse(String(init.body)) as unknown } : {}),
    });
    if (href.endsWith("/channels") && (init?.method ?? "GET") === "GET") {
      return new Response(JSON.stringify(channels));
    }
    return new Response(JSON.stringify({ id: "333456789012345678", channel_id: CHANNEL }));
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe("discord team destination picker", () => {
  it("offers the picker only with a bot token and a server id", () => {
    const team = createDiscordStrategy().team!;
    expect(team.canList?.({ strategyConfig: {} })).toBe(false);
    expect(team.canList?.({ strategyConfig: { botToken: "b" } })).toBe(false);
    expect(team.canList?.({ strategyConfig: { botToken: "b", guildId: GUILD } })).toBe(true);
  });

  it("lists the server's text and announcement channels, channel id only", async () => {
    const api = fakeDiscord({
      channels: [
        { id: "1", name: "payments-alerts", type: 0 },
        { id: "2", name: "payments-voice", type: 2 },
        { id: "3", name: "payments-news", type: 5 },
        { id: "4", name: "general", type: 0 },
      ],
    });
    const team = createDiscordStrategy({ apiFetch: api.fetchImpl }).team!;
    const options = await team.list!({
      strategyConfig: { botToken: "tok", guildId: GUILD },
      query: "pay",
      logger,
    });
    expect(options).toEqual([
      { address: { channelId: "1" }, label: "#payments-alerts" },
      { address: { channelId: "3" }, label: "#payments-news" },
    ]);
    expect(api.calls[0]?.url).toBe(`https://discord.com/api/v10/guilds/${GUILD}/channels`);
    expect(api.calls[0]?.auth).toBe("Bot tok");
  });

  it("caps the options", () => {
    const many = Array.from({ length: 70 }, (_, i) => ({ id: String(i), name: `c${i}`, type: 0 }));
    expect(discordChannelOptions({ channels: many, query: "" })).toHaveLength(50);
  });
});

describe("discord team channel addressed by channel only", () => {
  const team = createDiscordStrategy().team!;

  it("accepts a channel without a webhook, and rejects an empty address", () => {
    expect(team.address.safeValidate({ channelId: CHANNEL }).success).toBe(true);
    expect(team.address.safeValidate({ channelId: "abc" }).success).toBe(false);
    expect(team.address.safeValidate({}).success).toBe(false);
  });

  it("targets the bot with a token, a clear error without, and a webhook first", () => {
    const contact = `${DISCORD_CHANNEL_CONTACT_PREFIX}${CHANNEL}`;
    expect(team.toRecipient({ address: { channelId: CHANNEL } }).contact).toBe(contact);
    expect(
      discordTargetOf({ contact, userConfig: undefined, strategyConfig: { botToken: "t" } }),
    ).toEqual({ kind: "bot", channelId: CHANNEL, token: "t" });
    expect(discordTargetOf({ contact, userConfig: undefined, strategyConfig: {} }).kind).toBe("none");
    expect(
      discordTargetOf({
        contact,
        userConfig: { webhookUrl: "https://discord.com/api/webhooks/1/x" },
        strategyConfig: { botToken: "t" },
      }).kind,
    ).toBe("webhook");
  });

  it("posts and resolves through the bot API", async () => {
    const api = fakeDiscord();
    const strategy = createDiscordStrategy({ apiFetch: api.fetchImpl });
    const base = {
      user: { userId: "team:t1" },
      contact: `${DISCORD_CHANNEL_CONTACT_PREFIX}${CHANNEL}`,
      userConfig: undefined,
      layoutConfig: undefined,
      strategyConfig: { botToken: "tok" },
      logger,
    };
    const started = await strategy.send({
      ...base,
      notification: {
        title: "Down",
        body: "b",
        importance: "critical",
        type: "notification",
        thread: { key: "k", event: "start" },
      },
    });
    expect(started.ok).toBe(true);
    expect(api.calls[0]).toMatchObject({
      url: `https://discord.com/api/v10/channels/${CHANNEL}/messages`,
      method: "POST",
      auth: "Bot tok",
    });
    const root = started.threadRoot!;
    await strategy.send({
      ...base,
      notification: {
        title: "Up",
        body: "b",
        importance: "info",
        type: "notification",
        thread: { key: "k", event: "resolve", root },
      },
    });
    expect(api.calls[1]).toMatchObject({
      url: `https://discord.com/api/v10/channels/${CHANNEL}/messages/${root.externalId}`,
      method: "PATCH",
      auth: "Bot tok",
    });
  });

  it("a channel-only team without the bot token fails clearly", async () => {
    const result = await createDiscordStrategy().send({
      user: { userId: "team:t1" },
      contact: `${DISCORD_CHANNEL_CONTACT_PREFIX}${CHANNEL}`,
      userConfig: undefined,
      layoutConfig: undefined,
      strategyConfig: {},
      logger,
      notification: { title: "Down", body: "b", importance: "critical", type: "notification" },
    });
    expect(result).toEqual({
      ok: false,
      failure: "permanent",
      error: "This Discord channel needs the bot token in the Discord settings (or a webhook URL)",
    });
  });

  it("a webhook host that does not resolve is tried again, and only the host is logged", async () => {
    const warnings: string[] = [];
    const strategy = createDiscordStrategy({
      egress: { lookupFn: () => Promise.reject(new Error("EAI_AGAIN")) },
    });
    const webhookUrl = "https://discord.com/api/webhooks/123/secret-token";
    const result = await strategy.send({
      user: { userId: "u1" },
      contact: webhookUrl,
      userConfig: { webhookUrl },
      layoutConfig: undefined,
      strategyConfig: {},
      logger: { ...logger, warn: (message: string) => warnings.push(message) },
      notification: { title: "Down", body: "b", importance: "critical", type: "notification" },
    });
    expect(result).toMatchObject({ ok: false, failure: "retryable" });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("discord.com");
    expect(warnings[0]).not.toContain("secret-token");
  });
});
