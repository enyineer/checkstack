import { Versioned } from "@checkstack/common";
import { endsWithQuestion, saysStillOpen } from "./questions";
import {
  defineFlowNodeType,
  type FlowNodeAnswer,
  type FlowNodeEventStep,
  type FlowNodeTypeDefinition,
} from "@checkstack/voice-backend-api";
import {
  CompiledActionFieldsSchema,
  CompiledHangupFieldsSchema,
  CompiledKeypressFieldsSchema,
  CompiledListenFieldsSchema,
  CompiledPauseFieldsSchema,
  CompiledSayFieldsSchema,
  DEFAULT_ASSISTANT_BUDGET_SECONDS,
  DEFAULT_COMPOSE_BUDGET_SECONDS,
  DEFAULT_COMPOSE_MAX_WORDS,
  DEFAULT_TRANSCRIBE_BUDGET_SECONDS,
  FALLBACK_LOCALE,
  PORT_INVALID,
  PORT_NEXT,
  PORT_NOT_UNDERSTOOD,
  PORT_NO_ANSWER,
  VOICE_NODE_CONFIG_SCHEMAS,
  VOICE_NODE_PORTS,
  VOICE_NODE_STATIC,
  intentPort,
  matchSpeech,
  type CallCommand,
} from "@checkstack/voice-common";

/**
 * The six node types the voice plugin itself contributes. They are ordinary
 * node types: registered through `flowNodeTypeExtensionPoint` exactly like a
 * plugin's, with nothing the platform knows about them by name. The static part
 * (labels, ports, defaults, ...) is shared with the editor through
 * `@checkstack/voice-common`.
 */

function sayCommand({ text }: { text: string | undefined }): CallCommand[] {
  return text && text.trim() !== "" ? [{ type: "say", text }] : [];
}

/** The key a `digits` answer presses: its first character, empty when nothing was pressed. */
function pressedKey({
  event,
}: {
  event: Extract<FlowNodeAnswer, { type: "digits" }>;
}): string {
  return event.digits.trim().charAt(0);
}

const sayNodeType = defineFlowNodeType({
  id: "say",
  ...VOICE_NODE_STATIC.say,
  config: new Versioned({ version: 1, schema: VOICE_NODE_CONFIG_SCHEMAS.say }),
  ports: VOICE_NODE_PORTS.say,
  compiled: CompiledSayFieldsSchema,
  // An assistant-written node speaks its fallback when the assistant is unavailable.
  spokenTexts: ({ config }) => [
    config.source === "assistant" ? config.fallback : config.text,
  ],
  compile: ({ config, ctx }) =>
    config.source === "assistant"
      ? {
          text: ctx.render({ text: config.fallback }),
          compose: {
            instruction: ctx.render({ text: config.instruction }),
            maxWords: config.maxWords ?? DEFAULT_COMPOSE_MAX_WORDS,
            budgetSeconds:
              config.budgetSeconds ?? DEFAULT_COMPOSE_BUDGET_SECONDS,
          },
        }
      : { text: ctx.render({ text: config.text }) },
  enter: ({ node, ctx }) => ({
    kind: "leave",
    port: PORT_NEXT,
    commands: sayCommand({ text: ctx.composed ?? node.text }),
  }),
  describe: ({ node }) => ({
    kind: "Says",
    text: node.text,
    spoken: true,
    ...(node.compose ? { fallback: true } : {}),
  }),
});

const pauseNodeType = defineFlowNodeType({
  id: "pause",
  ...VOICE_NODE_STATIC.pause,
  config: new Versioned({
    version: 1,
    schema: VOICE_NODE_CONFIG_SCHEMAS.pause,
  }),
  ports: VOICE_NODE_PORTS.pause,
  compiled: CompiledPauseFieldsSchema,
  compile: ({ config }) => ({ seconds: config.seconds }),
  enter: ({ node }) => ({
    kind: "leave",
    port: PORT_NEXT,
    commands: [{ type: "pause", seconds: node.seconds }],
  }),
  describe: ({ node }) => ({ kind: "Waits", text: `Pauses for ${node.seconds} seconds` }),
});

/** What an outcome step does, in words (never the raw outcome value). */
const ACTION_DESCRIPTION: Record<string, string> = {
  acknowledge: "Acknowledges the on-call alert",
  decline: "Declines the on-call alert",
  escalate: "Escalates to the next step of the escalation policy",
};

