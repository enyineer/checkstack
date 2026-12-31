import { describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/common";
import { createSlackStrategy, slackTargetOf, SLACK_CHANNEL_CONTACT_PREFIX } from "./index";
import { listSlackChannels, slackChannelOptions, SLACK_CHANNEL_LIST_MAX_PAGES } from "./bot-api";

const logger: Logger = {
  info: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
};

/** A scripted `conversations.list` (and `chat.postMessage`) endpoint. */
function fakeSlack({ pages }: { pages: Array<Record<string, unknown>> }) {
  const calls: Array<{ url: string; body?: Record<string, unknown> }> = [];
  const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const href = String(url);
    calls.push({
      url: href,
      ...(init?.body ? { body: JSON.parse(String(init.body)) as Record<string, unknown> } : {}),
    });
    if (href.includes("conversations.list")) {
      const listCalls = calls.filter((c) => c.url.includes("conversations.list")).length;
      return new Response(JSON.stringify(pages[listCalls - 1] ?? { ok: true, channels: [] }));
    }
    return new Response(JSON.stringify({ ok: true, ts: "1.1", channel: "C9" }));
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const channels = [
  { id: "C1", name: "payments-alerts", is_member: true },
  { id: "C2", name: "payments-dev", is_member: false, is_private: true },
  { id: "C3", name: "random", is_member: true },
  { id: "C4", name: "payments-old", is_archived: true },
];

describe("slack team destination picker", () => {
  it("offers the picker only with a bot token", () => {
    const team = createSlackStrategy().team!;
    expect(team.canList?.({ strategyConfig: {} })).toBe(false);
    expect(team.canList?.({ strategyConfig: { botToken: "xoxb-1" } })).toBe(true);
  });

  it("lists matching channels with the channel id only (no credential), members first", async () => {
    const slack = fakeSlack({ pages: [{ ok: true, channels }] });
    const team = createSlackStrategy({ apiFetch: slack.fetchImpl }).team!;
    const options = await team.list!({
      strategyConfig: { botToken: "xoxb-1" },
      query: "#pay",
      logger,
    });
    expect(options).toEqual([
      { address: { channelId: "C1" }, label: "#payments-alerts" },
      {
        address: { channelId: "C2" },
        label: "#payments-dev",
        description: "private, invite the bot to the channel first",
      },
    ]);
    expect(slack.calls[0]?.url).toContain("types=public_channel%2Cprivate_channel");
  });

  it("follows the cursor, bounded", async () => {
    const page = (n: number) => ({
      ok: true,
      channels: [{ id: `C${n}`, name: `c${n}` }],
      response_metadata: { next_cursor: `cur-${n}` },
    });
    const slack = fakeSlack({
      pages: Array.from({ length: SLACK_CHANNEL_LIST_MAX_PAGES + 5 }, (_, i) => page(i)),
    });
    const listed = await listSlackChannels({ token: "t", fetchImpl: slack.fetchImpl });
    expect(listed).toHaveLength(SLACK_CHANNEL_LIST_MAX_PAGES);
    expect(slack.calls[1]?.url).toContain("cursor=cur-0");
  });

  it("a Slack error is thrown (the platform reports an empty picker)", async () => {
    const slack = fakeSlack({ pages: [{ ok: false, error: "missing_scope" }] });
    await expect(listSlackChannels({ token: "t", fetchImpl: slack.fetchImpl })).rejects.toThrow(
      /missing_scope/,
    );
  });

  it("an empty query lists everything (capped)", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: `C${i}`, name: `c${i}` }));
    expect(slackChannelOptions({ channels: many, query: "" })).toHaveLength(50);
  });
});

