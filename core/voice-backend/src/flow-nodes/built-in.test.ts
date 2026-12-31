import { describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  interpretCall,
  previewCallScript,
  validateFlowGraph,
  flowNodeTypeInfoOf,
} from "@checkstack/voice-backend-api";
import {
  MAX_SPOKEN_ANSWERS,
  defaultCallFlowGraph,
  initialInterpreterState,
  type CallCommand,
  type CompiledCallFlow,
  type FlowGraph,
  type FlowNode,
  type InterpreterEvent,
  type InterpreterState,
} from "@checkstack/voice-common";
import { createBuiltInFlowNodeTypeRegistry } from "./registry";

const nodes = createBuiltInFlowNodeTypeRegistry();

type NodeSpec = Record<string, unknown> & { id: string };
const node = (spec: NodeSpec & { type: string }): FlowNode => spec;
const keypress = (overrides: Record<string, unknown> = {}): FlowNode =>
  node({
    id: "ask",
    type: "voice.keypress",
    prompt: { en: "Press 1." },
    keys: ["1", "2"],
    timeoutSeconds: 5,
    maxRetries: 1,
    ...overrides,
  });
const listen = (overrides: Record<string, unknown> = {}): FlowNode =>
  node({
    id: "hear",
    type: "voice.listen",
    prompt: { en: "Can you take it?" },
    timeoutSeconds: 8,
    maxSeconds: 6,
    mode: "keywords",
    keys: ["1"],
    intents: [
      { id: "yes", label: "Yes", phrases: { en: ["yes", "I'm on it"] } },
      { id: "no", label: "No", phrases: { en: ["no", "not now"] } },
    ],
    maxRetries: 1,
    ...overrides,
  });
const ack = node({
  id: "ack",
  type: "voice.action",
  action: "acknowledge",
  confirm: { en: "Thanks." },
});
const decline = node({
  id: "decline",
  type: "voice.action",
  action: "decline",
});
const bye = node({ id: "bye", type: "voice.hangup", text: { en: "Goodbye." } });

const graphOf = ({
  list,
  edges,
}: {
  list: FlowNode[];
  edges: Array<[string, string, string]>;
}): FlowGraph => ({
  entryNodeId: list[0]!.id,
  nodes: list,
  edges: edges.map(([nodeId, port, to]) => ({ from: { nodeId, port }, to })),
});

async function compile({
  graph,
  locale = "en",
}: {
  graph: FlowGraph;
  locale?: string;
}): Promise<CompiledCallFlow> {
  return compileCallFlow({
    flow: { id: "f", graph },
    locale,
    variables: { "system.name": "Checkout" },
    nodes,
  });
}

/** Run events through the interpreter, collecting every command. */
function run({
  flow,
  events,
}: {
  flow: CompiledCallFlow;
  events: InterpreterEvent[];
}): { state: InterpreterState; commands: CallCommand[] } {
  let state = initialInterpreterState();
  const commands: CallCommand[] = [];
  for (const event of events) {
    const result = interpretCall({ flow, state, event, nodes });
    state = result.state;
    commands.push(...result.commands);
  }
  return { state, commands };
}

const start: InterpreterEvent = { type: "start" };
const digits = (value: string, stepId = "ask"): InterpreterEvent => ({
  type: "digits",
  stepId,
  digits: value,
});
const timeout = (stepId = "ask"): InterpreterEvent => ({
  type: "timeout",
  stepId,
});
const speech = (
  text: string,
  extra: Partial<Extract<InterpreterEvent, { type: "speech" }>> = {},
): InterpreterEvent => ({
  type: "speech",
  stepId: "hear",
  text,
  confidence: 0.9,
  ...extra,
});

const menu = (): FlowGraph =>
  graphOf({
    list: [keypress(), ack, decline, bye],
    edges: [
      ["ask", "1", "ack"],
      ["ask", "2", "decline"],
      ["ask", "no-answer", "bye"],
      ["ask", "invalid", "ask"],
    ],
  });

