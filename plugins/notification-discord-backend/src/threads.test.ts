import { type NotificationPayload, type NotificationSendContext } from "@checkstack/notification-backend-api";
import { describe, it, expect, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import {
  buildDiscordMessage,
  createDiscordStrategy,
  type DiscordConfig,
  type DiscordUserConfig,
} from "./index";

const logger: Logger = {
  info: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
};

const WEBHOOK = "https://hooks.example.com/api/webhooks/1234567890/tok-en_1";

interface Call {
  url: string;
  method: string;
  body: Record<string, unknown>;
}

/** Scripted Discord: each request gets the next scripted `{status, json}`. */
function scripted({ responses }: { responses: Array<{ status: number; json?: unknown }> }) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? "GET",
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
    });
    const next = responses[calls.length - 1] ?? { status: 204 };
    return new Response(next.json === undefined ? null : JSON.stringify(next.json), {
      status: next.status,
    });
  }) as unknown as typeof fetch;
  const strategy = createDiscordStrategy({
    egress: {
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      fetchImpl,
    },
  });
  return { calls, strategy };
}

function ctx({
  notification,
  strategyConfig = {},
}: {
  notification: Partial<NotificationPayload>;
  strategyConfig?: DiscordConfig;
}): NotificationSendContext<DiscordConfig, DiscordUserConfig> {
  return {
    user: { userId: "u1" },
    contact: WEBHOOK,
    notification: {
      title: "Incident reported: DB",
      body: "body",
      importance: "warning",
      type: "notification",
      ...notification,
    },
    strategyConfig,
    userConfig: { webhookUrl: WEBHOOK },
    layoutConfig: undefined,
    logger,
  };
}

const root = {
  externalId: "555",
  meta: { channelId: "777", guildId: "888", title: "Incident reported: DB" },
};

describe("discord threading", () => {
  it("always posts with wait=true and returns the root for a start message", async () => {
    const { calls, strategy } = scripted({
      responses: [{ status: 200, json: { id: "555", channel_id: "777", guild_id: "888" } }],
    });
    const result = await strategy.send(ctx({ notification: { thread: { event: "start" } } }));
    expect(new URL(calls[0]!.url).searchParams.get("wait")).toBe("true");
    expect(result).toMatchObject({
      success: true,
      externalId: "555",
      threadRoot: {
        externalId: "555",
        meta: { channelId: "777", guildId: "888", title: "Incident reported: DB" },
      },
    });
  });

  it("returns no root for an unthreaded notification", async () => {
    const { strategy } = scripted({ responses: [{ status: 200, json: { id: "1", channel_id: "2" } }] });
    const result = await strategy.send(ctx({ notification: {} }));
    expect(result.success).toBe(true);
    expect(result.threadRoot).toBeUndefined();
  });

  it("posts an update that links back to the root via a jump link", async () => {
    const { calls, strategy } = scripted({ responses: [{ status: 200, json: { id: "556" } }] });
    const result = await strategy.send(
      ctx({ notification: { thread: { event: "update", root } } }),
    );
    expect(result.success).toBe(true);
    expect(result.threadRoot).toBeUndefined();
    expect(calls).toHaveLength(1);
    const embeds = calls[0]!.body.embeds as Array<{ description: string }>;
    expect(embeds[0]!.description).toContain(
      "[Incident reported: DB](https://discord.com/channels/888/777/555)",
    );
  });

  it("references the root by title when the guild is unknown", async () => {
    const { calls, strategy } = scripted({ responses: [{ status: 204 }] });
    await strategy.send(
      ctx({
        notification: {
          thread: { event: "update", root: { externalId: "555", meta: { title: "Root" } } },
        },
      }),
    );
    const embeds = calls[0]!.body.embeds as Array<{ description: string }>;
    expect(embeds[0]!.description).toContain("↩ Update to **Root**");
  });

  it("edits the root on resolve (marker, buttons removed) and posts the resolution", async () => {
    const { calls, strategy } = scripted({
      responses: [{ status: 200, json: {} }, { status: 200, json: { id: "557" } }],
    });
    const result = await strategy.send(
      ctx({ notification: { thread: { event: "resolve", root } } }),
    );
    expect(result.success).toBe(true);
    expect(result.threadRoot).toBeUndefined();
    expect(calls[0]!.method).toBe("PATCH");
    expect(calls[0]!.url).toBe(
      "https://hooks.example.com/api/webhooks/1234567890/tok-en_1/messages/555",
    );
    expect(calls[0]!.body.components).toEqual([]);
    expect(String(calls[0]!.body.content)).toContain("Resolved");
    expect(calls[1]!.method).toBe("POST");
  });

  it("falls back to a fresh root when the original was deleted (404)", async () => {
    const { calls, strategy } = scripted({
      responses: [
        { status: 404, json: { message: "Unknown Message" } },
        { status: 200, json: { id: "600", channel_id: "777" } },
      ],
    });
    const result = await strategy.send(
      ctx({ notification: { thread: { event: "resolve", root } } }),
    );
    expect(calls).toHaveLength(2);
    expect(result).toMatchObject({
      success: true,
      threadRoot: { externalId: "600", meta: { channelId: "777" } },
    });
    const embeds = calls[1]!.body.embeds as Array<{ description?: string }>;
    expect(embeds[0]!.description ?? "").not.toContain("Update to");
  });

  it("still posts the resolution when the edit fails for another reason", async () => {
    const { calls, strategy } = scripted({
      responses: [{ status: 500 }, { status: 200, json: { id: "601" } }],
    });
    const result = await strategy.send(
      ctx({ notification: { thread: { event: "resolve", root } } }),
    );
    expect(result.success).toBe(true);
    expect(calls).toHaveLength(2);
  });
});

