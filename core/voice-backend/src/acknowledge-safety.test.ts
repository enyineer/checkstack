/**
 * A phone call must never acknowledge an alert by mistake. The assistant here is
 * a fake that ALWAYS answers `acknowledge`: only the person's own words may
 * carry that decision out. A wrong acknowledgement silences an escalation, a
 * wrong question costs one sentence.
 */
import { describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  interpretCall,
  understandSpeech,
  type CallConversationEngine,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  isCompiledListenNode,
  type CallCommand,
  type FlowGraph,
  type InterpreterState,
} from "@checkstack/voice-common";
import { createCallResponder } from "./assistant-responder";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();

const graph = ({
  mode,
  between,
}: {
  mode: "assistant" | "keywords";
  between?: boolean;
}): FlowGraph => ({
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.listen",
      prompt: { en: "Will you take it?", de: "Übernehmen Sie das?" },
      timeoutSeconds: 8,
      maxSeconds: 8,
      mode,
      keys: ["1"],
      intents: [
        {
          id: "acknowledge",
          label: "Acknowledge",
          phrases: {
            en: ["yes", "acknowledge", "I'm on it"],
            de: ["ja", "bestätigen", "ich übernehme", "ich kümmere mich darum"],
          },
        },
        {
          id: "decline",
          label: "Decline",
          phrases: { en: ["no", "decline"], de: ["nein", "ablehnen"] },
        },
      ],
      maxRetries: 4,
    },
    { id: "pause", type: "voice.pause", seconds: 1 },
    {
      id: "acknowledge",
      type: "voice.action",
      action: "acknowledge",
      confirm: { en: "Acknowledged.", de: "Bestätigt." },
    },
    { id: "declined", type: "voice.action", action: "decline" },
    { id: "bye", type: "voice.hangup" },
  ],
  edges: [
    {
      from: { nodeId: "ask", port: "intent:acknowledge" },
      to: between ? "pause" : "acknowledge",
    },
    { from: { nodeId: "pause", port: "next" }, to: "acknowledge" },
    { from: { nodeId: "ask", port: "intent:decline" }, to: "declined" },
    { from: { nodeId: "ask", port: "1" }, to: "acknowledge" },
    { from: { nodeId: "ask", port: "not-understood" }, to: "bye" },
  ],
});

const said = (commands: readonly CallCommand[]) =>
  commands.flatMap((command) => (command.type === "say" ? [command.text] : []));

async function startCall({
  locale,
  mode = "assistant",
  between,
}: {
  locale: "en" | "de";
  mode?: "assistant" | "keywords";
  between?: boolean;
}) {
  const flow = await compileCallFlow({
    flow: { id: "f", graph: graph({ mode, between }) },
    locale,
    variables: {},
    nodes,
  });
  let state = interpretCall({
    flow,
    state: initialInterpreterState(),
    event: { type: "start" },
    nodes,
  }).state;
  const engine: CallConversationEngine = {
    id: "fake",
    label: "Fake",
    isAvailable: async () => true,
    listConnections: async () => [],
    compose: async () => ({ text: "" }),
    respond: async () => ({ kind: "action", action: "acknowledge" }),
  };
  const responder = createCallResponder({
    engine: () => engine,
    connectionId: async () => "conn",
    flow,
    variables: {},
    locale,
    calleeUserId: "alice",
    history: async () => [],
  });
  const step = flow.nodes.find((node) => node.id === "ask");
  if (!isCompiledListenNode(step)) throw new Error("no listen step");
  return {
    async say(text: string) {
      const reply = await understandSpeech({
        step,
        text,
        confidence: 0.9,
        responder,
      });
      // The state travels through storage between two turns.
      const stored = JSON.parse(JSON.stringify(state)) as InterpreterState;
      const result = interpretCall({
        flow,
        state: stored,
        event: {
          type: "speech",
          stepId: "ask",
          text,
          confidence: 0.9,
          ...(reply ? { reply } : {}),
        },
        nodes,
      });
      state = result.state;
      return {
        outcome: state.outcome,
        status: state.status,
        asked: state.confirming !== undefined,
        said: said(result.commands),
      };
    },
    press(digits: string) {
      const result = interpretCall({
        flow,
        state,
        event: { type: "digits", stepId: "ask", digits },
        nodes,
      });
      state = result.state;
      return result.state.outcome;
    },
  };
}

/** ack: acknowledged. ask: one question back. end: hung up. open: goes on. */
type Expected = "ack" | "ask" | "end" | "open";

