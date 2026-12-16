import { describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { createSlackStrategy } from "./index";

const logger: Logger = {
  info: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
};

const reply = ({ status, headers = {}, body = "" }: { status: number; headers?: Record<string, string>; body?: string }) =>
  (async () => new Response(body, { status, headers })) as unknown as typeof fetch;

const send = ({ strategy, bot }: { strategy: ReturnType<typeof createSlackStrategy>; bot: boolean }) =>
  strategy.send({
    user: { userId: "u1" },
    contact: "https://hooks.slack.com/services/T/B/x",
    notification: { title: "t", importance: "info", type: "n" },
    strategyConfig: bot ? { botToken: "xoxb-1", signingSecret: "s" } : {},
    userConfig: { webhookUrl: "https://hooks.slack.com/services/T/B/x", channelId: bot ? "C1" : undefined },
    layoutConfig: undefined,
    logger,
  } as never);

const egress = (fetchImpl: typeof fetch) => ({
  lookupFn: async () => [{ address: "93.184.216.34", family: 4 as const }],
  fetchImpl,
});

describe("Slack 429 mapping", () => {
  it("webhook: returns the Retry-After seconds as retryAfterMs", async () => {
    const strategy = createSlackStrategy({ egress: egress(reply({ status: 429, headers: { "Retry-After": "30" } })) });
    expect(await send({ strategy, bot: false })).toMatchObject({ success: false, retryAfterMs: 30_000 });
  });

  it("webhook: falls back to 60s when Slack sends no hint", async () => {
    const strategy = createSlackStrategy({ egress: egress(reply({ status: 429 })) });
    expect((await send({ strategy, bot: false })).retryAfterMs).toBe(60_000);
  });

  it("bot: HTTP 429 returns the Retry-After seconds", async () => {
    const strategy = createSlackStrategy({ apiFetch: reply({ status: 429, headers: { "Retry-After": "5" } }) });
    expect(await send({ strategy, bot: true })).toMatchObject({ success: false, retryAfterMs: 5000 });
  });

  it("bot: a 200 body with error ratelimited is also a rate limit", async () => {
    const strategy = createSlackStrategy({
      apiFetch: reply({ status: 200, headers: { "Retry-After": "8" }, body: JSON.stringify({ ok: false, error: "ratelimited" }) }),
    });
    expect((await send({ strategy, bot: true })).retryAfterMs).toBe(8000);
  });

  it("a non-rate-limit failure carries no retryAfterMs", async () => {
    const strategy = createSlackStrategy({ apiFetch: reply({ status: 200, body: JSON.stringify({ ok: false, error: "not_in_channel" }) }) });
    expect((await send({ strategy, bot: true })).retryAfterMs).toBeUndefined();
  });
});