describe("discord acknowledge button", () => {
  const notification: NotificationPayload = {
    title: "t",
    importance: "info",
    type: "n",
    interactive: { acknowledge: { actionId: "abc-123" } },
  };

  it("adds an action row with a primary button carrying ack:<actionId>", () => {
    const message = buildDiscordMessage({ notification });
    expect(message.components).toEqual([
      {
        type: 1,
        components: [
          { type: 2, style: 1, label: "Acknowledge", custom_id: "ack:abc-123" },
        ],
      },
    ]);
  });

  it("adds no components without an acknowledge or when interactive is off", () => {
    expect(
      buildDiscordMessage({ notification: { ...notification, interactive: undefined } }).components,
    ).toBeUndefined();
    expect(buildDiscordMessage({ notification, interactive: false }).components).toBeUndefined();
  });

  it("send() renders the button only when the public key is configured", async () => {
    const off = scripted({ responses: [{ status: 204 }] });
    await off.strategy.send(ctx({ notification, strategyConfig: {} }));
    expect(off.calls[0]!.body.components).toBeUndefined();

    const on = scripted({ responses: [{ status: 204 }] });
    await on.strategy.send(ctx({ notification, strategyConfig: { publicKey: "a".repeat(64) } }));
    expect(on.calls[0]!.body.components).toBeDefined();
  });

  it("does not show the button on a resolution", async () => {
    const { calls, strategy } = scripted({
      responses: [{ status: 200, json: {} }, { status: 204 }],
    });
    await strategy.send(
      ctx({
        notification: { ...notification, thread: { event: "resolve", root } },
        strategyConfig: { publicKey: "a".repeat(64) },
      }),
    );
    expect(calls[1]!.body.components).toBeUndefined();
  });
});

describe("discord sendDigest", () => {
  it("posts the digest embed(s) to the webhook with wait=true", async () => {
    const { calls, strategy } = scripted({ responses: [{ status: 200, json: { id: "9" } }] });
    const result = await strategy.sendDigest!({
      user: { userId: "u1" },
      contact: WEBHOOK,
      digest: {
        reason: "hourly",
        items: [{ title: "A", importance: "info", type: "n" }],
        totalCount: 1,
        importance: "info",
        windowStart: "2026-01-01T00:00:00Z",
        windowEnd: "2026-01-01T01:00:00Z",
      },
      strategyConfig: {},
      userConfig: { webhookUrl: WEBHOOK },
      layoutConfig: undefined,
      logger,
    });
    expect(result).toMatchObject({ success: true, externalId: "9" });
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0]!.body)).toContain("Digest: 1 notification");
  });
});
