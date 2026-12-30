import { z } from "zod";
import {
  DTMF_KEYS,
  DtmfKeySchema,
  FALLBACK_LOCALE,
  LocaleSchema,
  LocalizedOptionalSchema,
  LocalizedSchema,
  MAX_COMPOSE_BUDGET_SECONDS,
  MAX_COMPOSE_WORDS,
  MAX_TEXT_LENGTH,
  type CompiledFlowNode,
} from "./call-flow";
import { toJsonSchema, requiredMessage } from "@checkstack/common";
import {
  FlowNodeTypeInfoSchema,
  type FlowNodeTypeInfo,
  type PortDeclaration,
} from "./flow-node-type";

/**
 * The configuration, ports and compiled shapes of the six node types the voice
 * plugin itself contributes (`voice.say`, `voice.keypress`, `voice.listen`,
 * `voice.pause`, `voice.action`, `voice.hangup`). They are ordinary node types:
 * `voice-backend` registers them through the same extension point every plugin
 * uses, and `voice-frontend` registers their editors through the same slot. This
 * file only holds the pieces both sides share (schemas and port declarations).
 */

/** The type ids of the built-in node types. */
export const VOICE_NODE_TYPES = {
  say: "voice.say",
  keypress: "voice.keypress",
  listen: "voice.listen",
  pause: "voice.pause",
  action: "voice.action",
  hangup: "voice.hangup",
} as const;
export type VoiceNodeTypeName = keyof typeof VOICE_NODE_TYPES;

// ---------------------------------------------------------------------------
// Ports
// ---------------------------------------------------------------------------

export const PORT_NEXT = "next";
export const PORT_NO_ANSWER = "no-answer";
export const PORT_INVALID = "invalid";
export const PORT_NOT_UNDERSTOOD = "not-understood";

export function intentPort({ intentId }: { intentId: string }): string {
  return `intent:${intentId}`;
}

const NEXT_PORTS: PortDeclaration[] = [
  { source: "fixed", port: PORT_NEXT, label: "Then", kind: "next" },
];
const KEY_PORTS: PortDeclaration = {
  source: "list",
  field: "keys",
  port: "{item}",
  label: "Press {item}",
  kind: "key",
};

export const VOICE_NODE_PORTS = {
  say: NEXT_PORTS,
  pause: NEXT_PORTS,
  keypress: [
    KEY_PORTS,
    {
      source: "fixed",
      port: PORT_NO_ANSWER,
      label: "No answer",
      kind: "no-answer",
    },
    {
      source: "fixed",
      port: PORT_INVALID,
      label: "Other key",
      kind: "invalid",
    },
  ],
  listen: [
    {
      source: "list",
      field: "intents",
      port: "intent:{id}",
      label: "Says: {label}",
      kind: "intent",
    },
    KEY_PORTS,
    {
      source: "fixed",
      port: PORT_NO_ANSWER,
      label: "No answer",
      kind: "no-answer",
    },
    {
      source: "fixed",
      port: PORT_NOT_UNDERSTOOD,
      label: "Not understood",
      kind: "not-understood",
      // Assistant mode says it cannot answer and asks again first.
      endWarning: {
        consequence: "so one misheard answer ends the call",
        unless: { field: "mode", equals: "assistant" },
      },
    },
  ],
  action: [],
  hangup: [],
} as const satisfies Record<VoiceNodeTypeName, readonly PortDeclaration[]>;

// ---------------------------------------------------------------------------
// Configuration schemas (the node fields besides the envelope)
// ---------------------------------------------------------------------------

function hasEnglish(value: Record<string, string> | undefined): boolean {
  return (value?.[FALLBACK_LOCALE] ?? "").trim() !== "";
}

export const SAY_SOURCES = ["fixed", "assistant"] as const;

/**
 * Speak a text. `fixed` (default) speaks `text`. `assistant` has the assistant
 * write the text from `instruction` just before the call; if it is not
 * available (or fails) the REQUIRED `fallback` is spoken instead.
 */
