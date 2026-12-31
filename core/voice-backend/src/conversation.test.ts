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
  variables = {},
}: {
  answers: Answer[];
  questions: string[];
  variables?: Record<string, string>;
}) {
  const flow = await compileCallFlow({
    flow: { id: "f", graph },
    locale: "en",
    variables,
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
      expect(call.said).toContain(
        "Sorry, something went wrong on my side. Please ask me again.",
      );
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
      "no answer after 2.5 s: it took longer than the 1 second this step allows.",
    ]);
  });
});

describe("a conversation that goes on", () => {
  const speak = (text: string): Answer => async () => ({ kind: "speak", text });
  const FOLLOW_UP = "Anything else? Just say it, or press a key.";

  it("lasts through ten questions and asks 'anything else' only once", async () => {
    const questions = Array.from({ length: 10 }, (_, i) => `Question ${i}?`);
    const call = await converse({
      answers: questions.map((_, i) => speak(`Answer number ${i}.`)),
      questions,
    });
    expect(call.state.status).toBe("waiting");
    expect(call.histories).toHaveLength(10);
    expect(call.said.filter((text) => text.startsWith("Answer"))).toHaveLength(10);
    expect(
      call.state.history!.filter((entry) => entry.text === FOLLOW_UP),
    ).toHaveLength(1);
    expect(call.record.interpreterState).toEqual(call.state);
  });

  it("does not let answered questions add up to the retry limit with failures between them", async () => {
    const answers: Answer[] = [];
    for (let i = 0; i < 6; i++) answers.push(ANSWERS.error!, speak(`Fine ${i}.`));
    const call = await converse({
      answers,
      questions: answers.map((_, i) => `Question ${i}?`),
    });
    expect(call.state.status).toBe("waiting");
    expect(call.histories).toHaveLength(12);
  });

  it("says something else when it fails twice in a row, with what the call is about and the keys", async () => {
    const call = await converse({
      answers: [ANSWERS.error!, ANSWERS.error!, ANSWERS.error!],
      questions: ["One?", "Two?", "Three?"],
      variables: { "problem.title": "Jellyfin is down." },
    });
    expect(call.said.slice(1)).toEqual([
      "Sorry, something went wrong on my side. Please ask me again.",
      "Something went wrong again, sorry. This call is about: Jellyfin is down.",
      "You can also use the keys.",
      "Sorry, something went wrong on my side. Please ask me again.",
    ]);
    expect(call.state.status).toBe("waiting");
  });

  it("says that it did not understand, not that something broke, and never the same twice", async () => {
    const unclear: Answer = async () => ({
      kind: "none",
      reason: "not-understood",
    });
    const call = await converse({
      answers: [unclear, unclear],
      questions: ["Blub?", "Blub blub?"],
    });
    expect(call.said).toContain("Sorry, I didn't catch that.");
    expect(call.said).toContain(
      "Sorry, I still didn't catch that. Could you say it in other words?",
    );
    expect(call.said).not.toContain(
      "Sorry, something went wrong on my side. Please ask me again.",
    );
  });

  it("keeps the keys working after the follow-up was said", async () => {
    const call = await converse({
      answers: [speak("It is down."), speak("Since noon.")],
      questions: ["What?", "Since when?"],
    });
    const next = interpretCall({
      flow: call.record.compiledFlow,
      state: call.state,
      event: { type: "digits", stepId: "ask", digits: "1" },
      nodes,
    });
    expect(next.state.status).toBe("done");
  });
});

describe("a German call with a continuation and an interruption", () => {
  const at = new Date().toISOString();

  it("keeps one caller entry per turn, what was heard of the answer, and notes on the timeline", async () => {
    const flow = await compileCallFlow({
      flow: {
        id: "f",
        graph: {
          entryNodeId: "ask",
          nodes: [
            {
              id: "ask",
              type: "voice.listen",
              prompt: { de: "Was möchten Sie wissen?" },
              timeoutSeconds: 8,
              maxSeconds: 8,
              mode: "assistant",
              keys: ["1"],
              intents: [
                {
                  id: "acknowledge",
                  label: "Acknowledge",
                  phrases: { de: ["ich übernehme"] },
                },
              ],
              maxRetries: 4,
            },
            { id: "ack", type: "voice.action", action: "acknowledge" },
          ],
          edges: [
            { from: { nodeId: "ask", port: "intent:acknowledge" }, to: "ack" },
          ],
        },
      },
      locale: "de",
      variables: {},
      nodes,
    });
    const answer = "Jellyfin antwortet mit 503. Seit zwölf Uhr steigen die Fehler.";
    let state = initialInterpreterState();
    let record: CallStateInput = {
      status: "placing",
      outcome: null,
      digits: [],
      timeline: [],
      interpreterState: initialInterpreterState(),
      compiledFlow: flow,
    };
    const local = (event: InterpreterEvent) => {
      state = interpretCall({ flow, state, event, nodes }).state;
    };
    const report = (event: CallEvent) => {
      record = { ...record, ...applyCallEvent({ call: record, event, nodes }) };
    };
    local({ type: "start" });
    report({ type: "answered", callId: "c", at });
    // "Was ist das Problem ... und seit wann?" arrives as ONE turn.
    const first = {
      stepId: "ask",
      text: "Was ist das Problem und seit wann?",
      confidence: 0.9,
      reply: { kind: "speak" as const, text: answer },
    };
    local({ type: "speech", ...first });
    report({
      type: "speech",
      callId: "c",
      at,
      ...first,
      turn: { continued: 1, stoppedRequests: 1 },
    });
    // The caller speaks over the answer after its first sentence.
    const cutOff = { said: answer, heard: "Jellyfin antwortet mit 503." };
    const second = {
      stepId: "ask",
      text: "ich übernehme",
      confidence: 0.9,
    };
    local({ type: "speech", ...second, cutOff });
    report({ type: "speech", callId: "c", at, ...second, turn: { cutOff } });

    expect(record.interpreterState).toEqual(state);
    const history = state.history ?? [];
    expect(history.filter((entry) => entry.speaker === "caller")).toHaveLength(2);
    expect(history).toContainEqual({
      speaker: "assistant",
      text: "Jellyfin antwortet mit 503.",
      interrupted: true,
    });
    expect(history.map((entry) => entry.text)).not.toContain(answer);
    const heard = record.timeline
      .filter((entry) => entry.status === "speech")
      .map((entry) => entry.detail);
    expect(heard[0]).toBe(
      'heard "Was ist das Problem und seit wann?"; the caller went on 1 time, 1 model request stopped',
    );
    expect(heard[1]).toBe('heard "ich übernehme"; the caller spoke over the call');
    expect(record.outcome).toBe("acknowledge");
  });

  it("does not acknowledge a taken-back phrase of an earlier part", async () => {
    const flow = await compileCallFlow({
      flow: { id: "f", graph },
      locale: "en",
      variables: {},
      nodes,
    });
    let state = initialInterpreterState();
    state = interpretCall({ flow, state, event: { type: "start" }, nodes }).state;
    const result = interpretCall({
      flow,
      state,
      nodes,
      event: {
        type: "speech",
        stepId: "ask",
        text: "yes no wait escalate",
        matchText: "no wait escalate",
        confidence: 0.9,
      },
    });
    expect(result.state.outcome).not.toBe("acknowledge");
  });
});