describe("slack team channel addressed by channel only", () => {
  const team = createSlackStrategy().team!;

  it("accepts a channel without a webhook, and rejects an empty address", () => {
    expect(team.address.safeValidate({ channelId: "C1" }).success).toBe(true);
    expect(team.address.safeValidate({}).success).toBe(false);
  });

  it("hands send() the channel as the contact", () => {
    expect(team.toRecipient({ address: { channelId: "C1" } })).toEqual({
      contact: `${SLACK_CHANNEL_CONTACT_PREFIX}C1`,
      userConfig: undefined,
    });
    expect(
      slackTargetOf({
        contact: `${SLACK_CHANNEL_CONTACT_PREFIX}C1`,
        userConfig: undefined,
        strategyConfig: { botToken: "xoxb-1" },
      }),
    ).toEqual({ kind: "bot", channelId: "C1", token: "xoxb-1" });
  });

  it("a personal webhook always wins over the contact prefix", () => {
    expect(
      slackTargetOf({
        contact: `${SLACK_CHANNEL_CONTACT_PREFIX}C1`,
        userConfig: { webhookUrl: "https://hooks.slack.com/x" },
        strategyConfig: { botToken: "xoxb-1" },
      }),
    ).toEqual({ kind: "webhook", webhookUrl: "https://hooks.slack.com/x" });
  });

  it("with a webhook and a channel, alerts and digests reach the same place", async () => {
    const digest = {
      reason: "daily" as const,
      items: [{ title: "Slow", importance: "warning" as const, type: "notification" }],
      totalCount: 1,
      importance: "warning" as const,
      windowStart: new Date(0).toISOString(),
      windowEnd: new Date(0).toISOString(),
    };
    for (const botToken of ["xoxb-1", undefined]) {
      const slack = fakeSlack({ pages: [] });
      const webhooks: string[] = [];
      const strategy = createSlackStrategy({
        apiFetch: slack.fetchImpl,
        egress: {
          lookupFn: async () => [{ address: "203.0.113.10", family: 4 }],
          fetchImpl: (async (url: string) => {
            webhooks.push(String(url));
            return new Response("ok");
          }) as unknown as typeof fetch,
        },
      });
      const base = {
        user: { userId: "team:t1" },
        contact: "https://hooks.slack.com/old",
        userConfig: { webhookUrl: "https://hooks.slack.com/old", channelId: "CNEW" },
        strategyConfig: { botToken },
        layoutConfig: undefined,
        logger,
      };
      await strategy.send({
        ...base,
        notification: { title: "Down", importance: "critical", type: "notification" },
      });
      await strategy.sendDigest!({ ...base, digest });
      expect(slack.calls.map((call) => call.body?.channel)).toEqual(botToken ? ["CNEW", "CNEW"] : []);
      expect(webhooks).toHaveLength(botToken ? 0 : 2);
    }
  });

  it("posts through the bot, and fails clearly without the bot token", async () => {
    const slack = fakeSlack({ pages: [] });
    const strategy = createSlackStrategy({ apiFetch: slack.fetchImpl });
    const base = {
      user: { userId: "team:t1" },
      contact: `${SLACK_CHANNEL_CONTACT_PREFIX}C9`,
      notification: { title: "Down", body: "b", importance: "critical" as const, type: "notification" as const },
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    };
    const sent = await strategy.send({ ...base, strategyConfig: { botToken: "xoxb-1" } });
    expect(sent.ok).toBe(true);
    expect(slack.calls[0]?.body?.channel).toBe("C9");
    const failed = await strategy.send({ ...base, strategyConfig: {} });
    expect(failed).toEqual({
      ok: false,
      failure: "permanent",
      error: "This Slack channel needs the bot token in the Slack settings (or a webhook URL)",
    });
  });

  it("digests go through the bot too", async () => {
    const slack = fakeSlack({ pages: [] });
    const strategy = createSlackStrategy({ apiFetch: slack.fetchImpl });
    const result = await strategy.sendDigest!({
      user: { userId: "team:t1" },
      contact: `${SLACK_CHANNEL_CONTACT_PREFIX}C9`,
      digest: {
        reason: "daily",
        items: [{ title: "Slow", importance: "warning", type: "notification" }],
        totalCount: 1,
        importance: "warning",
        windowStart: new Date(0).toISOString(),
        windowEnd: new Date(0).toISOString(),
      },
      strategyConfig: { botToken: "xoxb-1" },
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    expect(result.ok).toBe(true);
    expect(slack.calls[0]?.url).toContain("chat.postMessage");
    expect(slack.calls[0]?.body?.channel).toBe("C9");
  });
});