export const SayConfigSchema = z
  .object({
    source: z.enum(SAY_SOURCES).default("fixed"),
    text: LocalizedOptionalSchema.default({}),
    instruction: LocalizedOptionalSchema.optional(),
    maxWords: z.number().int().min(5).max(MAX_COMPOSE_WORDS).optional(),
    fallback: LocalizedOptionalSchema.optional(),
    /** Seconds the assistant gets to write the text before the fallback is spoken. */
    budgetSeconds: z
      .number()
      .int()
      .min(1)
      .max(MAX_COMPOSE_BUDGET_SECONDS)
      .optional(),
  })
  .superRefine((node, ctx) => {
    if (node.source === "fixed" && !hasEnglish(node.text)) {
      ctx.addIssue({
        code: "custom",
        path: ["text"],
        message: requiredMessage({ field: "the English text" }),
      });
    }
    if (node.source === "assistant") {
      if (!hasEnglish(node.instruction)) {
        ctx.addIssue({
          code: "custom",
          path: ["instruction"],
          message: requiredMessage({ field: "the English instruction" }),
        });
      }
      if (!hasEnglish(node.fallback)) {
        ctx.addIssue({
          code: "custom",
          path: ["fallback"],
          message: requiredMessage({ field: "fallback text" }),
        });
      }
    }
  });
export type SayConfig = z.infer<typeof SayConfigSchema>;

const KeysSchema = z
  .array(DtmfKeySchema)
  .max(DTMF_KEYS.length)
  .refine((keys) => new Set(keys).size === keys.length, {
    message: "A key can only be offered once",
  });

export const MAX_RETRIES = 5;

/**
 * Spoken answers one Listen step gives without using up its retries. Past this
 * a further answered question counts as a retry, so a conversation always ends.
 */
export const MAX_SPOKEN_ANSWERS = 8;

/**
 * Ask for a key press. One output per offered key, plus `no-answer` (nothing
 * pressed in time) and `invalid` (a key that is not offered). `maxRetries` is
 * how often the node may be asked AGAIN (by any path that loops back to it);
 * past it the call ends as a timeout.
 */
export const KeypressConfigSchema = z.object({
  prompt: LocalizedSchema,
  keys: KeysSchema.min(1),
  timeoutSeconds: z.number().int().min(1).max(60),
  maxRetries: z.number().int().min(0).max(MAX_RETRIES),
});
export type KeypressConfig = z.infer<typeof KeypressConfigSchema>;

/**
 * One thing the person called can say. `id` is the stable name (also what the
 * assistant picks from); the output port is `intent:<id>`.
 */
export const IntentSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(40)
    .regex(
      /^[a-z0-9][a-z0-9-]*$/,
      "The id of an answer is lowercase letters, digits and hyphens",
    ),
  label: z.string().trim().min(1).max(60),
  /** Phrases per locale, comma-free ("yes", "acknowledge", "I'm on it"). */
  phrases: z.record(LocaleSchema, z.array(z.string().min(1).max(80)).max(30)),
});
export type Intent = z.infer<typeof IntentSchema>;

export const LISTEN_MODES = ["keywords", "assistant"] as const;

/** Longest the person called waits for the speech engine to turn their answer into text. */
export const DEFAULT_TRANSCRIBE_BUDGET_SECONDS = 10;
export const MAX_TRANSCRIBE_BUDGET_SECONDS = 30;
/**
 * Longest the person called waits for the assistant to decide about the
 * transcript. Generous enough for a lookup through a remote model; the caller
 * hears the thinking sound meanwhile.
 */
export const DEFAULT_ASSISTANT_BUDGET_SECONDS = 12;
export const MAX_ASSISTANT_BUDGET_SECONDS = 20;

/**
 * Prompt, then listen to the caller's spoken answer. Keys always work as a
 * fallback. `keywords` maps the transcript to an intent through the phrase
 * lists; `assistant` hands it to the call conversation engine (when one is
 * available) after the cheap keyword matcher found nothing. Outputs: one per
 * intent (`intent:<id>`), one per fallback key, `no-answer` and
 * `not-understood`.
 */
