import { describe, expect, it } from "bun:test";
import {
  compileCallFlow as compileFlow,
  interpretCall,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  type CompiledCallFlow,
  type FlowGraph,
} from "@checkstack/voice-common";
import {
  escapeXml,
  hangupTwiml,
  renderTwiml,
  sayOnceTwiml,
  speechHints,
  twilioLanguage,
} from "./twiml";

import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const compileCallFlow = (
  args: Omit<Parameters<typeof compileFlow>[0], "nodes">,
) => compileFlow({ ...args, nodes });

const action = ({ stepId }: { stepId: string }) =>
  `https://cs.example/api/voice-twilio/hooks/gather?callId=c1&turn=1&step=${stepId}`;

const GRAPH: FlowGraph = {
  entryNodeId: "intro",
  nodes: [
    {
      id: "intro",
      type: "voice.say",
      source: "fixed",
      text: { en: "Alert on {{system.name}} & <friends>." },
    },
    {
      id: "what",
      type: "voice.say",
      source: "assistant",
      text: {},
      instruction: { en: "Describe it" },
      fallback: { en: "Something is wrong with {{system.name}}." },
    },
    { id: "wait", type: "voice.pause", seconds: 2 },
    {
      id: "ask",
      type: "voice.keypress",
      prompt: { en: "Press 1 to acknowledge, 2 to decline." },
      keys: ["1", "2"],
      timeoutSeconds: 8,
      maxRetries: 1,
    },
    {
      id: "say-it",
      type: "voice.listen",
      prompt: { en: "Say acknowledge or decline." },
      timeoutSeconds: 10,
      maxSeconds: 6,
      mode: "keywords",
      keys: ["1"],
      intents: [
        {
          id: "acknowledge",
          label: "Acknowledge",
          phrases: { en: ["acknowledge", "I'm on it"] },
        },
        { id: "decline", label: "Decline", phrases: { en: ["decline", "no"] } },
      ],
      maxRetries: 0,
    },
    {
      id: "ack",
      type: "voice.action",
      action: "acknowledge",
      confirm: { en: "Acknowledged." },
    },
    {
      id: "decline",
      type: "voice.action",
      action: "decline",
    },
    { id: "bye", type: "voice.hangup", text: { en: "Goodbye." } },
  ],
  edges: [
    { from: { nodeId: "intro", port: "next" }, to: "what" },
    { from: { nodeId: "what", port: "next" }, to: "wait" },
    { from: { nodeId: "wait", port: "next" }, to: "ask" },
    { from: { nodeId: "ask", port: "1" }, to: "ack" },
    { from: { nodeId: "ask", port: "2" }, to: "decline" },
    { from: { nodeId: "ask", port: "no-answer" }, to: "say-it" },
    { from: { nodeId: "ask", port: "invalid" }, to: "ask" },
    { from: { nodeId: "say-it", port: "intent:acknowledge" }, to: "ack" },
    { from: { nodeId: "say-it", port: "intent:decline" }, to: "decline" },
    { from: { nodeId: "say-it", port: "1" }, to: "ack" },
  ],
};

function compile({
  graph = GRAPH,
  locale = "en",
}: { graph?: FlowGraph; locale?: string } = {}): Promise<CompiledCallFlow> {
  return compileCallFlow({
    flow: { id: "f", graph },
    locale,
    variables: { "system.name": "Checkout" },
  });
}

function render({
  flow,
  commands,
  voice,
}: {
  flow: CompiledCallFlow;
  commands: Parameters<typeof renderTwiml>[0]["commands"];
  voice?: string;
}) {
  return renderTwiml({ flow, commands, actionUrl: action, voice });
}

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>';

