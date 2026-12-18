import { type NotificationDigestSendContext, type NotificationPayload, type NotificationSendContext } from "@checkstack/notification-backend-api";
import { describe, it, expect, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import {
  buildSlackPayload,
  createSlackStrategy,
  slackStrategy,
  type SlackConfig,
  type SlackUserConfig,
} from "./index";

const logger: Logger = {
  info: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
};

interface ApiCall {
  url: string;
  body: Record<string, unknown>;
  authorization: string | null;
}

/** A scripted Slack Web API: answers each call from `responses` in order. */
function fakeApi({ responses }: { responses: Array<Record<string, unknown>> }) {
  const calls: ApiCall[] = [];
  const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(url),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      authorization: new Headers(init?.headers).get("authorization"),
    });
    const next = responses[calls.length - 1] ?? { ok: true };
    return new Response(JSON.stringify(next), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const botConfig: SlackConfig = { botToken: "xoxb-token", signingSecret: "sec" };
const botUser: SlackUserConfig = {
  webhookUrl: "https://hooks.slack.com/services/T/B/x",
  channelId: "C1",
};

function context({
  notification,
  strategyConfig = botConfig,
  userConfig = botUser,
}: {
  notification: Partial<NotificationPayload>;
  strategyConfig?: SlackConfig;
  userConfig?: SlackUserConfig;
}): NotificationSendContext<SlackConfig, SlackUserConfig> {
  return {
    user: { userId: "u1" },
    contact: userConfig.webhookUrl,
    notification: {
      title: "Incident reported: DB",
      body: "body",
      importance: "warning",
      type: "notification",
      ...notification,
    },
    strategyConfig,
    userConfig,
    layoutConfig: undefined,
    logger,
  };
}

describe("slack bot mode threading", () => {
  it("posts a start message via chat.postMessage and returns the thread root", async () => {
    const api = fakeApi({ responses: [{ ok: true, ts: "111.1", channel: "C1" }] });
    const strategy = createSlackStrategy({ apiFetch: api.fetchImpl });
    const result = await strategy.send(
      context({ notification: { thread: { event: "start" } } }),
    );
    expect(result).toMatchObject({
      success: true,
      externalId: "111.1",
      threadRoot: { externalId: "111.1", meta: { channel: "C1" } },
    });
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]!.url).toBe("https://slack.com/api/chat.postMessage");
    expect(api.calls[0]!.authorization).toBe("Bearer xoxb-token");
    expect(api.calls[0]!.body.channel).toBe("C1");
    expect(api.calls[0]!.body.thread_ts).toBeUndefined();
  });

  it("replies in the thread for an update and keeps the stored root", async () => {
    const api = fakeApi({ responses: [{ ok: true, ts: "222.2", channel: "C1" }] });
    const strategy = createSlackStrategy({ apiFetch: api.fetchImpl });
    const result = await strategy.send(
      context({
        notification: {
          thread: {
            event: "update",
            root: { externalId: "111.1", meta: { channel: "C9" } },
          },
        },
      }),
    );
    expect(result.success).toBe(true);
    expect(result.threadRoot).toBeUndefined();
    expect(api.calls[0]!.body).toMatchObject({ channel: "C9", thread_ts: "111.1" });
  });

  it("marks the root with a reaction on resolve, ignoring a failing reaction", async () => {
    const api = fakeApi({
      responses: [{ ok: true, ts: "333.3" }, { ok: false, error: "missing_scope" }],
    });
    const strategy = createSlackStrategy({ apiFetch: api.fetchImpl });
    const result = await strategy.send(
      context({
        notification: {
          thread: {
            event: "resolve",
            root: { externalId: "111.1", meta: { channel: "C1" } },
          },
        },
      }),
    );
    expect(result.success).toBe(true);
    expect(api.calls[1]!.url).toBe("https://slack.com/api/reactions.add");
    expect(api.calls[1]!.body).toMatchObject({
      name: "white_check_mark",
      timestamp: "111.1",
      channel: "C1",
    });
  });

  it("falls back to a new message when the root is gone and returns the new root", async () => {
    const api = fakeApi({
      responses: [
        { ok: false, error: "thread_not_found" },
        { ok: true, ts: "444.4", channel: "C1" },
      ],
    });
    const strategy = createSlackStrategy({ apiFetch: api.fetchImpl });
    const result = await strategy.send(
      context({
        notification: {
          thread: {
            event: "update",
            root: { externalId: "111.1", meta: { channel: "C1" } },
          },
        },
      }),
    );
    expect(result).toMatchObject({
      success: true,
      threadRoot: { externalId: "444.4", meta: { channel: "C1" } },
    });
    expect(api.calls).toHaveLength(2);
    expect(api.calls[1]!.body.thread_ts).toBeUndefined();
  });

  it("fails (without a fallback) on an auth error", async () => {
    const api = fakeApi({ responses: [{ ok: false, error: "invalid_auth" }] });
    const strategy = createSlackStrategy({ apiFetch: api.fetchImpl });
    const result = await strategy.send(
      context({
        notification: {
          thread: {
            event: "update",
            root: { externalId: "1.1", meta: { channel: "C1" } },
          },
        },
      }),
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain("invalid_auth");
    expect(result.error).not.toContain("xoxb");
    expect(api.calls).toHaveLength(1);
  });

  it("does not return a thread root for an unthreaded notification", async () => {
    const api = fakeApi({ responses: [{ ok: true, ts: "5.5", channel: "C1" }] });
    const strategy = createSlackStrategy({ apiFetch: api.fetchImpl });
    const result = await strategy.send(context({ notification: {} }));
    expect(result.threadRoot).toBeUndefined();
  });

  it("uses the webhook (no Web API call) without a bot token or channel id", async () => {
    const api = fakeApi({ responses: [] });
    const posted: string[] = [];
    const strategy = createSlackStrategy({
      apiFetch: api.fetchImpl,
      egress: {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: (async (url: RequestInfo | URL) => {
          posted.push(String(url));
          return new Response("ok", { status: 200 });
        }) as unknown as typeof fetch,
      },
    });
    await strategy.send(
      context({ notification: {}, strategyConfig: {}, userConfig: botUser }),
    );
    await strategy.send(
      context({
        notification: {},
        strategyConfig: botConfig,
        userConfig: { webhookUrl: botUser.webhookUrl },
      }),
    );
    expect(api.calls).toHaveLength(0);
    expect(posted).toHaveLength(2);
  });
});