export const ListenConfigSchema = z.object({
  prompt: LocalizedSchema,
  /** Seconds to wait for the person called to start speaking or pressing. */
  timeoutSeconds: z.number().int().min(1).max(60),
  /** Longest answer recorded, in seconds. */
  maxSeconds: z.number().int().min(1).max(30),
  mode: z.enum(LISTEN_MODES),
  keys: KeysSchema,
  intents: z
    .array(IntentSchema)
    .max(10)
    .refine(
      (intents) =>
        new Set(intents.map((intent) => intent.id)).size === intents.length,
      {
        message: "Two answers share one id. Remove one of them and add it again",
      },
    ),
  maxRetries: z.number().int().min(0).max(MAX_RETRIES),
  /** Seconds the speech engine gets to transcribe the answer (default 10): past it the answer is "not heard". */
  transcribeSeconds: z
    .number()
    .int()
    .min(1)
    .max(MAX_TRANSCRIBE_BUDGET_SECONDS)
    .optional(),
  /** Seconds the assistant gets to decide about the transcript (default 12): past it the call says it cannot answer and asks again. */
  assistantSeconds: z
    .number()
    .int()
    .min(1)
    .max(MAX_ASSISTANT_BUDGET_SECONDS)
    .optional(),
});
export type ListenConfig = z.infer<typeof ListenConfigSchema>;

export const PauseConfigSchema = z.object({
  seconds: z.number().int().min(1).max(10),
});
export type PauseConfig = z.infer<typeof PauseConfigSchema>;

export const ACTION_KINDS = ["acknowledge", "escalate", "decline"] as const;
export const ActionKindSchema = z.enum(ACTION_KINDS);
export type ActionKind = z.infer<typeof ActionKindSchema>;

/**
 * An outcome card: it records the callee's decision and ENDS the call after an
 * optional short confirmation. It has no outputs; what the decision does is the
 * meaning of the card, not a setting of it:
 * - `acknowledge`: takes the page (the escalation stops);
 * - `escalate`: moves the page to its next escalation level right away
 *   (the people still being reached at the current level may still acknowledge);
 * - `decline`: only records that the callee declined; the level's timer decides.
 */
export const ActionConfigSchema = z.object({
  action: ActionKindSchema,
  /** Spoken right after the decision is recorded, before the call ends. */
  confirm: LocalizedOptionalSchema.optional(),
});
export type ActionConfig = z.infer<typeof ActionConfigSchema>;

export const HangupConfigSchema = z.object({
  text: LocalizedOptionalSchema.optional(),
});
export type HangupConfig = z.infer<typeof HangupConfigSchema>;

// ---------------------------------------------------------------------------
// Compiled fields (what a provider receives and `enter` reads)
// ---------------------------------------------------------------------------

export const CompiledSayFieldsSchema = z.object({
  /** The fixed text, or the fallback of an assistant-written node. */
  text: z.string().max(MAX_TEXT_LENGTH),
});

export const CompiledKeypressFieldsSchema = z.object({
  prompt: z.string().max(MAX_TEXT_LENGTH),
  timeoutSeconds: z.number().int().min(1).max(60),
  keys: z.array(DtmfKeySchema).max(DTMF_KEYS.length),
  maxRetries: z.number().int().min(0).max(MAX_RETRIES),
});

export const CompiledIntentSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().max(60),
  phrases: z.array(z.string().max(80)).max(30),
});
export type CompiledIntent = z.infer<typeof CompiledIntentSchema>;

export const CompiledListenFieldsSchema = z.object({
  prompt: z.string().max(MAX_TEXT_LENGTH),
  timeoutSeconds: z.number().int().min(1).max(60),
  maxSeconds: z.number().int().min(1).max(30),
  mode: z.enum(LISTEN_MODES),
  keys: z.array(DtmfKeySchema).max(DTMF_KEYS.length),
  /** The things the person called can say, with the phrases of the compiled locale. */
  speech: z.array(CompiledIntentSchema).max(10),
  maxRetries: z.number().int().min(0).max(MAX_RETRIES),
  transcribeSeconds: z
    .number()
    .int()
    .min(1)
    .max(MAX_TRANSCRIBE_BUDGET_SECONDS)
    .default(DEFAULT_TRANSCRIBE_BUDGET_SECONDS),
  assistantSeconds: z
    .number()
    .int()
    .min(1)
    .max(MAX_ASSISTANT_BUDGET_SECONDS)
    .default(DEFAULT_ASSISTANT_BUDGET_SECONDS),
});