const actionNodeType = defineFlowNodeType({
  id: "action",
  ...VOICE_NODE_STATIC.action,
  config: new Versioned({
    version: 1,
    schema: VOICE_NODE_CONFIG_SCHEMAS.action,
  }),
  ports: VOICE_NODE_PORTS.action,
  compiled: CompiledActionFieldsSchema,
  spokenTexts: ({ config }) => [config.confirm],
  compile: ({ config, ctx }) => {
    const confirm = ctx.render({ text: config.confirm });
    return { action: config.action, ...(confirm ? { confirm } : {}) };
  },
  // Say the confirmation and end the call with the decision (an outcome card is terminal).
  enter: ({ node }) => ({
    kind: "end",
    commands: sayCommand({ text: node.confirm }),
    outcome: node.action,
  }),
  describe: ({ node }) => {
    const decision = ACTION_DESCRIPTION[node.action] ?? "Ends the call";
    return {
      kind: "Ends the call",
      text: node.confirm ? `${decision} and says "${node.confirm}"` : decision,
    };
  },
});

const hangupNodeType = defineFlowNodeType({
  id: "hangup",
  ...VOICE_NODE_STATIC.hangup,
  config: new Versioned({
    version: 1,
    schema: VOICE_NODE_CONFIG_SCHEMAS.hangup,
  }),
  ports: VOICE_NODE_PORTS.hangup,
  compiled: CompiledHangupFieldsSchema,
  spokenTexts: ({ config }) => [config.text],
  compile: ({ config, ctx }) => {
    const text = ctx.render({ text: config.text });
    return text ? { text } : {};
  },
  enter: ({ node }) => ({
    kind: "end",
    commands: sayCommand({ text: node.text }),
    outcome: "hangup",
  }),
  describe: ({ node }) =>
    node.text
      ? { kind: "Hangs up", text: node.text, spoken: true }
      : { kind: "Hangs up", text: "Without saying anything" },
});

const keypressNodeType = defineFlowNodeType({
  id: "keypress",
  ...VOICE_NODE_STATIC.keypress,
  config: new Versioned({
    version: 1,
    schema: VOICE_NODE_CONFIG_SCHEMAS.keypress,
  }),
  ports: VOICE_NODE_PORTS.keypress,
  compiled: CompiledKeypressFieldsSchema,
  spokenTexts: ({ config }) => [config.prompt],
  compile: ({ config, ctx }) => ({
    prompt: ctx.render({ text: config.prompt }),
    timeoutSeconds: config.timeoutSeconds,
    keys: config.keys,
    maxRetries: config.maxRetries,
  }),
  // The first ask plus `maxRetries` more: past that the call ends as a timeout.
  enter: ({ node }) => ({
    kind: "wait",
    maxVisits: node.maxRetries + 1,
    command: {
      type: "gather",
      stepId: node.id,
      prompt: node.prompt,
      timeoutSeconds: node.timeoutSeconds,
      maxDigits: 1,
    },
  }),
  onEvent: ({ node, event, ctx }): FlowNodeEventStep => {
    if (event.type !== "digits") return { kind: "ignore" };
    const key = pressedKey({ event });
    if (key === "") return { kind: "leave", port: PORT_NO_ANSWER };
    if (node.keys.includes(key)) return { kind: "leave", port: key };
    return {
      kind: "leave",
      port: PORT_INVALID,
      commands: sayCommand({ text: ctx.messages.invalidKey }),
    };
  },
  describe: ({ node }) => ({ kind: "Asks", text: node.prompt, spoken: true }),
});