describe("slack acknowledge button", () => {
  const notification: NotificationPayload = {
    title: "t",
    importance: "info",
    type: "n",
    interactive: { acknowledge: { actionId: "abc" } },
  };

  it("renders a primary Acknowledge button carrying the action id", () => {
    const payload = buildSlackPayload({ notification });
    const actions = payload.attachments[0]!.blocks.find((b) => b.type === "actions") as {
      elements: Array<Record<string, unknown>>;
    };
    expect(actions.elements).toHaveLength(1);
    expect(actions.elements[0]).toMatchObject({
      type: "button",
      action_id: "notification_acknowledge",
      value: "abc",
      style: "primary",
    });
  });

  it("puts the link and the Acknowledge button in one actions block", () => {
    const payload = buildSlackPayload({
      notification: { ...notification, action: { label: "View", url: "https://e.com" } },
    });
    const actions = payload.attachments[0]!.blocks.find((b) => b.type === "actions") as {
      elements: Array<Record<string, unknown>>;
    };
    expect(actions.elements.map((e) => e.action_id)).toEqual([
      "notification_action",
      "notification_acknowledge",
    ]);
  });

  it("omits the button when interactive rendering is off", () => {
    const payload = buildSlackPayload({ notification, interactive: false });
    expect(payload.attachments[0]!.blocks.some((b) => b.type === "actions")).toBe(false);
  });

  it("send() only renders the button when a signing secret is configured", async () => {
    const bodies: string[] = [];
    const strategy = createSlackStrategy({
      egress: {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
          bodies.push(String(init?.body));
          return new Response("ok", { status: 200 });
        }) as unknown as typeof fetch,
      },
    });
    await strategy.send(
      context({ notification, strategyConfig: {}, userConfig: { webhookUrl: botUser.webhookUrl } }),
    );
    await strategy.send(
      context({
        notification,
        strategyConfig: { signingSecret: "s" },
        userConfig: { webhookUrl: botUser.webhookUrl },
      }),
    );
    expect(bodies[0]).not.toContain("notification_acknowledge");
    expect(bodies[1]).toContain("notification_acknowledge");
  });
});

describe("slack sendDigest", () => {
  it("posts one digest message to the webhook", async () => {
    const bodies: string[] = [];
    const strategy = createSlackStrategy({
      egress: {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
          bodies.push(String(init?.body));
          return new Response("ok", { status: 200 });
        }) as unknown as typeof fetch,
      },
    });
    const ctx: NotificationDigestSendContext<SlackConfig, SlackUserConfig> = {
      user: { userId: "u1" },
      contact: botUser.webhookUrl,
      digest: {
        reason: "daily",
        items: [{ title: "A", importance: "info", type: "n" }],
        totalCount: 1,
        importance: "info",
        windowStart: "2026-01-01T00:00:00Z",
        windowEnd: "2026-01-02T00:00:00Z",
      },
      strategyConfig: {},
      userConfig: { webhookUrl: botUser.webhookUrl },
      layoutConfig: undefined,
      logger,
    };
    const result = await strategy.sendDigest!(ctx);
    expect(result.success).toBe(true);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain("Digest: 1 notification");
  });

  it("is exposed on the default strategy together with the interaction handler", () => {
    expect(typeof slackStrategy.sendDigest).toBe("function");
    expect(slackStrategy.interactions).toBeDefined();
  });
});