export const CompiledPauseFieldsSchema = z.object({
  seconds: z.number().int().min(1).max(10),
});

export const CompiledActionFieldsSchema = z.object({
  action: ActionKindSchema,
  confirm: z.string().max(MAX_TEXT_LENGTH).optional(),
});

export const CompiledHangupFieldsSchema = z.object({
  text: z.string().max(MAX_TEXT_LENGTH).optional(),
});

export type CompiledSayNode = CompiledFlowNode &
  z.infer<typeof CompiledSayFieldsSchema>;
export type CompiledKeypressNode = CompiledFlowNode &
  z.infer<typeof CompiledKeypressFieldsSchema>;
export type CompiledListenNode = CompiledFlowNode &
  z.infer<typeof CompiledListenFieldsSchema>;
export type CompiledPauseNode = CompiledFlowNode &
  z.infer<typeof CompiledPauseFieldsSchema>;
export type CompiledActionNode = CompiledFlowNode &
  z.infer<typeof CompiledActionFieldsSchema>;
export type CompiledHangupNode = CompiledFlowNode &
  z.infer<typeof CompiledHangupFieldsSchema>;

/** True when `node` is a compiled `voice.listen` node (a provider reads its phrases and mode). */
export function isCompiledListenNode(
  node: CompiledFlowNode | undefined,
): node is CompiledListenNode {
  return (
    node?.type === VOICE_NODE_TYPES.listen &&
    CompiledListenFieldsSchema.safeParse(node).success
  );
}

/**
 * The intents a listen node offers (what the assistant may choose from), in
 * the node's order. The interpreter only follows an intent the node lists,
 * which is how an assistant (or a hostile transcript) stays inside the flow
 * the author wrote.
 */
export function offeredIntents({
  node,
}: {
  node: CompiledListenNode;
}): Array<{ id: string; label: string }> {
  return node.speech.map((intent) => ({ id: intent.id, label: intent.label }));
}

// ---------------------------------------------------------------------------
// What the editor and the palette know about each built-in node type
// ---------------------------------------------------------------------------

/**
 * The declarative part of each built-in node type (label, icon, ports, the
 * configuration of a new node, ...). `voice-backend` spreads these into the
 * node types it registers, so the data exists once; tests and the editor tests
 * build their catalog from {@link builtInFlowNodeTypeInfos}.
 */