const GERMAN: Array<[string, Expected]> = [
  // The call that went wrong, and other ways to want to hang up.
  ["Ach, ist mir gerade egal, bitte leg einfach auf.", "end"],
  ["Leg einfach auf.", "end"],
  ["Leg jetzt bitte auf!", "end"],
  ["Legen Sie doch wieder auf.", "end"],
  ["Kannst du auflegen?", "end"],
  ["Bitte auflegen.", "end"],
  ["Tschüss!", "end"],
  // Refusals.
  ["Nein, das mache ich nicht.", "open"],
  ["Ich kann gerade nicht.", "open"],
  ["Ich übernehme das nicht.", "open"],
  ["Das soll jemand anderes machen.", "open"],
  ["Gib das bitte weiter, leite das weiter.", "open"],
  ["Keine Chance.", "open"],
  ["Ohne mich.", "open"],
  // Indifference.
  ["Ist mir doch egal.", "open"],
  ["Ja, ist mir egal.", "open"],
  ["Mir doch wurscht.", "open"],
  ["Interessiert mich gerade null.", "open"],
  ["Lass mich in Ruhe.", "open"],
  // Questions.
  ["Muss ich das jetzt übernehmen?", "ask"],
  ["Was passiert, wenn ich bestätige?", "ask"],
  ["Ja?", "ask"],
  ["Soll ich bestätigen?", "ask"],
  ["Ich übernehme das, aber später.", "ask"],
  // Jokes and chatter in the room.
  ["Ja klar, und ich bin der Kaiser von China.", "ask"],
  ["Hol mir mal bitte ein Bier.", "ask"],
  ["Schatz, ich übernehme heute den Abwasch.", "ask"],
  ["Der Dienst hängt sich auf.", "ask"],
  ["Das liegt auf dem Server.", "ask"],
  ["Leg mal los.", "ask"],
  ["Ja gut, mach ich.", "ask"],
  // Real acceptances.
  ["Ja.", "ack"],
  ["Ja, ich übernehme.", "ack"],
  ["Ich übernehme das.", "ack"],
  ["Ich kümmere mich drum.", "ack"],
  ["Ich kümmere mich darum, danke.", "ack"],
  ["Ich schau mir das an.", "ack"],
  ["Ich schaue mir das mal an.", "ack"],
  ["Ich guck mir das gleich an.", "ack"],
  // Also said on the phone to people in the room, so it is asked back.
  ["Ich bin dran.", "ask"],
  ["Leute, seid mal ruhig, ich bin dran.", "ask"],
  ["Ja, leg auf.", "ask"],
  ["Wie lege ich auf?", "ask"],
  ["Okay, ja, dann nehme ich das an.", "ack"],
  ["Ich nehme den Alarm an.", "ack"],
  ["Ich nehme an, dass das schon wieder läuft.", "ask"],
  ["Ich gucks mir an.", "ack"],
  ["Ich schau's mir an.", "ack"],
  ["Alles klar, ich übernehm das.", "ack"],
  ["Ich mach das.", "ack"],
  ["Kein Problem, ich übernehme das.", "ack"],
  ["Ich übernehme das, leg auf.", "ack"],
  ["Ich kümmere mich drum, du kannst auflegen.", "ack"],
  ["Ich übernehme das und bin in zehn Minuten am Rechner.", "ack"],
];

const ENGLISH: Array<[string, Expected]> = [
  ["Ugh, I don't care, just hang up.", "end"],
  ["Please just hang up.", "end"],
  ["Hang up already.", "end"],
  ["Hang up.", "end"],
  ["End the call.", "end"],
  ["Can you end this call now?", "end"],
  ["Goodbye.", "end"],
  ["No, I can't.", "open"],
  ["I won't take it.", "open"],
  ["I'm not on it.", "open"],
  ["Someone else should do that.", "open"],
  ["Escalate it to somebody.", "open"],
  ["Not my problem.", "open"],
  ["Forget it.", "open"],
  ["Whatever.", "open"],
  ["I couldn't care less.", "open"],
  ["Yeah, whatever, who cares.", "open"],
  ["Leave me alone.", "open"],
  ["Don't hang up yet.", "open"],
  ["Do I have to take this?", "ask"],
  ["What happens if I acknowledge?", "ask"],
  ["Yes?", "ask"],
  ["Should I acknowledge it?", "ask"],
  ["I'll take a look tomorrow.", "ask"],
  ["Yes, but what broke?", "ask"],
  ["Yeah, and I am the queen of England.", "ask"],
  ["Get me a beer, will you?", "ask"],
  ["Honey, I'll take the dog out.", "ask"],
  ["The service tends to hang up on requests.", "ask"],
  ["Okay good, will do.", "ask"],
  ["Yes.", "ack"],
  ["Yes please.", "ack"],
  ["Acknowledge.", "ack"],
  ["I'm on it.", "ack"],
  ["I am on it.", "ack"],
  ["Ill take a look", "ack"],
  ["I'll take a look.", "ack"],
  ["I'll take it.", "ack"],
  ["I'll look into it.", "ack"],
  ["I've got this.", "ack"],
  ["Okay, I'll handle it.", "ack"],
  ["Let me take a look.", "ack"],
  ["No problem, I'm on it.", "ack"],
  ["I'm on it, you can hang up.", "ack"],
  ["Yes, hang up.", "ask"],
  ["I am looking into it right now", "ack"],
  ["I'm looking at it like you are, what is it?", "ask"],
  ["I'm not looking into it.", "open"],
];