describe("TwiML translation", () => {
  it("say, assistant say (fallback), pause and a key gather", async () => {
    const flow = await compile();
    const { commands } = interpretCall({
      flow,
      state: initialInterpreterState(),
      event: { type: "start" },
      nodes,
    });
    expect(render({ flow, commands })).toBe(
      `${HEAD}<Response>` +
        `<Say voice="Polly.Joanna" language="en-US">Alert on Checkout &amp; &lt;friends&gt;.</Say>` +
        `<Say voice="Polly.Joanna" language="en-US">Something is wrong with Checkout.</Say>` +
        `<Pause length="2"/>` +
        `<Gather input="dtmf" numDigits="1" finishOnKey="" timeout="8" action="https://cs.example/api/voice-twilio/hooks/gather?callId=c1&amp;turn=1&amp;step=ask" method="POST">` +
        `<Say voice="Polly.Joanna" language="en-US">Press 1 to acknowledge, 2 to decline.</Say></Gather>` +
        `<Redirect method="POST">https://cs.example/api/voice-twilio/hooks/gather?callId=c1&amp;turn=1&amp;step=ask&amp;timeout=1</Redirect>` +
        `</Response>`,
    );
  });

  it("speaks a composed text instead of the fallback when the platform composed one", async () => {
    const flow = await compile();
    const state = {
      ...initialInterpreterState(),
      composed: { what: "The checkout API returns errors." },
    };
    const { commands } = interpretCall({
      flow,
      state,
      event: { type: "start" },
      nodes,
    });
    expect(render({ flow, commands })).toContain(
      "The checkout API returns errors.",
    );
    expect(render({ flow, commands })).not.toContain("Something is wrong");
  });

  it("a listen node gathers speech and keys with the phrase hints", async () => {
    const flow = await compile();
    const waiting = {
      ...initialInterpreterState(),
      status: "waiting" as const,
      stepId: "ask",
    };
    // The prompt times out and the flow jumps to the listen step.
    const again = interpretCall({
      flow,
      state: waiting,
      event: { type: "timeout", stepId: "ask" },
      nodes,
    });
    expect(again.commands.map((c) => c.type)).toEqual(["listen"]);
    expect(render({ flow, commands: again.commands })).toBe(
      `${HEAD}<Response>` +
        `<Gather input="speech dtmf" bargeIn="false" numDigits="1" finishOnKey="" timeout="10" speechTimeout="auto" language="en-US" hints="acknowledge, I&apos;m on it, decline, no" action="https://cs.example/api/voice-twilio/hooks/gather?callId=c1&amp;turn=1&amp;step=say-it" method="POST">` +
        `<Say voice="Polly.Joanna" language="en-US">Say acknowledge or decline.</Say></Gather>` +
        `<Redirect method="POST">https://cs.example/api/voice-twilio/hooks/gather?callId=c1&amp;turn=1&amp;step=say-it&amp;timeout=1</Redirect>` +
        `</Response>`,
    );
  });

  it("an acknowledge key speaks the confirmation, reports no TwiML for the outcome, and hangs up", async () => {
    const flow = await compile();
    const waiting = {
      ...initialInterpreterState(),
      status: "waiting" as const,
      stepId: "ask",
    };
    const { commands } = interpretCall({
      flow,
      state: waiting,
      event: { type: "digits", stepId: "ask", digits: "1" },
      nodes,
    });
    expect(commands.map((c) => c.type)).toEqual(["say", "outcome", "hangup"]);
    expect(render({ flow, commands })).toBe(
      `${HEAD}<Response><Say voice="Polly.Joanna" language="en-US">Acknowledged.</Say><Hangup/></Response>`,
    );
  });

  it("an invalid key says so and asks again", async () => {
    const flow = await compile();
    const waiting = {
      ...initialInterpreterState(),
      status: "waiting" as const,
      stepId: "ask",
    };
    const { commands } = interpretCall({
      flow,
      state: waiting,
      event: { type: "digits", stepId: "ask", digits: "7" },
      nodes,
    });
    const twiml = render({ flow, commands });
    expect(twiml).toContain("Sorry, that key is not valid.");
    expect(twiml).toContain('<Gather input="dtmf"');
  });

  it("a hangup node speaks its text then hangs up", async () => {
    const flow = await compile({
      graph: {
        entryNodeId: "bye",
        edges: [],
        nodes: [{ id: "bye", type: "voice.hangup", text: { en: "Goodbye." } }],
      },
    });
    const { commands } = interpretCall({
      flow,
      state: initialInterpreterState(),
      event: { type: "start" },
      nodes,
    });
    expect(render({ flow, commands, voice: "Polly.Matthew" })).toBe(
      `${HEAD}<Response><Say voice="Polly.Matthew" language="en-US">Goodbye.</Say><Hangup/></Response>`,
    );
  });

  it("maps a locale to a Twilio language and a matching default voice", async () => {
    expect(twilioLanguage({ locale: "en" })).toBe("en-US");
    expect(twilioLanguage({ locale: "de" })).toBe("de-DE");
    expect(twilioLanguage({ locale: "en-GB" })).toBe("en-GB");
    expect(twilioLanguage({ locale: "xx" })).toBe("en-US");
    const flow = await compile({
      graph: {
        entryNodeId: "a",
        edges: [],
        nodes: [
          {
            id: "a",
            type: "voice.say",
            source: "fixed",
            text: { en: "Hallo", de: "Hallo Welt" },
          },
        ],
      },
      locale: "de",
    });
    const { commands } = interpretCall({
      flow,
      state: initialInterpreterState(),
      event: { type: "start" },
      nodes,
    });
    expect(render({ flow, commands })).toContain(
      '<Say voice="Polly.Vicki" language="de-DE">Hallo Welt</Say>',
    );
  });

  it("only listens when a further question has no words", async () => {
    const flow = await compile();
    const xml = renderTwiml({
      flow,
      commands: [
        { type: "listen", stepId: "say-it", prompt: "", timeoutSeconds: 10, maxSeconds: 6 },
      ],
      actionUrl: action,
    });
    expect(xml).toMatch(/<Gather input="speech dtmf"[^>]*><\/Gather>/);
    expect(xml).not.toContain("<Say");
  });

  it("pauses first on the document of an answered call, before anything listens", async () => {
    const flow = await compile();
    const { commands } = interpretCall({
      flow,
      state: initialInterpreterState(),
      event: { type: "start" },
      nodes,
    });
    expect(
      renderTwiml({ flow, commands, actionUrl: action, pickedUp: true }),
    ).toStartWith(`${HEAD}<Response><Pause length="1"/><Say`);
    expect(render({ flow, commands })).not.toContain('<Pause length="1"/>');
  });

  it("test-call and hangup documents", async () => {
    expect(sayOnceTwiml({ text: "Hi", language: "en-US" })).toBe(
      `${HEAD}<Response><Pause length="1"/><Say voice="Polly.Joanna" language="en-US">Hi</Say><Hangup/></Response>`,
    );
    expect(hangupTwiml()).toBe(`${HEAD}<Response><Hangup/></Response>`);
  });

  it("escapes markup and drops control characters; hints stay under Twilio's cap", async () => {
    expect(escapeXml({ text: `a<b>&"c"'\u0007` })).toBe(
      "a&lt;b&gt;&amp;&quot;c&quot;&apos;",
    );
    const many = Array.from(
      { length: 200 },
      (_, index) => `phrase number ${index}`,
    );
    expect(speechHints({ phrases: many }).length).toBeLessThanOrEqual(500);
    expect(speechHints({ phrases: ["yes, please", "yes, please", " "] })).toBe(
      "yes  please",
    );
  });
});

