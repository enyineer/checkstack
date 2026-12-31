import { describe, expect, it } from "bun:test";
import {
  initialInterpreterState,
  type CallEvent,
} from "@checkstack/voice-common";
import { createProviderHost } from "./provider-host";
import type { CallRecordRow } from "./schema";

import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const flow = {
  flowId: "f",
  locale: "en",
  messages: { invalidKey: "x", notUnderstood: "y" },
  steps: [],
};

function setup({ fillers = true }: { fillers?: boolean } = {}) {
  const handled: CallEvent[] = [];
  const row = {
    callId: "c1",
    providerId: "twilio",
    status: "answered",
    locale: "en",
    compiledFlow: flow,
    interpreterState: initialInterpreterState(),
  } as unknown as CallRecordRow;
  const host = createProviderHost({
    thinkingSound: async () => true,
    fillerPhrasesEnabled: async () => fillers,
    bargeInEnabled: async () => true,
    calls: {
      getRecord: async ({ callId }) => (callId === "c1" ? row : undefined),
      handleProviderEvent: async ({ event }) => {
        handled.push(event);
      },
      respondToSpeech: async () => ({
        kind: "speak",
        text: "The checkout is down.",
      }),
    },
    providerConfig: {
      resolve: async ({ providerId }) => ({ for: providerId }),
    },
    flowNodes: createBuiltInFlowNodeTypeRegistry(),
  });
  return { host, handled };
}

const event: CallEvent = {
  type: "ringing",
  callId: "c1",
  at: "2026-01-01T00:00:00Z",
};

describe("provider host", () => {
  it("reports an event for the provider's own call", async () => {
    const { host, handled } = setup();
    await host.reportEvent({ providerId: "twilio", event });
    expect(handled).toEqual([event]);
  });

  it("ignores events for another provider's call and for unknown calls", async () => {
    const { host, handled } = setup();
    await host.reportEvent({ providerId: "sip", event });
    await host.reportEvent({
      providerId: "twilio",
      event: { ...event, callId: "nope" },
    });
    expect(handled).toEqual([]);
  });

  it("only shows a call to the provider it was placed with", async () => {
    const { host } = setup();
    expect(
      await host.getCall({ providerId: "sip", callId: "c1" }),
    ).toBeUndefined();
    expect(
      (await host.getCall({ providerId: "twilio", callId: "c1" }))?.status,
    ).toBe("answered");
  });

  it("resolves the provider's config", async () => {
    const { host } = setup();
    expect(await host.resolveConfig({ providerId: "twilio" })).toEqual({
      for: "twilio",
    });
  });

  it("answers the assistant's decision only for the provider's own calls", async () => {
    const { host } = setup();
    const args = { callId: "c1", stepId: "ask", transcript: "what is wrong" };
    expect(await host.respond({ providerId: "twilio", ...args })).toEqual({
      kind: "speak",
      text: "The checkout is down.",
    });
    expect(await host.respond({ providerId: "sip", ...args })).toBeUndefined();
    expect(
      await host.respond({ providerId: "twilio", ...args, callId: "nope" }),
    ).toBeUndefined();
  });

  it("hands the short phrases of the call's language to its provider only", async () => {
    const args = { providerId: "twilio", callId: "c1" };
    const { host } = setup();
    expect(await host.fillerPhrases({ ...args, providerId: "sip" })).toBeUndefined();
    expect((await host.fillerPhrases(args))?.first).toHaveLength(4);
    const off = setup({ fillers: false });
    expect(await off.host.fillerPhrases(args)).toBeUndefined();
  });
});
