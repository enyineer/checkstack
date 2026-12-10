import { describe, expect, it } from "bun:test";
import type { EventBus } from "@checkstack/backend-api";
import { defineHook } from "@checkstack/common";
import { z } from "zod";
import { createPluginOnHook } from "./plugin-on-hook";

const hook = defineHook({ id: "test.hook", payload: z.unknown() });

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
    const unsub = onHook(hook, async () => {});
    expect(typeof unsub).toBe("function");
    await unsub();
    expect(calls).toEqual({ subscribed: 1, unsubscribed: 1 });
  });

  it("still works for callers that await onHook", async () => {
    const { eventBus, calls } = fakeBus();
    const onHook = createPluginOnHook({ eventBus, pluginId: "p", onSubscribeError: () => {} });
    const unsub = await onHook(hook, async () => {});
    await unsub();
    expect(calls.unsubscribed).toBe(1);
  });

  it("reports a failed subscription and unsubscribing is a no-op", async () => {
    const { eventBus } = fakeBus({ fail: true });
    const errors: unknown[] = [];
    const onHook = createPluginOnHook({ eventBus, pluginId: "p", onSubscribeError: (e) => errors.push(e) });
    const unsub = onHook(hook, async () => {});
    await unsub();
    expect(errors).toHaveLength(1);
  });
});
