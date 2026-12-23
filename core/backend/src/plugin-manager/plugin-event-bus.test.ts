import { describe, expect, it } from "bun:test";
import { type HookUnsubscribe } from "@checkstack/backend-api";
import { defineHook } from "@checkstack/common";
import type { HostEventBus } from "@checkstack/backend-api/host";
import { z } from "zod";
import { createPluginEventBus } from "./plugin-event-bus";

const pinged = defineHook({
  plugin: { pluginId: "demo" },
  id: "pinged",
  payload: z.object({ n: z.number() }),
});

function fakeHostBus() {
  const subscribed: unknown[] = [];
  const emitted: unknown[] = [];
  const emittedLocal: unknown[] = [];
  const bus: Pick<HostEventBus, "subscribe" | "emit" | "emitLocal"> = {
    subscribe: async (args) => {
      subscribed.push(args);
      return async () => {};
    },
    emit: async (args) => {
      emitted.push(args);
    },
    emitLocal: async (args) => {
      emittedLocal.push(args);
    },
  };
  return { bus, subscribed, emitted, emittedLocal };
}

describe("createPluginEventBus", () => {
  it("subscribes under the bound plugin id, whatever the caller passes", async () => {
    const { bus, subscribed } = fakeHostBus();
    const pluginBus = createPluginEventBus({ bus, plugin: { pluginId: "demo" } });
    const listener = async () => {};

    await pluginBus.subscribe({
      hook: pinged,
      listener,
      options: { mode: "work-queue", workerGroup: "g", staleAfterSeconds: "never" },
    });

    expect(subscribed).toHaveLength(1);
    expect(subscribed[0]).toEqual({
      pluginId: "demo",
      hook: pinged,
      listener,
      options: { mode: "work-queue", workerGroup: "g", staleAfterSeconds: "never" },
    });
  });

  it("hands every subscription's unsubscribe to the tracker so uninstall removes it", async () => {
    const { bus } = fakeHostBus();
    const tracked: HookUnsubscribe[] = [];
    const pluginBus = createPluginEventBus({
      bus,
      plugin: { pluginId: "demo" },
      track: (unsubscribe) => tracked.push(unsubscribe),
    });

    const first = await pluginBus.subscribe({
      hook: pinged,
      listener: async () => {},
      options: { mode: "broadcast" },
    });
    const second = await pluginBus.subscribe({
      hook: pinged,
      listener: async () => {},
      options: { mode: "broadcast" },
    });

    expect(tracked).toEqual([first, second]);
  });

  it("does not track a subscription that failed", async () => {
    const bus = {
      subscribe: async () => {
        throw new Error("queue down");
      },
      emit: async () => {},
      emitLocal: async () => {},
    };
    const tracked: HookUnsubscribe[] = [];
    const pluginBus = createPluginEventBus({
      bus,
      plugin: { pluginId: "demo" },
      track: (unsubscribe) => tracked.push(unsubscribe),
    });

    await expect(
      pluginBus.subscribe({ hook: pinged, listener: async () => {}, options: { mode: "broadcast" } }),
    ).rejects.toThrow("queue down");
    expect(tracked).toEqual([]);
  });

  it("forwards emit and emitLocal untouched", async () => {
    const { bus, emitted, emittedLocal } = fakeHostBus();
    const pluginBus = createPluginEventBus({ bus, plugin: { pluginId: "demo" } });

    await pluginBus.emit({ hook: pinged, payload: { n: 1 } });
    await pluginBus.emitLocal({ hook: pinged, payload: { n: 2 } });

    expect(emitted[0]).toEqual({ hook: pinged, payload: { n: 1 } });
    expect(emittedLocal[0]).toEqual({
      hook: pinged,
      payload: { n: 2 },
    });
  });
});
