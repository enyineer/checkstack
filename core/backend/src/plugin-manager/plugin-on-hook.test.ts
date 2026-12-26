import { describe, expect, it } from "bun:test";
import type { EventBus } from "@checkstack/backend-api";
import { defineHook } from "@checkstack/common";
import { z } from "zod";
import {
  buildAfterPluginsReadyContext,
  createPluginOnHook,
  settleSubscriptions,
} from "./plugin-on-hook";

const hook = defineHook({ plugin: { pluginId: "test" }, id: "hook", payload: z.unknown() });

function fakeBus({ fail = false }: { fail?: boolean } = {}) {
  const calls = { subscribed: 0, unsubscribed: 0 };
  const eventBus: Pick<EventBus, "subscribe"> = {
    subscribe: async () => {
      calls.subscribed++;
      if (fail) throw new Error("boom");
      return async () => {
        calls.unsubscribed++;
      };
    },
  };
  return { eventBus, calls };
}

describe("createPluginOnHook", () => {
  it("returns an unsubscribe function, not a Promise", async () => {
    const { eventBus, calls } = fakeBus();
    const onHook = createPluginOnHook({ eventBus, pluginId: "p", onSubscribeError: () => {} });
    const unsub = onHook({ hook, listener: async () => {}, options: { mode: "broadcast" } });
    expect(typeof unsub).toBe("function");
    await unsub();
    expect(calls).toEqual({ subscribed: 1, unsubscribed: 1 });
  });

  it("still works for callers that await onHook", async () => {
    const { eventBus, calls } = fakeBus();
    const onHook = createPluginOnHook({ eventBus, pluginId: "p", onSubscribeError: () => {} });
    const unsub = await onHook({ hook, listener: async () => {}, options: { mode: "broadcast" } });
    await unsub();
    expect(calls.unsubscribed).toBe(1);
  });

  it("reports a failed subscription and unsubscribing is a no-op", async () => {
    const { eventBus } = fakeBus({ fail: true });
    const errors: unknown[] = [];
    const onHook = createPluginOnHook({ eventBus, pluginId: "p", onSubscribeError: (e) => errors.push(e) });
    const unsub = onHook({ hook, listener: async () => {}, options: { mode: "broadcast" } });
    await unsub();
    expect(errors).toHaveLength(1);
  });

  it("hands every subscription's unsubscribe to `track`, so uninstall can remove it", async () => {
    const { eventBus, calls } = fakeBus();
    const tracked: Array<() => Promise<void>> = [];
    const onHook = createPluginOnHook({
      eventBus,
      pluginId: "p",
      onSubscribeError: () => {},
      track: (unsubscribe) => tracked.push(unsubscribe),
    });
    onHook({ hook, listener: async () => {}, options: { mode: "broadcast" } });
    onHook({ hook, listener: async () => {}, options: { mode: "broadcast" } });
    expect(tracked).toHaveLength(2);
    for (const unsubscribe of tracked) await unsubscribe();
    expect(calls).toEqual({ subscribed: 2, unsubscribed: 2 });
  });
});

describe("settleSubscriptions", () => {
  it("throws the failure of a subscription, so the loader stops", async () => {
    const pending: Promise<unknown>[] = [];
    const ok = createPluginOnHook({
      eventBus: fakeBus().eventBus,
      pluginId: "p",
      onSubscribeError: () => {},
      pending,
    });
    ok({ hook, listener: async () => {}, options: { mode: "broadcast" } });
    await settleSubscriptions({ pending });
    expect(pending).toHaveLength(0);

    const failing = createPluginOnHook({
      eventBus: fakeBus({ fail: true }).eventBus,
      pluginId: "p",
      onSubscribeError: () => {},
      pending,
    });
    failing({ hook, listener: async () => {}, options: { mode: "broadcast" } });
    await expect(settleSubscriptions({ pending })).rejects.toThrow("boom");
  });
});

describe("buildAfterPluginsReadyContext", () => {
  it("hands afterPluginsReady its deps, init result, a tracked onHook and emitHook", async () => {
    const emitted: unknown[] = [];
    const tracked: unknown[] = [];
    const calls = { subscribed: 0, unsubscribed: 0 };
    const eventBus: Pick<EventBus, "subscribe" | "emit"> = {
      subscribe: async () => {
        calls.subscribed++;
        return async () => {
          calls.unsubscribed++;
        };
      },
      emit: async ({ hook: _hook, payload }) => {
        emitted.push(payload);
      },
    };
    const ctx = buildAfterPluginsReadyContext({
      resolvedDeps: { logger: "the-logger" },
      initResult: { startedWith: "alone" },
      eventBus,
      plugin: { pluginId: "widget" },
      track: (unsubscribe) => tracked.push(unsubscribe),
      onSubscribeError: () => {},
    }) as {
      logger: string;
      initResult: unknown;
      onHook: ReturnType<typeof createPluginOnHook>;
      emitHook: (args: { hook: typeof hook; payload: unknown }) => Promise<void>;
    };

    expect(ctx.logger).toBe("the-logger");
    expect(ctx.initResult).toEqual({ startedWith: "alone" });
    ctx.onHook({ hook, listener: async () => {}, options: { mode: "broadcast" } });
    expect(calls.subscribed).toBe(1);
    // The subscription is tracked so a runtime uninstall can remove it.
    expect(tracked).toHaveLength(1);
    await (tracked[0] as () => Promise<void>)();
    expect(calls.unsubscribed).toBe(1);
    await ctx.emitHook({ hook, payload: { hello: "world" } });
    expect(emitted).toEqual([{ hello: "world" }]);
  });
});
