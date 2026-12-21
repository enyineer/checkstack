import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { SYSTEM_SITUATION_CHANGED } from "@checkstack/catalog-common";
import { createSignal, type SignalService } from "@checkstack/signal-common";
import { situationRelay, withSystemSituationRelay } from "./signal-relay";

const DOMAIN_SIGNAL = createSignal({
  pluginMetadata: testPluginMetadata({ pluginId: "demo" }),
  event: "changed",
  scope: "plugin",
  payloadSchema: z.object({ systemId: z.string() }),
});
const OTHER_SIGNAL = createSignal({
  pluginMetadata: testPluginMetadata({ pluginId: "demo" }),
  event: "other",
  scope: "plugin",
  payloadSchema: z.object({ systemId: z.string() }),
});

function recordingService(options?: { failSituation?: boolean }) {
  const sent: Array<{ id: string; payload: unknown }> = [];
  const service = {
    broadcast: async ({
      signal,
      payload,
    }: {
      signal: { id: string };
      payload: unknown;
    }) => {
      if (options?.failSituation && signal.id === SYSTEM_SITUATION_CHANGED.id) {
        throw new Error("signal bus down");
      }
      sent.push({ id: signal.id, payload });
    },
    sendToUser: async () => {},
    sendToUsers: async () => {},
    sendToAuthorizedUsers: async () => {},
  } as unknown as SignalService;
  return { service, sent };
}

const relays = [
  situationRelay({
    signal: DOMAIN_SIGNAL,
    sourceId: "demo",
    systemIds: (payload: { systemId: string }) => [payload.systemId],
  }),
];

describe("withSystemSituationRelay", () => {
  it("re-announces the hub situation after a relayed broadcast", async () => {
    const { service, sent } = recordingService();
    const wrapped = withSystemSituationRelay({ signalService: service, relays });
    await wrapped.broadcast({
      signal: DOMAIN_SIGNAL,
      payload: { systemId: "sys-1" },
    });
    expect(sent).toEqual([
      { id: DOMAIN_SIGNAL.id, payload: { systemId: "sys-1" } },
      {
        id: SYSTEM_SITUATION_CHANGED.id,
        payload: { systemId: "sys-1", sourceId: "demo" },
      },
    ]);
  });

  it("leaves other signals alone", async () => {
    const { service, sent } = recordingService();
    const wrapped = withSystemSituationRelay({ signalService: service, relays });
    await wrapped.broadcast({
      signal: OTHER_SIGNAL,
      payload: { systemId: "sys-1" },
    });
    expect(sent.map((s) => s.id)).toEqual([OTHER_SIGNAL.id]);
  });

  it("announces each affected system once", async () => {
    const { service, sent } = recordingService();
    const wrapped = withSystemSituationRelay({
      signalService: service,
      relays: [
        situationRelay({
          signal: DOMAIN_SIGNAL,
          sourceId: "demo",
          systemIds: () => ["a", "b", "a"],
        }),
      ],
    });
    await wrapped.broadcast({
      signal: DOMAIN_SIGNAL,
      payload: { systemId: "ignored" },
    });
    expect(
      sent.filter((s) => s.id === SYSTEM_SITUATION_CHANGED.id),
    ).toHaveLength(2);
  });

  it("a failing follow-up is reported, never thrown", async () => {
    const { service } = recordingService({ failSituation: true });
    const errors: unknown[] = [];
    const wrapped = withSystemSituationRelay({
      signalService: service,
      relays,
      onError: (error) => errors.push(error),
    });
    await wrapped.broadcast({
      signal: DOMAIN_SIGNAL,
      payload: { systemId: "sys-1" },
    });
    expect(errors).toHaveLength(1);
  });

  it("ignores a payload that does not match the signal schema", async () => {
    const { service, sent } = recordingService();
    const wrapped = withSystemSituationRelay({ signalService: service, relays });
    await wrapped.broadcast({
      signal: DOMAIN_SIGNAL,
      payload: { wrong: true } as never,
    });
    expect(sent.map((s) => s.id)).toEqual([DOMAIN_SIGNAL.id]);
  });
});
