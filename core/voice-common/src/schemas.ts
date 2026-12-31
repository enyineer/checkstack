import { CallSampleFields } from "./call-facts";
import { AssistantDetailsSchema } from "./assistant-details";
import { z } from "zod";
import { PhoneCheckStageSchema } from "./call-failure";
import {
  FlowGraphSchema,
  CallFlowNameSchema,
  CallFlowScopeSchema,
  FlowLanguageSchema,
} from "./call-flow";
import { CallOutcomeSchema } from "./call-events";

const IdSchema = z.string().min(1).max(64);

/** A flow in the list: no graph, just what the list shows. */
export const CallFlowSummarySchema = z.object({
  id: IdSchema,
  name: z.string().max(120),
  scope: CallFlowScopeSchema,
  isDefault: z.boolean(),
  language: FlowLanguageSchema,
  nodeCount: z.number().int().min(0).max(100),
  updatedAt: z.string().max(40),
});
export type CallFlowSummary = z.infer<typeof CallFlowSummarySchema>;

export const StoredCallFlowSchema = z.object({
  id: IdSchema,
  name: z.string().max(120),
  scope: CallFlowScopeSchema,
  isDefault: z.boolean(),
  language: FlowLanguageSchema,
  graph: FlowGraphSchema,
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
});
export type StoredCallFlow = z.infer<typeof StoredCallFlowSchema>;

export const CreateCallFlowInputSchema = z.object({
  name: CallFlowNameSchema.describe("Display name of the flow."),
  graph: FlowGraphSchema.describe(
    "The call flow graph: nodes, the edges between their outputs, and the entry node.",
  ),
  isDefault: z
    .boolean()
    .optional()
    .describe("Make this the default flow of its scope (the team, or global)."),
  teamId: IdSchema.optional().describe(
    "Owning team. Omit for a global flow (needs the global manage rule).",
  ),
  language: FlowLanguageSchema.optional().describe(
    "The language calls of this flow speak and listen in (default en). Every text of the graph must exist in it, keyed by the same code.",
  ),
});
export type CreateCallFlowInput = z.infer<typeof CreateCallFlowInputSchema>;

export const UpdateCallFlowInputSchema = z.object({
  id: IdSchema.describe("The flow id."),
  name: CallFlowNameSchema.optional(),
  graph: FlowGraphSchema.optional(),
  isDefault: z.boolean().optional(),
  language: FlowLanguageSchema.optional().describe(
    "Change the flow's language; the texts must then exist in it.",
  ),
});
export type UpdateCallFlowInput = z.infer<typeof UpdateCallFlowInputSchema>;

export const VoiceProviderInfoSchema = z.object({
  id: IdSchema,
  displayName: z.string().max(120),
  active: z.boolean(),
  configured: z.boolean(),
  supportsTest: z.boolean(),
  /** Checkstack itself speaks on this provider's calls (SIP): it needs a text-to-speech engine installed or connected. */
  usesPlatformSpeech: z.boolean().default(false),
});
export type VoiceProviderInfo = z.infer<typeof VoiceProviderInfoSchema>;

/** Whether the active provider can place calls; `broken` only while it cannot. */
export const ProviderHealthSchema = z.object({
  broken: z
    .object({
      providerId: IdSchema,
      providerName: z.string().max(120),
      stage: PhoneCheckStageSchema,
      reason: z.string().max(500),
      since: z.string().max(40),
      failedAlertCalls: z.number().int().min(0),
      /** The open problem, when one exists. */
      problemId: z.string().max(64).optional(),
    })
    .optional(),
});
export type ProviderHealth = z.infer<typeof ProviderHealthSchema>;

export const ProviderConfigViewSchema = z.object({
  providerId: IdSchema,
  displayName: z.string().max(120),
  /** JSON schema of the provider's config, for the generic form. */
  schema: z.record(z.string().max(100), z.unknown()),
  /** Stored config with every secret removed; undefined when never saved. */
  config: z.record(z.string().max(100), z.unknown()).optional(),
  /** Names of the secret fields that hold a stored value (their values are never sent). */
  /** Dotted paths of the secrets that hold a stored value. */
  storedSecretFields: z.array(z.string().max(500)).max(500),
});

export const CALL_STATUSES = [
  "queued",
  "placing",
  "ringing",
  "answered",
  "completed",
  "no_answer",
  "busy",
  "failed",
] as const;
export const CallStatusSchema = z.enum(CALL_STATUSES);
export type CallStatus = z.infer<typeof CallStatusSchema>;