describe("speaking over a question", () => {
  const listening = async ({
    prompt,
    bargeIn,
  }: {
    prompt: string;
    bargeIn?: boolean;
  }) => {
    const flow = await compileCallFlow({
      flow: {
        id: "f",
        graph: {
          entryNodeId: "ask",
          nodes: [
            {
              id: "ask",
              type: "voice.listen",
              prompt: { en: prompt },
              timeoutSeconds: 5,
              maxSeconds: 5,
              mode: "keywords",
              keys: ["1"],
              intents: [
                {
                  id: "acknowledge",
                  label: "Acknowledge",
                  phrases: { en: ["acknowledge"] },
                },
              ],
              maxRetries: 1,
            },
          ],
          edges: [],
        },
      },
      locale: "en",
      variables: {},
    });
    return renderTwiml({
      commands: [
        {
          type: "listen",
          stepId: "ask",
          prompt,
          timeoutSeconds: 5,
          maxSeconds: 5,
        },
      ],
      flow,
      actionUrl: () => "https://cs.example/a?x=1",
      bargeIn,
    });
  };

  it("is allowed where the prompt names no phrase of the step", async () => {
    expect(await listening({ prompt: "What can I tell you?" })).not.toContain(
      "bargeIn",
    );
  });

  it("is off when the switch is off", async () => {
    expect(
      await listening({ prompt: "What can I tell you?", bargeIn: false }),
    ).toContain('bargeIn="false"');
  });

  it("is off for a prompt whose echo would answer it", async () => {
    expect(await listening({ prompt: "Say acknowledge." })).toContain(
      'bargeIn="false"',
    );
  });
});
