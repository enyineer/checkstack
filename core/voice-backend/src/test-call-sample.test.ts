import { describe, expect, it } from "bun:test";
import { callRouter, userPrincipal } from "@checkstack/test-utils-backend";
import { voiceAccess, type FlowGraph } from "@checkstack/voice-common";
import { createVoiceRouter, type VoiceRouterDeps } from "./router";

const graph: FlowGraph = {
  entryNodeId: "hello",
  edges: [],
  nodes: [
    {
      id: "hello",
      type: "voice.say",
      text: { en: "{{problem.title}}" },
    },
  ],
};

async function placed(input: {
  variables?: Record<string, string>;
  facts?: { problem: string; system: string };
}) {
  const calls: unknown[] = [];
  const router = createVoiceRouter({
    calls: {
      lastTestCallAt: async () => undefined,
      requestCall: async (call: unknown) => (
        calls.push(call),
        { callId: "call-1" }
      ),
    },
    instanceName: () => "Prod",
    providerConfig: { getActiveId: async () => "p" },
    rpcClientAsUser: async () => ({
      forPlugin: () => ({
        getUserDeliveryChannels: async () => [
          {
            strategyId: "voice.voice",
            userConfig: { phoneNumber: "+4915112345678" },
          },
        ],
      }),
    }),
  } as unknown as VoiceRouterDeps);
  await callRouter({
    procedure: router.testCall,
    input: { graph, ...input },
    as: userPrincipal({
      id: "operator",
      rules: [voiceAccess.callFlow.operate.qualifiedId],
    }),
  });
  return calls[0];
}

describe("a test call", () => {
  it("speaks sample data when no problem is chosen", async () => {
    expect(await placed({})).toMatchObject({
      userId: "operator",
      variables: { "instance.name": "Prod" },
      context: {},
    });
  });

  it("talks about the chosen problem and still calls the caller's own number", async () => {
    const facts = { problem: "p-1", system: "s-1" };
    expect(
      await placed({ variables: { "problem.title": "Disk full" }, facts }),
    ).toMatchObject({
      userId: "operator",
      variables: { "problem.title": "Disk full", "instance.name": "Prod" },
      context: { facts },
    });
  });
});