describe("the built-in node types, run through the node type registry", () => {
  it("registers the six node types under the voice plugin's qualified ids", () => {
    expect(nodes.entries().map((entry) => entry.id)).toEqual([
      "voice.say",
      "voice.keypress",
      "voice.listen",
      "voice.pause",
      "voice.action",
      "voice.hangup",
    ]);
    expect(
      new Set(nodes.entries().map((entry) => entry.ownerPluginId)),
    ).toEqual(new Set(["voice"]));
  });

  it("compiles the default flow and walks 1 to an acknowledgement", async () => {
    const flow = await compileCallFlow({
      flow: { id: "f", graph: defaultCallFlowGraph() },
      locale: "en",
      variables: { "problem.title": "Disk full", "system.name": "API" },
      nodes,
    });
    const result = run({ flow, events: [start, digits("1", "alert")] });
    expect(result.commands[0]).toMatchObject({
      type: "gather",
      stepId: "alert",
      prompt: expect.stringContaining("Disk full on API"),
    });
    expect(result.commands).toContainEqual({
      type: "say",
      text: "Acknowledged. Thank you.",
    });
    expect(result.commands.at(-2)).toEqual({
      type: "outcome",
      outcome: "acknowledge",
    });
    expect(result.commands.at(-1)).toEqual({ type: "hangup" });
    expect(result.state).toMatchObject({
      status: "done",
      outcome: "acknowledge",
    });
  });

  describe("keypress", () => {
    it("follows the output of the pressed key", async () => {
      const flow = await compile({ graph: menu() });
      expect(run({ flow, events: [start, digits("2")] }).state.outcome).toBe(
        "decline",
      );
    });

    it("speaks the invalid key message and follows the invalid output", async () => {
      const flow = await compile({ graph: menu() });
      const result = run({ flow, events: [start, digits("7")] });
      expect(result.commands).toContainEqual({
        type: "say",
        text: "Sorry, that key is not valid.",
      });
      // The invalid output loops back to the question: asked a second time.
      expect(
        result.commands.filter((command) => command.type === "gather"),
      ).toHaveLength(2);
      expect(result.state.visits.ask).toBe(2);
    });

    it("ends the call as a timeout once the retries are used up", async () => {
      const graph = graphOf({
        list: [keypress({ maxRetries: 1 }), ack],
        edges: [
          ["ask", "1", "ack"],
          ["ask", "2", "ack"],
          ["ask", "no-answer", "ask"],
          ["ask", "invalid", "ask"],
        ],
      });
      const flow = await compile({ graph });
      const result = run({ flow, events: [start, timeout(), timeout()] });
      expect(result.state).toMatchObject({
        status: "done",
        outcome: "timeout",
      });
      // First ask plus one retry; the third visit never asks.
      expect(
        result.commands.filter((command) => command.type === "gather"),
      ).toHaveLength(2);
    });

    it("treats an empty key as nothing pressed", async () => {
      const flow = await compile({ graph: menu() });
      // The menu sends no-answer to the goodbye node.
      expect(
        run({ flow, events: [start, digits("  ")] }).commands,
      ).toContainEqual({ type: "say", text: "Goodbye." });
    });

    it("ignores spoken answers, events for another node and everything after the call ended", async () => {
      const flow = await compile({ graph: menu() });
      const waiting = run({ flow, events: [start] });
      expect(
        interpretCall({
          flow,
          state: waiting.state,
          event: speech("one", { stepId: "ask" }),
          nodes,
        }).commands,
      ).toEqual([]);
      expect(
        interpretCall({
          flow,
          state: waiting.state,
          event: digits("1", "elsewhere"),
          nodes,
        }).commands,
      ).toEqual([]);
      const done = run({ flow, events: [start, digits("1")] });
      expect(
        interpretCall({ flow, state: done.state, event: digits("2"), nodes })
          .commands,
      ).toEqual([]);
      expect(
        interpretCall({ flow, state: waiting.state, event: start, nodes })
          .commands,
      ).toEqual([]);
    });
  });

  describe("say, pause, action and hangup", () => {
    it("speaks, pauses, records and hangs up in order", async () => {
      const graph = graphOf({
        list: [
          node({
            id: "hello",
            type: "voice.say",
            source: "fixed",
            text: { en: "Hello {{system.name}}." },
          }),
          node({ id: "wait", type: "voice.pause", seconds: 2 }),
          node({
            id: "decide",
            type: "voice.action",
            action: "decline",
            confirm: { en: "Declined." },
          }),
          bye,
        ],
        edges: [
          ["hello", "next", "wait"],
          ["wait", "next", "decide"],
        ],
      });
      const result = run({ flow: await compile({ graph }), events: [start] });
      expect(result.commands).toEqual([
        { type: "say", text: "Hello Checkout." },
        { type: "pause", seconds: 2 },
        { type: "say", text: "Declined." },
        { type: "outcome", outcome: "decline" },
        { type: "hangup" },
      ]);
    });

    it("speaks the text an assistant composed instead of the fallback", async () => {
      const graph = graphOf({
        list: [
          node({
            id: "s",
            type: "voice.say",
            source: "assistant",
            text: {},
            instruction: { en: "Describe it." },
            fallback: { en: "Fallback." },
          }),
        ],
        edges: [],
      });
      const flow = await compile({ graph });
      expect(flow.nodes[0]).toMatchObject({
        text: "Fallback.",
        compose: {
          instruction: "Describe it.",
          maxWords: 40,
          budgetSeconds: 4,
        },
      });
      expect(run({ flow, events: [start] }).commands[0]).toEqual({
        type: "say",
        text: "Fallback.",
      });
      expect(
        run({
          flow,
          events: [{ type: "start", composed: { s: "The API is down." } }],
        }).commands[0],
      ).toEqual({
        type: "say",
        text: "The API is down.",
      });
    });

    it("ends as a hang up when an output has no connection, and as a timeout when no-answer has none", async () => {
      const unconnected = graphOf({
        list: [
          node({
            id: "s",
            type: "voice.say",
            source: "fixed",
            text: { en: "Hi." },
          }),
        ],
        edges: [],
      });
      expect(
        run({ flow: await compile({ graph: unconnected }), events: [start] })
          .state.outcome,
      ).toBe("hangup");
      const silent = graphOf({ list: [keypress()], edges: [] });
      expect(
        run({
          flow: await compile({ graph: silent }),
          events: [start, timeout()],
        }).state.outcome,
      ).toBe("timeout");
    });

    it("a decision an action recorded wins over a later hang up", async () => {
      const flow = await compile({ graph: menu() });
      const { state } = run({
        flow,
        events: [start, digits("1"), { type: "hangup" }],
      });
      expect(state.outcome).toBe("acknowledge");
    });

    it("reports a hang up of the callee before any decision as a hangup", async () => {
      const flow = await compile({ graph: menu() });
      expect(
        run({ flow, events: [start, { type: "hangup" }] }).state,
      ).toMatchObject({ status: "done", outcome: "hangup" });
    });

    it("stops a loop through nodes that never wait", async () => {
      const graph = graphOf({
        list: [
          node({ id: "a", type: "voice.pause", seconds: 1 }),
          node({ id: "b", type: "voice.pause", seconds: 1 }),
        ],
        edges: [
          ["a", "next", "b"],
          ["b", "next", "a"],
        ],
      });
      const result = run({ flow: await compile({ graph }), events: [start] });
      expect(result.state).toMatchObject({ status: "done", outcome: "hangup" });
    });

    it("ends the call when a node's type is no longer installed", async () => {
      const flow = await compile({ graph: menu() });
      const gone = {
        ...flow,
        nodes: flow.nodes.map((candidate) =>
          candidate.id === "ask"
            ? { ...candidate, type: "gone.node" }
            : candidate,
        ),
      };
      expect(run({ flow: gone, events: [start] }).state).toMatchObject({
        status: "done",
        outcome: "hangup",
      });
    });
  });

  describe("listen", () => {
    const flow = async (overrides: Record<string, unknown> = {}) =>
      compile({
        graph: graphOf({
          list: [listen(overrides), ack, decline, bye],
          edges: [
            ["hear", "intent:yes", "ack"],
            ["hear", "intent:no", "decline"],
            ["hear", "1", "ack"],
            ["hear", "no-answer", "bye"],
            ["hear", "not-understood", "hear"],
          ],
        }),
      });

    it("maps a transcript to an intent through its phrases", async () => {
      expect(
        run({ flow: await flow(), events: [start, speech("yes I'm on it")] })
          .state.outcome,
      ).toBe("acknowledge");
      expect(
        run({ flow: await flow(), events: [start, speech("not now")] }).state
          .outcome,
      ).toBe("decline");
    });

    it("asks the listen command with the prompt and times", async () => {
      expect(run({ flow: await flow(), events: [start] }).commands[0]).toEqual({
        type: "listen",
        stepId: "hear",
        prompt: "Can you take it?",
        timeoutSeconds: 8,
        maxSeconds: 6,
      });
    });

    it("says not understood for an answer no phrase matches, and for a low confidence match", async () => {
      const unclear = run({
        flow: await flow(),
        events: [start, speech("banana")],
      });
      expect(unclear.commands).toContainEqual({
        type: "say",
        text: "Sorry, I didn't catch that.",
      });
      expect(unclear.state.visits.hear).toBe(2);
      const doubtful = run({
        flow: await flow(),
        events: [start, speech("yes", { confidence: 0.1 })],
      });
      expect(doubtful.state.outcome).not.toBe("acknowledge");
    });

    it("accepts its fallback keys, and treats a key it does not offer as not understood", async () => {
      expect(
        run({ flow: await flow(), events: [start, digits("1", "hear")] }).state
          .outcome,
      ).toBe("acknowledge");
      const other = run({
        flow: await flow(),
        events: [start, digits("5", "hear")],
      });
      expect(other.commands).toContainEqual({
        type: "say",
        text: "Sorry, that key is not valid.",
      });
      expect(other.state.visits.hear).toBe(2);
    });

    it("follows an intent the assistant chose only when the node offers it", async () => {
      const assistant = await flow({ mode: "assistant" });
      expect(
        run({
          flow: assistant,
          events: [
            start,
            speech("hmm", { reply: { kind: "intent", intent: "no" } }),
          ],
        }).state.outcome,
      ).toBe("decline");
      const hostile = run({
        flow: assistant,
        events: [
          start,
          speech("hmm", {
            reply: { kind: "intent", intent: "delete-everything" },
          }),
        ],
      });
      expect(hostile.commands).toContainEqual({
        type: "say",
        text: "Sorry, I didn't catch that.",
      });
    });

    it("speaks the assistant's short answer and asks the follow-up without using up a retry", async () => {
      const assistant = await flow({ mode: "assistant", maxRetries: 1 });
      const result = run({
        flow: assistant,
        events: [
          start,
          speech("what is wrong", {
            reply: { kind: "speak", text: "The checkout is down." },
          }),
        ],
      });
      expect(result.commands).toContainEqual({
        type: "say",
        text: "The checkout is down.",
      });
      expect(
        result.commands.filter((command) => command.type === "listen"),
      ).toHaveLength(2);
      expect(result.state.visits.hear).toBe(1);
      expect(result.state.answers).toEqual({ hear: 1 });
      expect(result.commands.at(-1)).toMatchObject({
        type: "listen",
        prompt: "Anything else? Just say it, or press a key.",
      });
    });

    it.each([
      "Do you want to take it, or shall I pass it on?",
      "Möchten Sie das Problem übernehmen oder soll ich es weiterleiten?",
    ])("asks no second question after an answer that ends with one: %s", async (text) => {
      const assistant = await flow({ mode: "assistant", maxRetries: 1 });
      const asked = speech("and now", { reply: { kind: "speak", text } });
      const first = run({ flow: assistant, events: [start, asked] });
      expect(first.commands.at(-1)).toMatchObject({ type: "listen" });
      expect(first.commands.at(-1)).not.toMatchObject({
        prompt: "Anything else? Just say it, or press a key.",
      });
      // It was not given, so the next plain answer still gets it.
      const then = run({
        flow: assistant,
        events: [
          start,
          asked,
          speech("why", { reply: { kind: "speak", text: "Because." } }),
        ],
      });
      expect(then.commands.at(-1)).toMatchObject({
        prompt: "Anything else? Just say it, or press a key.",
      });
    });

    it("counts answered questions as retries after many of them, so a call always ends", async () => {
      const assistant = await flow({ mode: "assistant", maxRetries: 1 });
      const question = speech("why", {
        reply: { kind: "speak", text: "Because." },
      });
      const asked = (answers: number) =>
        run({
          flow: assistant,
          events: [start, ...Array.from({ length: answers }, () => question)],
        });
      expect(asked(10).state.status).toBe("waiting");
      expect(asked(MAX_SPOKEN_ANSWERS + 1).state.status).toBe("waiting");
      expect(asked(MAX_SPOKEN_ANSWERS + 2).state.status).toBe("done");
    });

    it("says it cannot answer and asks again, and leaves through not understood only after the retries", async () => {
      const assistant = await flow({ mode: "assistant", maxRetries: 1 });
      const failed = speech("why is it down", {
        reply: { kind: "unanswered", reason: "budget" },
      });
      const once = run({ flow: assistant, events: [start, failed] });
      expect(once.state.status).toBe("waiting");
      expect(once.commands).toContainEqual({
        type: "say",
        text: "Sorry, something went wrong on my side. Please ask me again.",
      });
      // The sentence already invites them to ask: nothing is appended.
      expect(once.commands.at(-1)).toMatchObject({ prompt: "" });
      const twice = run({ flow: assistant, events: [start, failed, failed] });
      expect(twice.commands).toContainEqual({
        type: "say",
        text: "Something went wrong again, sorry.",
      });
      // Out of retries: it leaves as "Not understood", never as silence.
      expect(twice.state.stepId).not.toBe("hear");
    });

    it("compiles the phrases of the call's locale, falling back to English", async () => {
      const german = await compile({
        graph: graphOf({
          list: [
            listen({
              intents: [
                {
                  id: "yes",
                  label: "Ja",
                  phrases: { en: ["yes"], de: ["ja"] },
                },
              ],
            }),
          ],
          edges: [],
        }),
        locale: "de",
      });
      expect(german.nodes[0]).toMatchObject({
        speech: [{ id: "yes", label: "Ja", phrases: ["ja"] }],
      });
      const french = await compile({
        graph: graphOf({
          list: [
            listen({
              intents: [{ id: "yes", label: "Oui", phrases: { en: ["yes"] } }],
            }),
          ],
          edges: [],
        }),
        locale: "fr",
      });
      expect(french.nodes[0]).toMatchObject({ speech: [{ phrases: ["yes"] }] });
    });

    it("compiles the platform default time budgets, and a node's own", async () => {
      expect(
        (await compile({ graph: graphOf({ list: [listen()], edges: [] }) }))
          .nodes[0],
      ).toMatchObject({ transcribeSeconds: 10, assistantSeconds: 12 });
      expect(
        (
          await compile({
            graph: graphOf({
              list: [listen({ transcribeSeconds: 20, assistantSeconds: 12 })],
              edges: [],
            }),
          })
        ).nodes[0],
      ).toMatchObject({ transcribeSeconds: 20, assistantSeconds: 12 });
    });
  });

  describe("validation and preview against the registry", () => {
    it("accepts the default flow", async () => {
      expect(
        await validateFlowGraph({ graph: defaultCallFlowGraph(), nodes }),
      ).toEqual({ errors: [], warnings: [], valid: true });
    });

    it("rejects out-of-bounds configuration of a node, pinned on the node", async () => {
      const graph = {
        ...menu(),
        nodes: [keypress({ maxRetries: 9 }), ack, decline, bye],
      };
      const result = await validateFlowGraph({ graph, nodes });
      expect(
        result.errors.find((issue) => issue.code === "node-config"),
      ).toMatchObject({ nodeId: "ask" });
    });

    it("bounds the time budgets of the assistant parts", async () => {
      const bad = async (overrides: Record<string, unknown>) =>
        (
          await validateFlowGraph({
            graph: graphOf({ list: [listen(overrides)], edges: [] }),
            nodes,
          })
        ).errors.some((issue) => issue.code === "node-config");
      expect(await bad({ transcribeSeconds: 0 })).toBe(true);
      expect(await bad({ assistantSeconds: 21 })).toBe(true);
      const say = node({
        id: "s",
        type: "voice.say",
        source: "assistant",
        instruction: { en: "x" },
        fallback: { en: "y" },
        budgetSeconds: 16,
      });
      expect(
        (
          await validateFlowGraph({
            graph: graphOf({ list: [say], edges: [] }),
            nodes,
          })
        ).errors.some((issue) => issue.code === "node-config"),
      ).toBe(true);
    });

    it("previews every node, with the outputs of each", async () => {
      const lines = await previewCallScript({
        flow: { id: "f", graph: defaultCallFlowGraph() },
        locale: "en",
        nodes,
      });
      expect(lines.map((line) => line.stepId)).toEqual([
        "alert",
        "acknowledge",
        "escalate",
        "hangup",
      ]);
      expect(lines[0]).toMatchObject({ kind: "Asks" });
      expect(lines[0]?.text).toContain("High error rate on Checkout API");
      expect(lines[0]?.outputs?.map((output) => output.port)).toEqual([
        "1",
        "2",
        "9",
        "no-answer",
        "invalid",
      ]);
      expect(lines[0]?.outputs?.[0]).toMatchObject({
        label: "Press 1",
        goesTo: "goes to Acknowledge",
      });
      // An outcome card ends the call: it has no outputs.
      expect(lines[1]?.outputs ?? []).toEqual([]);
    });

    it("previews an assistant-written node as its fallback, and an unfinished node as such", async () => {
      const graph = graphOf({
        list: [
          node({
            id: "s",
            type: "voice.say",
            source: "assistant",
            text: {},
            instruction: { en: "x" },
            fallback: { en: "Fallback." },
          }),
          node({ id: "t", type: "voice.say", source: "fixed", text: {} }),
        ],
        edges: [],
      });
      const lines = await previewCallScript({
        flow: { id: "f", graph },
        locale: "en",
        nodes,
      });
      expect(lines[0]).toMatchObject({
        kind: "Says",
        text: "Fallback.",
        fallback: true,
      });
      expect(lines[1]).toMatchObject({ kind: "Not complete yet" });
    });
  });
});

describe("the listen node's catalog entry", () => {
  it("tells the editor to warn when Not understood ends the call", () => {
    const entry = createBuiltInFlowNodeTypeRegistry()
      .entries()
      .find((candidate) => candidate.id === "voice.listen")!;
    const port = flowNodeTypeInfoOf({ entry }).ports.find(
      (candidate) => candidate.port === "not-understood",
    );
    expect(port).toMatchObject({
      endWarning: { unless: { field: "mode", equals: "assistant" } },
    });
  });
});
