/**
 * The two questions of a real test call, replayed: an announced failure, then
 * "What is the issue with Jellifen?" and "Where is this error coming from?".
 * The provider's in-process run and the platform's replay of its events must
 * reach the same state, history included.
 */
import { describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  interpretCall,
  understandSpeech,
  type CallConversationEngine,
  type CallConversationReply,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  isCompiledListenNode,
  type CallCommand,
  type CallEvent,
  type FlowGraph,
  type InterpreterEvent,
} from "@checkstack/voice-common";
import { createCallResponder } from "./assistant-responder";
import { applyCallEvent, type CallStateInput } from "./call-state";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const OPENING = "Jellyfin fails its HTTP check with status 503.";

const graph: FlowGraph = {
  entryNodeId: "announce",
  nodes: [
    { id: "announce", type: "voice.say", text: { en: OPENING } },
    {
      id: "ask",
      type: "voice.listen",
      prompt: { en: "Press 1 or say acknowledge. You can also ask me." },
      timeoutSeconds: 8,
      maxSeconds: 8,
      mode: "assistant",
      assistantSeconds: 1,
      keys: ["1"],
      intents: [
        { id: "acknowledge", label: "Acknowledge", phrases: { en: ["yes"] } },
        { id: "escalate", label: "Escalate", phrases: { en: ["escalate"] } },
      ],
      maxRetries: 4,
    },
    { id: "bye", type: "voice.hangup" },
  ],
  edges: [
    { from: { nodeId: "announce", port: "next" }, to: "ask" },
    { from: { nodeId: "ask", port: "not-understood" }, to: "bye" },
  ],
};

type Answer = () => Promise<CallConversationReply>;

const ANSWERS: Record<string, Answer> = {
  prose: async () => ({ kind: "speak", text: "It answers with status 503." }),
  none: async () => ({ kind: "none" }),
  timeout: () => new Promise(() => {}),
  error: async () => {
    throw new Error("connect ECONNREFUSED");
  },
};

async function converse({
  answers,
  questions,
}: {
  answers: Answer[];
  questions: string[];
}) {
  const flow = await compileCallFlow({
    flow: { id: "f", graph },
    locale: "en",
    variables: {},
    nodes,
  });
  const histories: string[][] = [];
  const engine: CallConversationEngine = {
    id: "fake",
    label: "Fake",
    isAvailable: async () => true,
    listConnections: async () => [],
    compose: async () => ({ text: "" }),
    respond: async ({ history }) => {
      histories.push(history.map((entry) => `${entry.speaker}: ${entry.text}`));
      return (answers[histories.length - 1] ?? ANSWERS.none!)();
    },
  };
  // The durable record, as another pod would see it.
  let record: CallStateInput = {
    status: "placing",
    outcome: null,
    digits: [],
    timeline: [],
    interpreterState: initialInterpreterState(),
    compiledFlow: flow,
  };
  const responder = createCallResponder({
    engine: () => engine,
    connectionId: async () => "conn",
    flow,
    variables: { "system.name": "Jellyfin" },
    locale: "en",
    calleeUserId: "alice",
    history: async () => record.interpreterState.history ?? [],
  });
  const commands: CallCommand[] = [];
  let state = initialInterpreterState();
  const local = (event: InterpreterEvent) => {
    const result = interpretCall({ flow, state, event, nodes });
    state = result.state;
    commands.push(...result.commands);
  };
  const report = (event: CallEvent) => {
    record = { ...record, ...applyCallEvent({ call: record, event, nodes }) };
  };
  const at = new Date().toISOString();
  local({ type: "start" });
  report({ type: "answered", callId: "c", at });
  for (const text of questions) {
    if (state.status !== "waiting") break;
    const step = flow.nodes.find((node) => node.id === state.stepId);
    if (!isCompiledListenNode(step)) throw new Error("not listening");
    const reply = await understandSpeech({
      step,
      text,
      confidence: 0.9,
      responder,
    });
    const speech = { stepId: step.id, text, confidence: 0.9, reply };
    local({ type: "speech", ...speech });
    report({
      type: "speech",
      callId: "c",
      at,
      timing: { recognitionMs: 800, answerMs: 2500 },
      ...speech,
    });
  }
  const said = commands.flatMap((command) =>
    command.type === "say" ? [command.text] : [],
  );
  return { state, record, histories, said };
}

const QUESTIONS = [
  "What is the issue with Jellifen?",
  "Where is this error coming from?",
];

describe("a spoken conversation", () => {
  it("answers both questions, knowing what was said before", async () => {
    const call = await converse({
      answers: [ANSWERS.prose!, ANSWERS.prose!],
      questions: QUESTIONS,
    });
    expect(call.state.status).toBe("waiting");
    expect(call.histories[1]).toContain(`call: ${OPENING}`);
    expect(call.histories[1]).toContain(`caller: ${QUESTIONS[0]}`);
    expect(call.histories[1]).toContain(
      "assistant: It answers with status 503.",
    );
    expect(call.record.interpreterState).toEqual(call.state);
  });

  it.each(["none", "timeout", "error"])(
    "says it cannot answer and keeps listening when the assistant gives %s",
    async (kind) => {
      const call = await converse({
        answers: [ANSWERS[kind]!, ANSWERS[kind]!],
        questions: QUESTIONS,
      });
      expect(call.said).toContain("Sorry, I don't have an answer to that right now.");
      expect(call.said).not.toContain("Sorry, I didn't catch that.");
      expect(call.state.status).toBe("waiting");
      expect(call.record.interpreterState).toEqual(call.state);
    },
  );

  it("shows on the timeline what the assistant did and how long it took", async () => {
    const call = await converse({
      answers: [ANSWERS.prose!, ANSWERS.timeout!],
      questions: QUESTIONS,
    });
    expect(
      call.record.timeline
        .filter((entry) => ["speech", "assistant"].includes(entry.status))
        .map((entry) => entry.detail),
    ).toEqual([
      `heard "${QUESTIONS[0]}" (speech recognition took 0.8 s)`,
      'answered after 2.5 s: "It answers with status 503."',
      `heard "${QUESTIONS[1]}" (speech recognition took 0.8 s)`,
      "no answer after 2.5 s: it took longer than the 1 second it has",
    ]);
  });
});
