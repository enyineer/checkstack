import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect } from "bun:test";
import { z } from "zod";
import { createSignal } from "@checkstack/signal-common";
import type { EventBus } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { SignalServiceImpl } from "./signal-service-impl";

const pluginMetadata = testPluginMetadata({ pluginId: "streams" });

const SCOPED = createSignal({
  plugin: pluginMetadata,
  id: "activity",
  payloadSchema: z.object({ streamId: z.string() }),
  scope: { resourceKey: (payload) => payload.streamId },
});

const PLUGIN_WIDE = createSignal({
  plugin: pluginMetadata,
  id: "reindexed",
  payloadSchema: z.object({ total: z.number() }),
  scope: "plugin",
});

const THROWING = createSignal({
  plugin: pluginMetadata,
  id: "boom",
  payloadSchema: z.object({ streamId: z.string() }),
  scope: {
    resourceKey: () => {
      throw new Error("extractor bug");
    },
  },
});

function createService() {
  const sent: Array<{ resourceKey?: string; signalId: string }> = [];
  const eventBus = {
    emit: async ({ payload: message }: { hook: unknown; payload: unknown }) => {
      sent.push(message as { resourceKey?: string; signalId: string });
    },
  } as unknown as EventBus;
  const logger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
    child: () => logger,
  } as unknown as Logger;
  return { service: new SignalServiceImpl(eventBus, logger), sent };
}

/**
 * The backend computes the resource scope and sends it in the envelope, so the
 * frontend needs no per-plugin registry of signals to recover it. A signal that
 * declares a `resourceKey` therefore ALWAYS arrives scoped; a plugin-wide
 * refresh is something the signal chose with `scope: "plugin"`, never a fallback
 * for a forgotten registration.
 */
describe("signal envelope resourceKey", () => {
  it("carries the resource id of a scoped signal", async () => {
    const { service, sent } = createService();
    await service.broadcast({
      signal: SCOPED,
      payload: { streamId: "stream-1" },
    });
    expect(sent[0]?.resourceKey).toBe("stream-1");
  });

  it("omits it for a signal that chose plugin-wide scope", async () => {
    const { service, sent } = createService();
    await service.broadcast({ signal: PLUGIN_WIDE, payload: { total: 4 } });
    expect(sent[0]).toBeDefined();
    expect("resourceKey" in (sent[0] ?? {})).toBe(false);
  });

  it("also carries it on a message sent to one user", async () => {
    const { service, sent } = createService();
    await service.sendToUser({
      signal: SCOPED,
      userId: "user-1",
      payload: { streamId: "stream-2" },
    });
    const wrapped = sent[0] as unknown as {
      message: { resourceKey?: string };
    };
    expect(wrapped.message.resourceKey).toBe("stream-2");
  });

  it("degrades to plugin-wide (and still sends) when the extractor throws", async () => {
    const { service, sent } = createService();
    await service.broadcast({
      signal: THROWING,
      payload: { streamId: "stream-3" },
    });
    expect(sent).toHaveLength(1);
    expect("resourceKey" in (sent[0] ?? {})).toBe(false);
  });

  it("degrades to plugin-wide when the extractor yields an empty id", async () => {
    const { service, sent } = createService();
    await service.broadcast({ signal: SCOPED, payload: { streamId: "" } });
    expect("resourceKey" in (sent[0] ?? {})).toBe(false);
  });
});