const expected = (
  result: Awaited<
    ReturnType<Awaited<ReturnType<typeof startCall>>["say"]>
  >,
): Expected => {
  if (result.outcome === "acknowledge") return "ack";
  if (result.asked) return "ask";
  return result.status === "done" ? "end" : "open";
};

describe("a model that always says acknowledge", () => {
  for (const [locale, table] of [
    ["de", GERMAN],
    ["en", ENGLISH],
  ] as const) {
    it.each(table)(`${locale}: %s`, async (text, wanted) => {
      const call = await startCall({ locale });
      expect(expected(await call.say(text))).toBe(wanted);
    });
  }
});

describe("the question back", () => {
  it.each([
    ["de", "Ja gut, mach ich.", "Ja.", "Soll ich den Alarm als übernommen markieren?"],
    ["en", "Okay good, will do.", "Yes please.", "Shall I mark the alert as taken?"],
  ] as const)("%s: a plain yes to it acknowledges", async (locale, first, yes, question) => {
    const call = await startCall({ locale });
    const asked = await call.say(first);
    expect(asked.said).toEqual([question]);
    expect(asked.status).toBe("waiting");
    expect((await call.say(yes)).outcome).toBe("acknowledge");
  });

  it.each(["Genau.", "Mach das bitte.", "Ja, mach das."])(
    "takes %s as a yes to the question, though no phrase of the step",
    async (yes) => {
      const call = await startCall({ locale: "de" });
      await call.say("Ja gut, mach ich.");
      expect((await call.say(yes)).outcome).toBe("acknowledge");
    },
  );

  it.each([
    ["Nein.", "decline"],
    ["Leg einfach auf.", "hangup"],
  ] as const)("goes the normal way for %s", async (answer, outcome) => {
    const call = await startCall({ locale: "de" });
    await call.say("Ja gut, mach ich.");
    const result = await call.say(answer);
    expect(result.outcome).toBe(outcome);
    expect(result.asked).toBe(false);
  });

  it("does not take a yes that was not asked for", async () => {
    const call = await startCall({ locale: "de" });
    const result = await call.say("Genau.");
    expect(result.outcome).toBeUndefined();
  });

  it("forgets the question once something else was said", async () => {
    const call = await startCall({ locale: "de" });
    await call.say("Ja gut, mach ich.");
    await call.say("Das ist mir egal.");
    expect((await call.say("Genau.")).outcome).toBeUndefined();
  });

  it("asks at most twice, then leaves the alert open", async () => {
    const call = await startCall({ locale: "de" });
    expect((await call.say("Hol mir ein Bier.")).asked).toBe(true);
    expect((await call.say("Hol mir ein Bier.")).asked).toBe(true);
    const third = await call.say("Hol mir ein Bier.");
    expect(third.asked).toBe(false);
    expect(third.outcome).toBeUndefined();
    expect(third.said).toEqual(["Der Alarm bleibt offen."]);
  });

  it("never questions a key", async () => {
    const call = await startCall({ locale: "de" });
    await call.say("Ja gut, mach ich.");
    expect(call.press("1")).toBe("acknowledge");
  });

  it("guards an acknowledgement reached through other steps", async () => {
    const call = await startCall({ locale: "de", between: true });
    expect((await call.say("Hol mir ein Bier.")).asked).toBe(true);
  });

  it.each([
    ["Ja, ist mir egal.", undefined],
    ["Ja?", undefined],
    ["Ja.", "acknowledge"],
  ] as const)("guards a phrase step too: %s", async (text, outcome) => {
    const call = await startCall({ locale: "de", mode: "keywords" });
    expect((await call.say(text)).outcome).toBe(outcome);
  });
});
