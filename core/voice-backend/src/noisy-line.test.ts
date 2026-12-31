/**
 * A step not understood twice in a row says that the line is noisy and names
 * its keys, instead of asking openly again.
 */
import { describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  interpretCall,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  type FlowGraph,
  type InterpreterState,
  type SpeechReply,
} from "@checkstack/voice-common";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const builtIn = createBuiltInFlowNodeTypeRegistry();
/** With a step of a plugin that ends the call like the built-in outcome step. */
const nodes: typeof builtIn = Object.assign(Object.create(builtIn), {
  get: (type: string) =>
    builtIn.get(type === "acme.hand-over" ? "voice.action" : type),
});
const NOISY =
  "Ich verstehe Sie gerade schlecht. Drücken Sie bitte die 1 zum Übernehmen oder die 2 zum Ablehnen.";

const graph = ({
  keys,
  outcomeType = "voice.action",
}: {
  keys: string[];
  outcomeType?: string;
}): FlowGraph => ({
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.listen",
      prompt: { de: "Übernehmen Sie?" },
      timeoutSeconds: 8,
      maxSeconds: 8,
      mode: "assistant",
      keys,
      intents: [
        { id: "acknowledge", label: "Acknowledge", phrases: { de: ["ja"] } },
      ],
      maxRetries: 4,
    },
    { id: "ack", type: "voice.action", action: "acknowledge" },
    { id: "no", type: outcomeType, action: "decline" },
  ],
  edges: [
    { from: { nodeId: "ask", port: "intent:acknowledge" }, to: "ack" },
    ...(keys.length > 0
      ? [
          { from: { nodeId: "ask", port: "1" }, to: "ack" },
          { from: { nodeId: "ask", port: "2" }, to: "no" },
        ]
      : []),
    { from: { nodeId: "ask", port: "not-understood" }, to: "ask" },
  ],
});

/** What is said after each of the answers, one after the other. */
async function said({
  replies,
  keys = ["1", "2"],
  outcomeType,
}: {
  replies: Array<SpeechReply | undefined>;
  keys?: string[];
  outcomeType?: string;
}) {
  const flow = await compileCallFlow({
    flow: { id: "f", graph: graph({ keys, ...(outcomeType ? { outcomeType } : {}) }) },
    locale: "de",
    variables: {},
    nodes,
  });
  let state: InterpreterState = interpretCall({
    flow,
    nodes,
    state: initialInterpreterState(),
    event: { type: "start" },
  }).state;
  return replies.map((reply) => {
    const result = interpretCall({
      flow,
      nodes,
      state,
      event: {
        type: "speech",
        stepId: "ask",
        text: "",
        confidence: 0,
        ...(reply ? { reply } : {}),
      },
    });
    state = result.state;
    return result.commands.flatMap((command) =>
      command.type === "say" ? [command.text] : [],
    );
  });
}

const unclear: SpeechReply = {
  kind: "speak",
  text: "Wie bitte?",
  notUnderstood: true,
};

describe("a line too noisy to answer", () => {
  it("names the keys the second time in a row, for words or for nothing heard", async () => {
    for (const second of [
      unclear,
      { kind: "unanswered", reason: "not-understood" } as const,
      undefined,
    ]) {
      const [first, then] = await said({ replies: [second, second] });
      expect(first).not.toContain(NOISY);
      expect(then).toEqual([NOISY]);
    }
  });

  it("names a key that leads to a step of a plugin", async () => {
    const [, then] = await said({
      replies: [undefined, undefined],
      outcomeType: "acme.hand-over",
    });
    expect(then).toEqual([NOISY]);
  });

  it("starts over after an answer that was understood", async () => {
    const [, , after] = await said({
      replies: [
        undefined,
        { kind: "speak", text: "Die API ist langsam." },
        undefined,
      ],
    });
    expect(after).not.toContain(NOISY);
  });

  it("does not blame the line for its own trouble, or name keys a step lacks", async () => {
    const failed = { kind: "unanswered", reason: "connection" } as const;
    expect((await said({ replies: [failed, failed] }))[1]).not.toContain(NOISY);
    expect(
      (await said({ replies: [undefined, undefined], keys: [] }))[1],
    ).not.toContain(NOISY);
  });
});