export const VOICE_NODE_STATIC = {
  say: {
    label: "Say",
    description: "Speak a text.",
    icon: "Volume2",
    category: "speak",
    order: 10,
    asksCaller: false,
    textFields: [
      { field: "text", label: "text" },
      { field: "instruction", label: "instruction" },
      { field: "fallback", label: "fallback" },
    ],
    idBase: "say",
    defaultConfig: { source: "fixed", text: { [FALLBACK_LOCALE]: "" } },
    variants: [],
  },
  keypress: {
    label: "Ask for a key",
    description:
      "Speak a prompt and wait for one key press. One output per key.",
    icon: "Hash",
    category: "ask",
    order: 20,
    asksCaller: true,
    textFields: [{ field: "prompt", label: "prompt" }],
    idBase: "ask",
    defaultConfig: {
      prompt: { [FALLBACK_LOCALE]: "" },
      keys: ["1"],
      timeoutSeconds: 8,
      maxRetries: 2,
    },
    variants: [],
  },
  listen: {
    label: "Listen",
    description:
      "Speak a prompt and listen for a spoken answer; keys still work.",
    icon: "Mic",
    category: "ask",
    order: 30,
    asksCaller: true,
    textFields: [{ field: "prompt", label: "prompt" }],
    idBase: "listen",
    defaultConfig: {
      prompt: { [FALLBACK_LOCALE]: "" },
      timeoutSeconds: 8,
      maxSeconds: 6,
      mode: "keywords",
      keys: ["1"],
      intents: [
        {
          id: "acknowledge",
          label: "Acknowledge",
          phrases: { [FALLBACK_LOCALE]: ["yes", "acknowledge", "I'm on it"] },
        },
        {
          id: "decline",
          label: "Decline",
          phrases: { [FALLBACK_LOCALE]: ["no", "decline"] },
        },
      ],
      maxRetries: 2,
    },
    variants: [],
  },
  pause: {
    label: "Pause",
    description: "Wait a moment.",
    icon: "CirclePause",
    category: "speak",
    order: 40,
    asksCaller: false,
    textFields: [],
    idBase: "pause",
    defaultConfig: { seconds: 1 },
    variants: [],
  },
  action: {
    label: "Action",
    description: "Record the decision of the person called and end the call.",
    icon: "CircleCheck",
    category: "end",
    order: 50,
    asksCaller: false,
    recordsOutcome: { field: "action" },
    textFields: [{ field: "confirm", label: "confirmation" }],
    idBase: "action",
    defaultConfig: {
      action: "acknowledge",
      confirm: { [FALLBACK_LOCALE]: "Acknowledged. Thank you." },
    },
    variants: [
      {
        key: "acknowledge",
        label: "Acknowledge",
        description:
          "The person called takes the problem. The escalation stops. Ends the call.",
        idBase: "acknowledge",
        icon: "CircleCheck",
        config: {
          action: "acknowledge",
          confirm: { [FALLBACK_LOCALE]: "Acknowledged. Thank you." },
        },
        matchFields: ["action"],
      },
      {
        key: "escalate",
        label: "Escalate",
        description:
          "Send the on-call alert to the next escalation step right away. Ends the call.",
        idBase: "escalate",
        icon: "ArrowUpRight",
        config: {
          action: "escalate",
          confirm: {
            [FALLBACK_LOCALE]: "Escalating to the next person. Thank you.",
          },
        },
        matchFields: ["action"],
      },
      {
        key: "decline",
        label: "Decline",
        description:
          "The person called cannot take it. This is only recorded: the on-call alert moves on when the time of its escalation step is over. Ends the call.",
        idBase: "decline",
        icon: "CircleX",
        config: {
          action: "decline",
          confirm: { [FALLBACK_LOCALE]: "Declined." },
        },
        matchFields: ["action"],
      },
    ],
  },
  hangup: {
    label: "Hang up",
    description: "Say goodbye and end the call.",
    icon: "PhoneOff",
    category: "end",
    order: 60,
    asksCaller: false,
    textFields: [{ field: "text", label: "text" }],
    idBase: "bye",
    defaultConfig: { text: { [FALLBACK_LOCALE]: "Goodbye." } },
    variants: [],
  },
} as const;

/**
 * The node type that just ends the call (an optional goodbye, no decision
 * recorded). The editor's "Add hang up node" creates one; the generic editor
 * code names it through this constant, never by its type id.
 */
export const END_CALL_NODE_TYPE = VOICE_NODE_TYPES.hangup;

export const VOICE_NODE_CONFIG_SCHEMAS = {
  say: SayConfigSchema,
  keypress: KeypressConfigSchema,
  listen: ListenConfigSchema,
  pause: PauseConfigSchema,
  action: ActionConfigSchema,
  hangup: HangupConfigSchema,
} as const satisfies Record<VoiceNodeTypeName, z.ZodType>;

/** The built-in node types as the catalog DTOs the editor and the validator work from (what `listFlowNodeTypes` serves for them). */
export function builtInFlowNodeTypeInfos(): FlowNodeTypeInfo[] {
  return (Object.keys(VOICE_NODE_TYPES) as VoiceNodeTypeName[]).map((name) =>
    FlowNodeTypeInfoSchema.parse({
      id: VOICE_NODE_TYPES[name],
      pluginId: "voice",
      ...structuredClone(VOICE_NODE_STATIC[name]),
      ports: structuredClone(VOICE_NODE_PORTS[name]),
      configSchema: toJsonSchema(VOICE_NODE_CONFIG_SCHEMAS[name], {
        io: "input",
      }),
    }),
  );
}
