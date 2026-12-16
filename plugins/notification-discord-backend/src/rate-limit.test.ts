import { describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { createDiscordStrategy } from "./index";

const logger: Logger = {
  info: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
};

const reply = ({ status, headers = {}, body }: { status: number; headers?: Record<string, string>; body?: unknown }) =>
  (async () =>
    new Response(body === undefined ? "" : JSON.stringify(body), { status, headers })) as unknown as typeof fetch;

const sendVia = ({ fetchImpl, bot }: { fetchImpl: typeof fetch; bot: boolean }) => {
  const strategy = createDiscordStrategy({
    egress: { lookupFn: async () => [{ address: "93.184.216.34", family: 4 }], fetchImpl },
    apiFetch: fetchImpl,
  });
  const webhookUrl = "https://discord.com/api/webhooks/123456789012345678/tokenAbC_-123";
  return strategy.send({
    user: { userId: "u1" },
    contact: bot ? "discord-channel:998877665544332211" : webhookUrl,
    notification: { title: "t", importance: "info", type: "n" },
    strategyConfig: bot ? { botToken: "bot-1" } : {},
    userConfig: bot ? undefined : { webhookUrl },
    layoutConfig: undefined,
    logger,
  } as never);
};

describe("Discord 429 mapping", () => {
  for (const bot of [false, true]) {
    const mode = bot ? "bot" : "webhook";
    it(`${mode}: prefers the body's fractional retry_after over the rounded header`, async () => {
      const fetchImpl = reply({ status: 429, headers: { "Retry-After": "2" }, body: { retry_after: 1.5, global: false } });
      expect(await sendVia({ fetchImpl, bot })).toMatchObject({ success: false, retryAfterMs: 1500 });
    });

    it(`${mode}: uses the Retry-After header when the body has no retry_after`, async () => {
      const fetchImpl = reply({ status: 429, headers: { "Retry-After": "9" }, body: { message: "limited" } });
      expect((await sendVia({ fetchImpl, bot })).retryAfterMs).toBe(9000);
    });

    it(`${mode}: falls back to 60s with no hint, and a 404 carries none`, async () => {
      expect((await sendVia({ fetchImpl: reply({ status: 429 }), bot })).retryAfterMs).toBe(60_000);
      expect((await sendVia({ fetchImpl: reply({ status: 404, body: {} }), bot })).retryAfterMs).toBeUndefined();
    });
  }
});
