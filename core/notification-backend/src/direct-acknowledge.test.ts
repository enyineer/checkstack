import { Versioned } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { ORPCError } from "@orpc/server";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";
import { createDirectAcknowledge } from "./direct-acknowledge";
import type { InteractionStore, StoredAction } from "./interaction-stores";

const HANDLE = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-01-01T00:00:00Z");
const logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
} as unknown as Logger;

function setup({
  handle,
  execute,
  isStillNeeded,
}: {
  handle?: Partial<StoredAction> | null;
  execute?: () => Promise<{ status: "done"; message: string }>;
  isStillNeeded?: (args: { params: { systemId: string } }) => Promise<boolean>;
} = {}) {
  const seen = new Set<string>();
  const executed: Array<{ userId: string }> = [];
  const stored: StoredAction | undefined =
    handle === null
      ? undefined
      : {
          id: HANDLE,
          actionId: "test.ack",
          params: { systemId: "s1" },
          paramsVersion: 1,
          strategyQualifiedId: "voice.voice",
          recipientUserId: "alice",
          expiresAt: new Date(NOW.getTime() + 60_000),
          ...handle,
        };
  const interactions = {
    recordReplay: async ({ replayKey }: { replayKey: string }) => {
      if (seen.has(replayKey)) return false;
      seen.add(replayKey);
      return true;
    },
    getAction: async () => stored,
  } as unknown as InteractionStore;
  const actions = createAcknowledgeActionRegistry();
  actions.extensionPoint({ plugin: { pluginId: "test" } as never }).register({
    id: "test.ack",
    label: "Acknowledge",
    params: new Versioned({
      version: 1,
      schema: z.object({ systemId: z.string() }),
    }),
    ...(isStillNeeded ? { isStillNeeded } : {}),
    execute: async ({ userId }: { userId: string }) => {
      executed.push({ userId });
      return execute
        ? execute()
        : { status: "done" as const, message: "Acknowledged" };
    },
  } as never);
  const service = createDirectAcknowledge({
    interactions,
    acknowledgeActions: actions,
    rpcClientAsUser: async () => ({}) as RpcClient,
    logger,
    now: () => NOW,
  });
  return { service, executed };
}

const call = (service: ReturnType<typeof setup>["service"], overrides = {}) =>
  service.acknowledge({
    actionId: HANDLE,
    strategyQualifiedId: "voice.voice",
    userId: "alice",
    replayKey: "voice:c1:alert",
    ...overrides,
  });

describe("directAcknowledge", () => {
  it("runs the stored action as the recipient, like a chat click", async () => {
    const { service, executed } = setup();
    expect(await call(service)).toEqual({
      status: "done",
      message: "Acknowledged",
    });
    expect(executed).toEqual([{ userId: "alice" }]);
  });

  it("does nothing the second time for the same key press", async () => {
    const { service, executed } = setup();
    await call(service);
    expect((await call(service)).status).toBe("already-done");
    expect(executed).toHaveLength(1);
  });

  it("refuses a handle minted for someone else", async () => {
    const { service, executed } = setup();
    expect((await call(service, { userId: "mallory" })).status).toBe("expired");
    expect(executed).toHaveLength(0);
  });

  it("refuses a handle of another channel, an expired one, a missing one and a non-uuid", async () => {
    expect(
      (await call(setup().service, { strategyQualifiedId: "slack.slack" }))
        .status,
    ).toBe("expired");
    expect(
      (
        await call(
          setup({ handle: { expiresAt: new Date(NOW.getTime() - 1) } }).service,
        )
      ).status,
    ).toBe("expired");
    expect((await call(setup({ handle: null }).service)).status).toBe(
      "expired",
    );
    expect(
      (await call(setup().service, { actionId: "not-a-uuid" })).status,
    ).toBe("expired");
  });

  it("maps a forbidden procedure to a forbidden outcome", async () => {
    const { service } = setup({
      execute: async () => {
        throw new ORPCError("FORBIDDEN");
      },
    });
    expect((await call(service)).status).toBe("forbidden");
  });
});

describe("isStillNeeded", () => {
  const ask = (service: ReturnType<typeof setup>["service"], overrides = {}) =>
    service.isStillNeeded({
      actionId: HANDLE,
      strategyQualifiedId: "voice.voice",
      userId: "alice",
      ...overrides,
    });

  it("asks the action with the stored parameters", async () => {
    const asked: string[] = [];
    const { service } = setup({
      isStillNeeded: async ({ params }) => {
        asked.push(params.systemId);
        return false;
      },
    });
    expect(await ask(service)).toBe(false);
    expect(asked).toEqual(["s1"]);
    // Somebody else's handle says nothing about the alert.
    expect(await ask(service, { userId: "mallory" })).toBe(true);
    expect(asked).toHaveLength(1);
  });

  it("is true when it cannot be told", async () => {
    expect(await ask(setup().service)).toBe(true);
    expect(await ask(setup({ handle: null }).service)).toBe(true);
    const { service } = setup({
      isStillNeeded: async () => {
        throw new Error("database down");
      },
    });
    expect(await ask(service)).toBe(true);
  });
});