export const CallRecordSchema = z.object({
  callId: IdSchema,
  notificationId: z.string().max(64).nullable(),
  providerId: z.string().max(64),
  to: z.string().max(320),
  status: CallStatusSchema,
  outcome: CallOutcomeSchema.nullable(),
  digits: z.array(z.string().max(32)).max(50),
  timeline: z
    .array(
      z.object({
        status: z.string().max(32),
        at: z.string().max(40),
        detail: z.string().max(500).optional(),
        /** What the call assistant did, behind the one-line `detail`. */
        details: AssistantDetailsSchema.optional(),
      }),
    )
    .max(100),
  createdAt: z.string().max(40),
});
export type CallRecord = z.infer<typeof CallRecordSchema>;

export const TestCallInputSchema = z.object({
  graph: FlowGraphSchema.describe("The (draft) flow graph to run."),
  providerId: IdSchema.optional().describe(
    "Provider to use; defaults to the active one.",
  ),
  language: FlowLanguageSchema.optional().describe(
    "The language of the draft flow (default en).",
  ),
  variables: CallSampleFields.variables
    .optional()
    .describe(
      "Call variables of a real problem, as for trying a conversation. Without them the call speaks sample data.",
    ),
  facts: CallSampleFields.facts,
});

/** Whether spoken answers and the call assistant can run right now. */
export const VoiceSpeechStatusSchema = z.object({
  /** Speech to text for `listen` nodes; keys and phrases fall back to keys when not ready. */
  recognition: z.object({
    available: z.boolean(),
    reason: z.string().max(500).optional(),
  }),
  /** The call assistant (assistant-written speech, assistant `listen` mode): needs an AI connection. */
  assistant: z.object({ available: z.boolean() }),
});
export type VoiceSpeechStatus = z.infer<typeof VoiceSpeechStatusSchema>;

/** An AI connection the call assistant can speak through. */
export const AssistantConnectionSchema = z.object({
  id: z.string().min(1).max(200),
  label: z.string().max(200),
});

/** Which AI connection voice calls use, and whether the assistant can run. */
export const AssistantSettingsSchema = z.object({
  /** The AI plugin is installed (it provides the assistant). */
  engineInstalled: z.boolean(),
  /** The chosen connection, or null: with none chosen calls speak their fixed texts. */
  connectionId: z.string().max(200).nullable(),
  /** The AI connections that exist, to choose from. */
  connections: z.array(AssistantConnectionSchema).max(200),
  /** Calls can use the assistant right now. */
  available: z.boolean(),
  /** Why not, in a sentence. */
  reason: z.string().max(500).optional(),
});
export type AssistantSettings = z.infer<typeof AssistantSettingsSchema>;

export const SetAssistantSettingsInputSchema = z.object({
  connectionId: z
    .string()
    .min(1)
    .max(200)
    .nullable()
    .describe(
      "The AI connection voice calls use for assistant-written speech and spoken answers, or null for none.",
    ),
});

export const PreviewAssistantTextInputSchema = z.object({
  language: FlowLanguageSchema.optional().describe(
    "The language the assistant writes in (default en).",
  ),
  instruction: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .describe("What the assistant should write."),
  fallback: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .describe("The text spoken when the assistant is not available."),
  maxWords: z
    .number()
    .int()
    .min(5)
    .max(120)
    .describe("Word limit of the composed text."),
  budgetSeconds: z
    .number()
    .int()
    .min(1)
    .max(15)
    .optional()
    .describe(
      "The step's time budget in seconds: the assistant must write within it, as on a real call. Defaults to a generous 20 seconds.",
    ),
  variables: z
    .record(z.string().max(100), z.string().max(500))
    .describe(
      "The call variables of the sample problem (problem.title, problem.severity, ...).",
    ),
});

export const PreviewAssistantTextOutputSchema = z.object({
  text: z.string().max(1000),
  /** True when the fallback text is what a call would speak. */
  usedFallback: z.boolean(),
  reason: z.string().max(500).optional(),
  details: AssistantDetailsSchema.optional().describe(
    "What the assistant did: requests, tools, what it wrote and why it was not used.",
  ),
});

export const VoiceStatusSchema = z.object({
  /** Text-to-speech engine in use, or why none can run. */
  tts: z.object({
    available: z.boolean(),
    engineId: z.string().max(64).nullable(),
    reason: z.string().max(500).optional(),
  }),
  activeProviderId: z.string().max(64).nullable(),
  /**
   * The active provider speaks with the voices of Checkstack (SIP). When false
   * it brings its own voice (Twilio), and `tts` does not matter for a call.
   */
  activeProviderUsesPlatformSpeech: z.boolean(),
  /** The caller has saved a number the test call can dial. */
  hasPhoneNumber: z.boolean(),
  speech: VoiceSpeechStatusSchema,
  /** Per flow language, whether an installed engine can speak and understand it. */
  languages: z
    .array(
      z.object({
        language: FlowLanguageSchema,
        voice: z.boolean(),
        recognition: z.boolean(),
      }),
    )
    .max(20),
});
export type VoiceStatus = z.infer<typeof VoiceStatusSchema>;
