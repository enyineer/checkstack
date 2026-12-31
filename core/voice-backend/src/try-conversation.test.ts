import { describe, expect, it } from "bun:test";
import {
  callRouter,
  callRouterError,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import type { CallConversationEngine } from "@checkstack/voice-backend-api";
import {
  voiceAccess,
  type FlowGraph,
  type TryConversationInput,
} from "@checkstack/voice-common";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";
import { createVoiceRouter, type VoiceRouterDeps } from "./router";
import { tryConversationTurn } from "./try-conversation";

const nodes = createBuiltInFlowNodeTypeRegistry();

const graph: FlowGraph = {
  entryNodeId: "announce",
  nodes: [
    {
      id: "announce",
      type: "voice.say",
      text: { en: "{{problem.title}}." },
    },
    {
      id: "ask",
      type: "voice.listen",
      prompt: { en: "Say acknowledge, or ask me." },
      timeoutSeconds: 8,
      maxSeconds: 8,
      mode: "assistant",
      assistantSeconds: 1,
      keys: ["1"],
      intents: [
        { id: "acknowledge", label: "Acknowledge", phrases: { en: ["yes"] } },
      ],
      maxRetries: 2,
    },
    { id: "bye", type: "voice.hangup" },
  ],
  edges: [
    { from: { nodeId: "announce", port: "next" }, to: "ask" },
    { from: { nodeId: "ask", port: "intent:acknowledge" }, to: "bye" },
  ],
};

const base: TryConversationInput = {
  graph,
  stepId: "ask",
  variables: { "problem.title": "Web shop is down" },
};

function engine(
  respond: CallConversationEngine["respond"],
): CallConversationEngine {
  return {
    id: "fake",
    label: "Fake",
    isAvailable: async () => true,
    listConnections: async () => [],
    compose: async () => ({ text: "" }),
    respond,
  };
}

const turn = ({
  input,
  respond = async () => ({ kind: "speak", text: "Since noon." }),
  connectionId = "c",
}: {
  input: TryConversationInput;
  respond?: CallConversationEngine["respond"];
  connectionId?: string | null;
}) =>
  tryConversationTurn({
    input,
    nodes,
    engine: () => engine(respond),
    connectionId: async () => connectionId ?? undefined,
    userId: "alice",
  });

describe("tryConversationTurn", () => {
  it("starts with what the call says first, then answers turn by turn with the history", async () => {
    const start = await turn({ input: base });
    expect(start.said).toEqual([
      "Web shop is down.",
      "Say acknowledge, or ask me.",
    ]);
    expect(start.ended).toBe(false);

    const seen: Array<Parameters<CallConversationEngine["respond"]>[0]> = [];
    const respond: CallConversationEngine["respond"] = async (args) => {
      seen.push(args);
      return { kind: "speak", text: `Answer ${seen.length}.` };
    };
    const first = await turn({
      input: { ...base, state: start.state, transcript: "Since when?" },
      respond,
    });
    expect(first).toMatchObject({ handled: "answered", ended: false });
    expect(first.said[0]).toBe("Answer 1.");
    expect(first.said[1]).toContain("Anything else?");
    const second = await turn({
      input: { ...base, state: first.state, transcript: "And what else?" },
      respond,
    });
    expect(second.said).toEqual(["Answer 2."]);
    expect(seen[1]!.history.map((entry) => entry.text)).toContain("Since when?");
    expect(seen[1]).toMatchObject({
      calleeUserId: "alice",
      prompt: "Say acknowledge, or ask me.",
      locale: "en",
      variables: { "problem.title": "Web shop is down" },
      allowedActions: ["acknowledge"],
    });
  });

  it("matches the step's phrases without asking the assistant, and ends", async () => {
    let asked = 0;
    const result = await turn({
      input: { ...base, transcript: "yes" },
      respond: async () => (asked++, { kind: "none" }),
    });
    expect(result).toMatchObject({
      handled: "phrase-match",
      chosen: "Acknowledge",
      ended: true,
    });
    expect(asked).toBe(0);
  });

  it("says why there is no answer, with the details", async () => {
    const result = await turn({
      input: { ...base, transcript: "What is wrong?" },
      respond: async ({ observe }) => {
        observe?.(() => ({
          totalMs: 5,
          requests: [{ ms: 5, error: { status: 401, message: "Wrong key" } }],
          tools: [],
          dropped: [],
          problem: { kind: "request", status: 401, message: "Wrong key" },
        }));
        throw new Error("Wrong key");
      },
    });
    expect(result).toMatchObject({
      handled: "no-answer",
      reason: "the AI request failed with HTTP 401: Wrong key",
    });
    expect(result.details?.requests).toHaveLength(1);
  });

  it("reports how far it got when the time is up", async () => {
    const result = await turn({
      input: { ...base, transcript: "What is wrong?" },
      respond: ({ observe }) => {
        observe?.(() => ({
          totalMs: 900,
          requests: [{ ms: 900, running: true }],
          tools: [],
          dropped: [],
        }));
        return new Promise(() => {});
      },
    });
    expect(result.reason).toContain("Model request 1 was still running");
  });

  it("says when no AI connection is chosen", async () => {
    const result = await turn({
      input: { ...base, transcript: "What is wrong?" },
      connectionId: null,
    });
    expect(result.handled).toBe("not-heard");
    expect(result.reason).toContain("No AI connection");
  });

  it("refuses a step that is no assistant listen step", async () => {
    await expect(turn({ input: { ...base, stepId: "bye" } })).rejects.toThrow(
      "assistant mode",
    );
  });
});

describe("tryConversation procedure", () => {
  const router = (seen: string[]) =>
    createVoiceRouter({
      flows: {} as never,
      flowNodes: nodes,
      // Writes nothing: any use of the call service would throw.
      calls: {} as never,
      speech: {
        status: async () => ({ available: false, engineId: null }),
        conversationEngine: () =>
          engine(async ({ calleeUserId }) => {
            seen.push(calleeUserId);
            return { kind: "speak", text: "Since noon." };
          }),
      },
      assistantSettings: { connectionId: async () => "c" },
      rpcClientAsUser: async () => ({
        forPlugin: () => ({
          getUserDeliveryChannels: async () => [
            {
              strategyId: "voice.voice",
              userConfig: { timeZone: "Europe/Berlin" },
            },
          ],
        }),
      }),
      calleeTimeZone: async ({
        channelTimeZone,
      }: {
        channelTimeZone?: string;
      }) => (seen.push(`zone ${channelTimeZone}`), channelTimeZone),
    } as unknown as VoiceRouterDeps);
  const input = { ...base, transcript: "Since when?" };

  it("runs as the person who asks, for someone who may operate flows", async () => {
    const seen: string[] = [];
    const result = await callRouter({
      procedure: router(seen).tryConversation,
      input,
      as: userPrincipal({
        id: "operator",
        rules: [voiceAccess.callFlow.operate.qualifiedId],
      }),
    });
    expect(result.handled).toBe("answered");
    // In the zone they set for their phone channel, like their calls.
    expect(seen.toSorted()).toEqual(["operator", "zone Europe/Berlin"]);
  });

  it.each([
    ["somebody who may only read flows", [voiceAccess.callFlow.read.qualifiedId]],
    ["somebody without any access", []],
  ])("refuses %s", async (_who, rules) => {
    const seen: string[] = [];
    const error = await callRouterError({
      procedure: router(seen).tryConversation,
      input,
      as: userPrincipal({ id: "other", rules }),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
    expect(seen).toEqual([]);
  });
});

describe("who reads a call's details", () => {
  const record = {
    callId: "call-1",
    userId: "alice",
    notificationId: null,
    providerId: "p",
    toAddress: "+10000000000",
    status: "completed",
    outcome: null,
    digits: [],
    timeline: [
      {
        status: "assistant",
        at: "2026-01-01T00:00:00.000Z",
        detail: "answered",
        details: { totalMs: 1, requests: [], tools: [], dropped: [] },
      },
    ],
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  };
  const router = createVoiceRouter({
    calls: { getRecord: async () => record },
  } as unknown as VoiceRouterDeps);
  const read = (id: string) =>
    callRouter({
      procedure: router.getCall,
      input: { callId: "call-1" },
      as: userPrincipal({
        id,
        rules: [voiceAccess.callFlow.operate.qualifiedId, "*"],
      }),
    });

  it("is only the person the call was placed to, whatever else they may do", async () => {
    expect((await read("alice"))?.timeline[0]!.details).toBeDefined();
    expect(await read("admin")).toBeNull();
  });
});
