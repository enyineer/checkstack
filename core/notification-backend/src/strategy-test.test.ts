import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { configString, secret } from "@checkstack/common";
import type { Logger } from "@checkstack/common";
import {
  buildTestNotification,
  testStrategyDraft,
  type TestableStrategy,
} from "./strategy-test";

const schema = z.object({
  host: z.string().min(1),
  password: secret().optional(),
});

const logger: Logger = {
  info: mock(),
  error: mock(),
  warn: mock(),
  debug: mock(),
};

function makeStrategy({
  send,
}: {
  send?: TestableStrategy["send"];
} = {}): TestableStrategy & { send: ReturnType<typeof mock> } {
  return {
    qualifiedId: "test.email",
    config: { schema },
    send: mock(send ?? (async () => ({ ok: true }))),
  } as TestableStrategy & { send: ReturnType<typeof mock> };
}

const base = {
  channelLabel: "Email",
  layoutConfig: undefined,
  user: { userId: "u1", email: "me@example.com" },
  contact: "me@example.com",
  userConfig: undefined,
  settingsUrl: "/settings/notifications",
  logger,
};

describe("buildTestNotification", () => {
  it("names the channel and links to settings", () => {
    const payload = buildTestNotification({ channelLabel: "Slack", settingsUrl: "/x" });
    expect(payload.body).toContain("Slack");
    expect(payload.action?.url).toBe("/x");
  });
});

describe("testStrategyDraft", () => {
  it("delivers the draft (with the kept secret) and reports success", async () => {
    const strategy = makeStrategy();
    let tick = 100;
    const result = await testStrategyDraft({
      ...base,
      strategy,
      draftConfig: { host: "smtp.example.com", password: "" },
      storedConfig: { host: "old", password: "stored-secret" },
      now: () => (tick += 50),
    });
    expect(result.ok).toBe(true);
    expect(result.durationMs).toBe(50);
    const sent = strategy.send.mock.calls[0]![0] as { strategyConfig: unknown; contact: string };
    expect(sent.strategyConfig).toEqual({ host: "smtp.example.com", password: "stored-secret" });
    expect(sent.contact).toBe("me@example.com");
  });

  it("sends nothing when the draft keeps a secret for another server", async () => {
    const addressed = z.object({
      host: configString({ "x-destination": true }),
      password: secret().optional(),
    });
    const strategy = { ...makeStrategy(), config: { schema: addressed } };
    await expect(
      testStrategyDraft({
        ...base,
        strategy,
        draftConfig: { host: "other.example.com", password: "" },
        storedConfig: { host: "smtp.example.com", password: "stored-secret" },
      }),
    ).rejects.toMatchObject({ data: { issues: [{ path: ["password"] }] } });
    expect(strategy.send).not.toHaveBeenCalled();
  });

  it("tests the saved config when no draft is sent", async () => {
    const strategy = makeStrategy();
    const result = await testStrategyDraft({
      ...base,
      strategy,
      draftConfig: undefined,
      storedConfig: { host: "saved" },
    });
    expect(result.ok).toBe(true);
    expect((strategy.send.mock.calls[0]![0] as { strategyConfig: unknown }).strategyConfig).toEqual({ host: "saved" });
  });

  it("says there is nothing to test without a draft or saved config", async () => {
    const strategy = makeStrategy();
    const result = await testStrategyDraft({ ...base, strategy, draftConfig: undefined, storedConfig: undefined });
    expect(result.ok).toBe(false);
    expect(strategy.send).not.toHaveBeenCalled();
  });

  it("rejects an invalid draft without sending", async () => {
    const strategy = makeStrategy();
    const result = await testStrategyDraft({ ...base, strategy, draftConfig: { host: "" }, storedConfig: undefined });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("not valid");
    expect(result.details).toContain("host");
    expect(strategy.send).not.toHaveBeenCalled();
  });

  it("tells a caller without an address how to add one", async () => {
    const strategy = makeStrategy();
    const result = await testStrategyDraft({
      ...base,
      strategy,
      contact: undefined,
      draftConfig: { host: "h" },
      storedConfig: undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Your channels");
    expect(strategy.send).not.toHaveBeenCalled();
  });

  it("returns a strategy rejection as a failure with its error", async () => {
    const strategy = makeStrategy({ send: async () => ({ ok: false, error: "550 mailbox unavailable" }) });
    const result = await testStrategyDraft({ ...base, strategy, draftConfig: { host: "h" }, storedConfig: undefined });
    expect(result.ok).toBe(false);
    expect(result.details).toBe("550 mailbox unavailable");
  });

  it("returns a transport error as a failure and masks secrets", async () => {
    const strategy = makeStrategy({
      send: async () => {
        throw new Error("auth failed for hunter2-secret");
      },
    });
    const result = await testStrategyDraft({
      ...base,
      strategy,
      draftConfig: { host: "h", password: "hunter2-secret" },
      storedConfig: undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.details).toBe("auth failed for ***");
    expect(JSON.stringify(result)).not.toContain("hunter2-secret");
  });
});

describe("testStrategyDraft with a connection check", () => {
  function withCheck({
    outcome,
    send,
  }: {
    outcome: () => Promise<{ ok: boolean; message: string; details?: string }>;
    send?: TestableStrategy["send"];
  }) {
    const strategy = makeStrategy({ send });
    const testConnection = mock(async (_args: unknown) => outcome());
    return Object.assign(strategy, {
      capabilities: { connectionTest: true },
      testConnection,
    }) as TestableStrategy & { send: ReturnType<typeof mock> };
  }

  it("runs the check first and sends nothing when it fails", async () => {
    const strategy = withCheck({
      outcome: async () => ({ ok: false, message: "Host unreachable" }),
    });
    const result = await testStrategyDraft({
      ...base,
      strategy,
      draftConfig: { host: "h" },
      storedConfig: undefined,
    });
    expect(result).toMatchObject({ ok: false, message: "Host unreachable" });
    expect(strategy.send).not.toHaveBeenCalled();
  });

  it("tests the connection of a person with no address, without sending", async () => {
    const strategy = withCheck({
      outcome: async () => ({ ok: true, message: "Connected." }),
    });
    const result = await testStrategyDraft({
      ...base,
      contact: undefined,
      strategy,
      draftConfig: { host: "h" },
      storedConfig: undefined,
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("Connected.");
    expect(strategy.send).not.toHaveBeenCalled();
  });

  it("treats a thrown check as a failed result and masks secrets", async () => {
    const strategy = withCheck({
      outcome: async () => {
        throw new Error("login failed for hunter2-secret");
      },
    });
    const result = await testStrategyDraft({
      ...base,
      strategy,
      draftConfig: { host: "h", password: "hunter2-secret" },
      storedConfig: undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain("hunter2-secret");
    expect(result.message).toContain("***");
    expect(strategy.send).not.toHaveBeenCalled();
  });

  it("goes on to send the test message once the check passes", async () => {
    const strategy = withCheck({
      outcome: async () => ({ ok: true, message: "Connected." }),
    });
    const result = await testStrategyDraft({
      ...base,
      strategy,
      draftConfig: { host: "h" },
      storedConfig: undefined,
    });
    expect(result.ok).toBe(true);
    expect(strategy.send).toHaveBeenCalledTimes(1);
  });
});