const listenNodeType = defineFlowNodeType({
  id: "listen",
  ...VOICE_NODE_STATIC.listen,
  config: new Versioned({
    version: 1,
    schema: VOICE_NODE_CONFIG_SCHEMAS.listen,
  }),
  ports: VOICE_NODE_PORTS.listen,
  compiled: CompiledListenFieldsSchema,
  spokenTexts: ({ config }) => [config.prompt],
  compile: ({ config, ctx }) => ({
    prompt: ctx.render({ text: config.prompt }),
    timeoutSeconds: config.timeoutSeconds,
    maxSeconds: config.maxSeconds,
    mode: config.mode,
    keys: config.keys,
    speech: config.intents.map((intent) => ({
      id: intent.id,
      label: intent.label,
      phrases:
        intent.phrases[ctx.locale] ?? intent.phrases[FALLBACK_LOCALE] ?? [],
    })),
    maxRetries: config.maxRetries,
    transcribeSeconds:
      config.transcribeSeconds ?? DEFAULT_TRANSCRIBE_BUDGET_SECONDS,
    assistantSeconds:
      config.assistantSeconds ?? DEFAULT_ASSISTANT_BUDGET_SECONDS,
  }),
  enter: ({ node }) => ({
    kind: "wait",
    maxVisits: node.maxRetries + 1,
    command: {
      type: "listen",
      stepId: node.id,
      prompt: node.prompt,
      timeoutSeconds: node.timeoutSeconds,
      maxSeconds: node.maxSeconds,
    },
  }),
  onEvent: ({ node, event, ctx }): FlowNodeEventStep => {
    const notUnderstood: FlowNodeEventStep = {
      kind: "leave",
      port: PORT_NOT_UNDERSTOOD,
      commands: sayCommand({ text: ctx.messages.notUnderstood }),
    };
    if (event.type === "digits") {
      const key = pressedKey({ event });
      if (key === "") return { kind: "leave", port: PORT_NO_ANSWER };
      if (node.keys.includes(key)) return { kind: "leave", port: key };
      return {
        kind: "leave",
        port: PORT_NOT_UNDERSTOOD,
        commands: sayCommand({ text: ctx.messages.invalidKey }),
      };
    }
    // The assistant's decision (assistant mode). It can only pick an intent the
    // node itself offers; anything else is treated like an answer not understood.
    // A chosen intent also counts in a phrase step: the provider matched it on
    // the part of a joined turn that says what the caller wants now.
    if (
      event.reply !== undefined &&
      (node.mode === "assistant" || event.reply.kind === "intent")
    ) {
      if (event.reply.kind === "end") {
        // Nobody acknowledged: hanging up must not sound as if it settled this.
        const goodbye = event.reply.text ?? ctx.messages.goodbye;
        const open =
          ctx.outcome !== "acknowledge" && !saysStillOpen({ text: goodbye });
        return {
          kind: "end",
          commands: sayCommand({
            text: open ? `${ctx.messages.stillOpen} ${goodbye}` : goodbye,
          }),
        };
      }
      if (event.reply.kind === "speak" && event.reply.notUnderstood) {
        const said = sayCommand({ text: event.reply.text });
        return {
          kind: "ask-again",
          commands: said,
          prompt: "",
          failed: true,
          misheard: true,
          exhausted: { port: PORT_NOT_UNDERSTOOD, commands: said },
        };
      }
      if (event.reply.kind === "speak") {
        // Speak the short answer, then listen. The follow-up question is asked
        // once per call: repeated after every answer it sounds like a phone menu.
        // An answered question does not use up a retry.
        const followUp =
          node.keys.length > 0
            ? ctx.messages.followUpWithKeys
            : ctx.messages.followUp;
        // An answer that ends with a question already asks the person to
        // speak: a second question right after it is one too many. It is not
        // asked for this turn, so it does not count as given either.
        const asked =
          ctx.conversation?.followedUp === true ||
          endsWithQuestion({ text: event.reply.text });
        return {
          kind: "ask-again",
          commands: sayCommand({ text: event.reply.text }),
          prompt: asked ? "" : followUp,
          answered: true,
        };
      }
      if (event.reply.kind === "unanswered") {
        // Something was said and heard: say honestly what happened, never the
        // same sentence twice in a row, and only give up after the retries.
        const again = (ctx.conversation?.unanswered ?? 0) % 2 === 1;
        const { messages } = ctx;
        let text: string;
        if (event.reply.reason === "not-understood")
          text = again ? messages.notUnderstoodAgain : messages.notUnderstood;
        else
          text = again
            ? messages.technicalFailureAgain
            : messages.technicalFailure;
        const sorry = [
          ...sayCommand({ text }),
          ...(again && node.keys.length > 0
            ? sayCommand({ text: messages.keysHint })
            : []),
        ];
        return {
          kind: "ask-again",
          commands: sorry,
          prompt: "",
          failed: true,
          misheard: event.reply.reason === "not-understood",
          exhausted: { port: PORT_NOT_UNDERSTOOD, commands: sorry },
        };
      }
      const { intent } = event.reply;
      return node.speech.some((offered) => offered.id === intent)
        ? { kind: "leave", port: intentPort({ intentId: intent }) }
        : notUnderstood;
    }
    const matched = matchSpeech({
      text: event.matchText ?? event.text,
      confidence: event.confidence,
      rules: node.speech,
    });
    return matched
      ? { kind: "leave", port: intentPort({ intentId: matched.id }) }
      : notUnderstood;
  },
  describe: ({ node }) => ({
    kind: "Asks and listens",
    text: node.prompt,
    spoken: true,
  }),
});

/** The node types the voice plugin registers for itself, in palette order. */
export const builtInFlowNodeTypes: readonly FlowNodeTypeDefinition[] = [
  sayNodeType,
  keypressNodeType,
  listenNodeType,
  pauseNodeType,
  actionNodeType,
  hangupNodeType,
];
