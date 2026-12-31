/**
 * Ending a call in words, through the responder and the interpreter: what a
 * real call did wrong ("Auf Wiederhören!", and then it went on asking).
 */
import { describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  interpretCall,
  understandSpeech,
  type CallConversationReply,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  isCompiledListenNode,
  type FlowGraph,
} from "@checkstack/voice-common";
import { createCallResponder } from "./assistant-responder";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const graph: FlowGraph = {
  entryNodeId: "ask",
  edges: [],
  nodes: [
    {
      id: "ask",
      type: "voice.listen",
      prompt: { de: "Übernehmen Sie?" },
      timeoutSeconds: 8,
      maxSeconds: 8,
      mode: "assistant",
      assistantSeconds: 1,
      keys: [],
      intents: [
        { id: "acknowledge", label: "Acknowledge", phrases: { de: ["ja"] } },
      ],
      maxRetries: 2,
    },
  ],
};

async function turn({
  transcript,
  reply,
}: {
  transcript: string;
  reply?: CallConversationReply;
}) {
  const flow = await compileCallFlow({
    flow: { id: "f", graph },
    locale: "de",
    variables: {},
    nodes,
  });
  let asked = 0;
  const responder = createCallResponder({
    engine: () => ({
      id: "fake",
      label: "Fake",
      isAvailable: async () => true,
      listConnections: async () => [],
      compose: async () => ({ text: "" }),
      respond: async () => {
        asked++;
        return reply ?? { kind: "none" };
      },
    }),
    connectionId: async () => "c",
    flow,
    variables: {},
    locale: "de",
    calleeUserId: "alice",
    history: async () => [],
  });
  const step = flow.nodes[0]!;
  if (!isCompiledListenNode(step)) throw new Error("not a listen step");
  const speech = await understandSpeech({
    step,
    text: transcript,
    confidence: 1,
    responder,
  });
  const started = interpretCall({
    flow,
    state: initialInterpreterState(),
    event: { type: "start" },
    nodes,
  });
  const result = interpretCall({
    flow,
    state: started.state,
    event: {
      type: "speech",
      stepId: "ask",
      text: transcript,
      confidence: 1,
      reply: speech,
    },
    nodes,
  });
  return { speech, result, asked };
}

const hangsUpSaying = (text: string) => [
  { type: "say" as const, text },
  { type: "outcome" as const, outcome: "hangup" as const },
  { type: "hangup" as const },
];

describe("ending a call in words", () => {
  it("hangs up on a plain goodbye without asking the assistant, saying the alert stays open", async () => {
    const { result, asked } = await turn({ transcript: "Leg auf." });
    expect(asked).toBe(0);
    expect(result.commands).toEqual(
      hangsUpSaying("Der Alarm bleibt offen. Auf Wiederhören."),
    );
    expect(result.state).toMatchObject({ status: "done", outcome: "hangup" });
  });

  it("says the assistant's goodbye and does not acknowledge", async () => {
    const { result } = await turn({
      transcript: "Nein, will ich nicht. Lass gut sein.",
      reply: { kind: "end", text: "Alles klar, bis bald." },
    });
    expect(result.commands).toEqual(
      hangsUpSaying("Der Alarm bleibt offen. Alles klar, bis bald."),
    );
    expect(result.state.outcome).toBe("hangup");
  });

  it("does not say twice that the alert stays open", async () => {
    const { result } = await turn({
      transcript: "Ich will nicht mehr",
      reply: { kind: "end", text: "Gut, der Alarm bleibt offen. Tschüss." },
    });
    expect(result.commands).toEqual(
      hangsUpSaying("Gut, der Alarm bleibt offen. Tschüss."),
    );
  });

  it("hangs up when the assistant only said goodbye and the person asked for it", async () => {
    const { speech, result } = await turn({
      transcript: "Nein, will ich nicht. Bitte leg auf.",
      reply: {
        kind: "speak",
        text: "Dann beende ich das Gespräch. Auf Wiederhören!",
      },
    });
    expect(speech?.kind).toBe("end");
    expect(result.commands.at(-1)).toEqual({ type: "hangup" });
  });

  it("goes on without the goodbye when the person did not ask for one", async () => {
    const { speech, result } = await turn({
      transcript: "Wie lange ist das schon so?",
      reply: { kind: "speak", text: "Seit zehn Minuten. Auf Wiederhören!" },
    });
    expect(speech).toMatchObject({ kind: "speak", text: "Seit zehn Minuten." });
    expect(result.state.status).toBe("waiting");
  });

  it("says the text of an unclear answer and counts it as not understood", async () => {
    const { result } = await turn({
      transcript: "Hol mir mal bitte ein Bier.",
      reply: {
        kind: "speak",
        text: "Meinten Sie den Server?",
        notUnderstood: true,
      },
    });
    expect(result.commands).toEqual([
      { type: "say", text: "Meinten Sie den Server?" },
      expect.objectContaining({ type: "listen", prompt: "" }),
    ]);
    expect(result.state.unanswered).toBe(1);
    expect(result.state.answers?.["ask"] ?? 0).toBe(0);
  });
});
