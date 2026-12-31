import {
  TryConversationInputSchema,
  TryConversationOutputSchema,
} from "./try-conversation";
import { z } from "zod";
import {
  ConfigureSpeechServerInputSchema,
  InstallSpeechEntryInputSchema,
  UninstallSpeechEntryInputSchema,
  PreviewSpeechInputSchema,
  PreviewSpeechResultSchema,
  PronunciationInputSchema,
  PronunciationListSchema,
  PronunciationSchema,
  SpeechEnginePreferenceSchema,
  projectSpeechLibraryForModel,
  projectSpeechPreviewForModel,
  PreviewFillerPhrasesResultSchema,
  projectFillerPreviewForModel,
  SetSpeechSpeedInputSchema,
  SpeechLibrarySchema,
} from "./speech-library";
import {
  connectionTestResultSchema,
  createClientDefinition,
  proc,
  ResourceIdSchema,
} from "@checkstack/common";
import { voiceAccess, voiceResourceTypes } from "./access";
import { FlowLanguageSchema } from "./call-flow";
import {
  FlowValidationSchema,
  ListFlowNodeTypesOutputSchema,
  PreviewFlowInputSchema,
  PreviewFlowOutputSchema,
  ValidateFlowInputSchema,
} from "./flow-schemas";
import { pluginMetadata } from "./plugin-metadata";
import { callRetentionSettings } from "./retention-settings";
import { callSoundSettings } from "./call-sound-settings";
import {
  CallFlowSummarySchema,
  CallRecordSchema,
  AssistantSettingsSchema,
  CreateCallFlowInputSchema,
  SetAssistantSettingsInputSchema,
  PreviewAssistantTextInputSchema,
  PreviewAssistantTextOutputSchema,
  ProviderConfigViewSchema,
  ProviderHealthSchema,
  StoredCallFlowSchema,
  TestCallInputSchema,
  VoiceStatusSchema,
  UpdateCallFlowInputSchema,
  VoiceProviderInfoSchema,
} from "./schemas";

/** Enforced in the handlers; pinned by voice-backend's `settings-secret-access.test.ts`. */
const SECRET_USE_NOTE = {
  summary:
    "Using a secret needs more than voice.provider.manage. A saved secret that would go to a changed address must be entered again or cleared, unless the caller holds secrets.secret-reference.operate. Naming a new secret needs that rule and read access to the secret. Trusted services are exempt.",
};

const FLOW_NOT_FOUND = {
  code: "NOT_FOUND" as const,
  when: "No call flow has this id.",
};

export const voiceContract = {
  listCallFlows: proc({
    userType: "authenticated",
    access: [voiceAccess.callFlow.read],
    instanceAccess: { by: "listFilter" },
    docs: { summary: "List the call flows you can read." },
    ai: {
      label: "List call flows",
      effect: "read",
      description:
        "List the call flows (what a phone call says and what each key does) you can read, with scope and default flag.",
    },
  })
    .input(z.object({}).optional())
    .output(z.object({ flows: z.array(CallFlowSummarySchema).max(1000) })),

  getCallFlow: proc({
    userType: "authenticated",
    access: [voiceAccess.callFlow.read],
    instanceAccess: { by: "id", idParam: "id" },
    docs: {
      summary: "Get one call flow with its graph.",
      errors: [FLOW_NOT_FOUND],
    },
    ai: {
      label: "Get call flow",
      effect: "read",
      description:
        "Get one call flow with its graph (nodes, edges, entry node). Find the id with {{tool:voice.listCallFlows}}.",
    },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StoredCallFlowSchema),

  createCallFlow: proc({
    userType: "authenticated",
    access: [voiceAccess.callFlow.manage],
    // Create-mode team ownership: `teamId` picks the owning team (a team
    // create grant) or, omitted with the global manage rule, a global flow.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
    docs: {
      summary: "Create a call flow.",
      sideEffects: [
        "Stores the flow and writes an owning-team grant when a team is given.",
      ],
      idempotent: false,
    },
    ai: {
      label: "Create call flow",
      effect: "mutate",
      description:
        "Create a call flow as a graph: nodes with texts in the flow's `language` (en or de, default en), and edges that connect each node output (a key, no-answer, done) to the next node. Each node has a `type` from {{tool:voice.listFlowNodeTypes}} plus that type's own fields (see its configSchema). The flow is validated first (unknown or invalid nodes, unconnected outputs, unreachable nodes and loops without a retry limit are rejected). A flow has ONE language (`language`: en or de): every prompt, say text, confirmation and spoken phrase is keyed by that code, for example {\"de\": \"...\"}, and German addresses the person with \"Sie\". To translate a flow, read it with {{tool:voice.getCallFlow}}, write every text under the new code, keep the variables in double braces unchanged, check it with {{tool:voice.validateFlow}} (pass `language`) and pass `language` with the graph. Before a German flow is used, {{tool:voice.getVoiceStatus}} must report a voice for de (and recognition if it has listen steps); otherwise install a German voice or a speech recognition model for many languages with {{tool:voice.getSpeechLibrary}} and {{tool:voice.installSpeechEntry}}.",
    },
  })
    .input(CreateCallFlowInputSchema)
    .output(StoredCallFlowSchema),

  updateCallFlow: proc({
    userType: "authenticated",
    access: [voiceAccess.callFlow.manage],
    instanceAccess: { by: "id", idParam: "id" },
    docs: {
      summary: "Change a call flow.",
      errors: [FLOW_NOT_FOUND],
      idempotent: true,
    },
    ai: {
      label: "Update call flow",
      effect: "mutate",
      description:
        "Rename a call flow, replace its graph, change its language (with every text in the new one) or make it the default of its scope. Find the id with {{tool:voice.listCallFlows}}.",
    },
  })
    .input(UpdateCallFlowInputSchema)
    .output(StoredCallFlowSchema),

  deleteCallFlow: proc({
    userType: "authenticated",
    access: [voiceAccess.callFlow.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: voiceResourceTypes.callFlow, idParam: "id" },
    docs: {
      summary: "Delete a call flow.",
      errors: [
        FLOW_NOT_FOUND,
        {
          code: "PRECONDITION_FAILED",
          when: "The flow is the default for everyone.",
        },
      ],
    },
    ai: {
      label: "Delete call flow",
      effect: "destructive",
      description:
        "Permanently delete a call flow. The default for everyone cannot be deleted; a team's default can, and its calls then use the default for everyone. Find the id with {{tool:voice.listCallFlows}}.",
    },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  listFlowNodeTypes: proc({
    userType: "authenticated",
    access: [voiceAccess.callFlow.read],
    // A utility every flow editor needs; no resource to scope on.
    instanceAccess: { by: "type" },
    docs: {
      summary:
        "List the node types a call flow can use: the built-in ones and those plugins contribute.",
    },
    ai: {
      label: "List flow node types",
      effect: "read",
      description:
        "List the node types a call flow can use (id, label, the output ports, the JSON Schema of the node's own fields and the configuration a new node starts with). Use the type id as a node's `type`.",
    },
  })
    .input(z.object({}).optional())
    .output(ListFlowNodeTypesOutputSchema),

  validateFlow: proc({
    userType: "authenticated",
    access: [voiceAccess.callFlow.manage],
    instanceAccess: { by: "type" },
    docs: { summary: "Check a (draft) call flow without saving it." },
    ai: {
      label: "Validate flow",
      effect: "read",
      description:
        "Check a call flow graph without saving it: every node against its type's schema, unconnected outputs, unreachable nodes and loops without a retry limit. Returns the problems, each pinned to a node.",
    },
  })
    .input(ValidateFlowInputSchema)
    .output(FlowValidationSchema),

  previewFlow: proc({
    userType: "authenticated",
    access: [voiceAccess.callFlow.manage],
    instanceAccess: { by: "type" },
    docs: {
      summary:
        "Render a (draft) call flow as a readable script with sample values.",
    },
    ai: {
      label: "Preview flow",
      effect: "read",
      description:
        "Render a call flow graph as a readable script (what it says and where each output goes) with sample values.",
    },
  })
    .input(PreviewFlowInputSchema)
    .output(PreviewFlowOutputSchema),

  listProviders: proc({
    userType: "authenticated",
    access: [voiceAccess.callFlow.operate],
    instanceAccess: { by: "type" },
    docs: { summary: "List the phone providers." },
    ai: {
      label: "List phone providers",
      effect: "read",
      description:
        "List the available phone providers and which one places calls.",
    },
  })
    .input(z.object({}).optional())
    .output(z.object({ providers: z.array(VoiceProviderInfoSchema).max(100) })),

  getProviderConfig: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary:
        "Get a provider's settings form and stored values (secrets removed).",
    },
    ai: {
      label: "Get provider config",
      effect: "read",
      description: "Get the settings of a phone provider without its secrets.",
    },
  })
    .input(z.object({ providerId: z.string().min(1).max(64) }))
    .output(ProviderConfigViewSchema),

  getProviderHealth: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Whether the active phone provider can place calls.",
      description:
        "`broken` is present while phone calls are not working: why, since when and how many alert calls failed. It is kept from real calls and from a connection check every five minutes that places no call.",
    },
    ai: {
      label: "Get phone provider health",
      effect: "read",
      description:
        "Find out why phone calls are not working: whether the phone provider is broken, the reason, since when and how many alert calls failed.",
    },
  })
    .input(z.object({}).optional())
    .output(ProviderHealthSchema),

  setProviderConfig: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    accessNote: SECRET_USE_NOTE,
    docs: {
      summary: "Save a provider's settings.",
      description:
        "Send the complete settings: a field left out or blank is emptied. Only a blank secret keeps its stored value.",
      sideEffects: ["Stores the config; a blank secret keeps the stored one."],
      idempotent: true,
    },
    ai: {
      label: "Set provider config",
      effect: "mutate",
      description:
        "Save the complete settings of a phone provider: read the current ones with {{tool:voice.getProviderConfig}} first, because a field left out is emptied. Leave a secret blank to keep it.",
    },
  })
    .input(
      z.object({
        providerId: z.string().min(1).max(64),
        config: z.record(z.string().max(100), z.unknown()),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  setActiveProvider: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Choose the provider that places calls.",
      description:
        "A provider on which Checkstack speaks (SIP) is refused until a text-to-speech engine is Ready on a server or a speech server or cloud connection is saved. Checkstack ships no engine.",
      idempotent: true,
    },
    ai: {
      label: "Set active provider",
      effect: "mutate",
      description:
        "Choose which phone provider places calls. A SIP provider needs a text-to-speech engine installed or connected first.",
    },
  })
    .input(z.object({ providerId: z.string().min(1).max(64) }))
    .output(z.object({ success: z.boolean() })),

  testProviderConnection: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      sideEffects: ["Contacts the provider and calls the number when one is given; no settings change."],
      summary: "Check a phone provider's saved settings.",
      description:
        "Runs the provider's own connection check with its saved settings (a SIP trunk is probed, Twilio's credentials are verified). Places no call unless a number is given. The result is a pass or fail with one sentence, never a server error.",
    },
    ai: {
      label: "Test phone provider connection",
      effect: "mutate",
      description:
        "Check that a phone provider's saved settings work. Persists nothing.",
    },
  })
    .input(
      z.object({
        providerId: z.string().min(1).max(200),
        to: z.string().max(320).optional(),
      }),
    )
    .output(connectionTestResultSchema),

  getSpeechLibrary: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary:
        "The speech library: every engine calls can speak and listen with, its requirements, licenses and per-server install state.",
    },
    ai: {
      label: "Get speech library",
      effect: "read",
      description:
        "List the speech library (text to speech and speech to text engines for voice calls) with requirements, privacy, cost, licenses, whether each is installed and the state on every server.",
      projectResult: projectSpeechLibraryForModel,
    },
  }).output(SpeechLibrarySchema),

  installSpeechEntry: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Install a local speech engine on every server.",
      description:
        "Writes the desired state only; every server downloads the pinned, checksum-verified files into its data volume (or pulls them from shared storage). An entry with a copyleft license needs acknowledgeLicense: true; who accepted it and when is recorded.",
      sideEffects: [
        "Downloads the engine files to the data volume of every server.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Install speech entry",
      effect: "destructive",
      description:
        "Install a local speech engine from the speech library on every server. Only when the operator asks; a GPL entry needs the operator to acknowledge its license. An engine with language packs (speech recognition) takes packIds: find them with {{tool:voice.getSpeechLibrary}}; without them the packs for the languages of the call flows are added.",
    },
  })
    .input(InstallSpeechEntryInputSchema)
    .output(z.object({ success: z.boolean() })),

  uninstallSpeechEntry: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Uninstall a speech engine or remove a saved connection.",
      description:
        "Every server deletes its local copy on its next reconcile. Refused when it is the last working text-to-speech engine and a provider that speaks with Checkstack's engines is active.",
      sideEffects: [
        "Deletes the engine files from the data volume of every server.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Uninstall speech entry",
      effect: "destructive",
      description:
        "Uninstall a speech engine or remove a speech server connection. With packIds, remove only those language packs.",
    },
  })
    .input(UninstallSpeechEntryInputSchema)
    .output(z.object({ success: z.boolean() })),

  configureSpeechServer: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    accessNote: SECRET_USE_NOTE,
    docs: {
      summary: "Save the connection of a self-hosted or cloud speech server.",
      description:
        "The base URL, model and voice, and the NAME of a platform secret that holds the API key (the key is never stored here).",
      idempotent: true,
    },
    ai: {
      label: "Configure speech server",
      effect: "mutate",
      description:
        "Save the connection of a speech server (OpenAI-compatible API).",
    },
  })
    .input(ConfigureSpeechServerInputSchema)
    .output(z.object({ success: z.boolean() })),

  testSpeechServer: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    accessNote: SECRET_USE_NOTE,
    docs: {
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
      summary:
        "Synthesize and transcribe a short phrase against a speech server.",
      description:
        'Speaks "Press one to acknowledge", transcribes it back and compares. Uses the settings given, or the saved ones.',
    },
    ai: {
      label: "Test speech server",
      effect: "mutate",
      description:
        "Test a speech server connection by synthesizing and transcribing a short phrase. Persists nothing.",
    },
  })
    .input(
      z.object({
        entryId: z.string().min(1).max(64),
        baseUrl: z.string().max(300).optional(),
        model: z.string().max(120).optional(),
        voice: z.string().max(120).optional(),
        apiKeySecretId: z.string().max(120).nullable().optional(),
      }),
    )
    .output(connectionTestResultSchema),

  setSpeechDefaults: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary:
        "Choose the default text to speech and speech to text engine, and overrides per locale.",
      idempotent: true,
    },
    ai: {
      label: "Set speech defaults",
      effect: "mutate",
      description:
        "Choose which installed speech engine is the default per locale.",
    },
  })
    .input(
      z.object({
        tts: SpeechEnginePreferenceSchema.optional(),
        stt: SpeechEnginePreferenceSchema.optional(),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  setSpeechVoice: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Choose which voice of a text to speech model speaks.",
      description:
        "Every voice of the model is installed with it, so switching downloads nothing. Calls use the new voice at once.",
      idempotent: true,
    },
    ai: {
      label: "Set speech voice",
      effect: "mutate",
      description:
        "Choose the voice (for example af_heart) a local text to speech model uses for calls.",
    },
  })
    .input(
      z.object({
        entryId: z.string().min(1).max(64),
        voiceId: z.string().min(1).max(64),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  setSpeechSpeed: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Choose how fast a text to speech voice speaks.",
      description:
        "Saved per voice and used by every call from then on; fixed texts are prepared again. Only for engines that report a speed range in the speech library.",
      errors: [
        {
          code: "BAD_REQUEST",
          when: "The speed is outside the engine's range, the engine cannot change its speed, or it has no such voice.",
        },
      ],
      idempotent: true,
    },
    ai: {
      label: "Set speech speed",
      effect: "mutate",
      description:
        "Make a voice on phone calls speak slower or faster (it is talking too fast or too slow). Set the speed per voice; find the voices, their speed and the allowed speedRange with {{tool:voice.getSpeechLibrary}}.",
    },
  })
    .input(SetSpeechSpeedInputSchema)
    .output(z.object({ success: z.boolean() })),

  previewSpeech: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    operationType: "mutation",
    docs: {
      summary:
        "Speak a sample sentence with an installed voice and return the audio.",
      description:
        "Runs the same engine, voice, pronunciations and 8 kHz telephone conversion a call uses, on the server that answers. Uses the CPU of that server for a few seconds.",
    },
    ai: {
      label: "Preview speech",
      effect: "read",
      description:
        "Speak a short sample sentence with an installed text to speech voice, optionally at another speed. Persists nothing.",
      projectResult: projectSpeechPreviewForModel,
    },
  })
    .input(PreviewSpeechInputSchema)
    .output(PreviewSpeechResultSchema),

  previewFillerPhrases: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    operationType: "mutation",
    docs: {
      summary: "Hear the short phrases calls say while an answer takes long.",
      description:
        "The phrases of one call language, spoken by the voice, engine and speed calls use and taken from the same prepared audio.",
      errors: [
        {
          code: "PRECONDITION_FAILED",
          when: "No installed voice speaks the language.",
        },
      ],
    },
    ai: {
      label: "Preview filler phrases",
      effect: "read",
      description:
        "List and speak the short filler phrases (one moment, let me check) that phone calls say while the assistant takes a moment, in English or German. Persists nothing. Turn them on or off with {{tool:voice.setCallSoundSettings}}.",
      projectResult: projectFillerPreviewForModel,
    },
  })
    .input(z.object({ language: FlowLanguageSchema }))
    .output(PreviewFillerPhrasesResultSchema),

  listPronunciations: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary: "The pronunciations of your own words and the built-in ones.",
      description: "Applied to every text a call speaks, on every server.",
    },
    ai: {
      label: "List pronunciations",
      effect: "read",
      description:
        "List how voice calls pronounce special words (your own and the built-in ones).",
    },
  }).output(PronunciationListSchema),

  addPronunciation: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Teach calls how to say a word.",
      description:
        "A respelling (`koo ber net eez`) is read by the speech engine as ordinary words; IPA (`kˌubɚnˈɛtiz`) is used as phonemes. A word you add replaces the built-in one. Texts are re-rendered in the background.",
      sideEffects: [
        "Re-renders the prerecorded prompts of the call flows in the background.",
      ],
    },
    ai: {
      label: "Create pronunciation",
      effect: "mutate",
      description:
        "Add a pronunciation for a word that voice calls mispronounce.",
    },
  })
    .input(PronunciationInputSchema)
    .output(PronunciationSchema),

  updatePronunciation: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: { summary: "Change a pronunciation you added.", idempotent: true },
    ai: {
      label: "Update pronunciation",
      effect: "mutate",
      names: {
        id: { noun: "pronunciation", read: { procedure: "listPronunciations", items: "custom", label: "\"{current.word}\"" } },
      },
      description: "Change a pronunciation of a word voice calls say.",
    },
  })
    .input(PronunciationInputSchema.extend({ id: z.string().min(1).max(64) }))
    .output(PronunciationSchema),

  deletePronunciation: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: { summary: "Remove a pronunciation you added.", idempotent: true },
    ai: {
      label: "Delete pronunciation",
      effect: "destructive",
      names: {
        id: { noun: "pronunciation", read: { procedure: "listPronunciations", items: "custom", label: "\"{current.word}\"" } },
      },
      description: "Remove a pronunciation of a word voice calls say.",
    },
  })
    .input(z.object({ id: z.string().min(1).max(64) }))
    .output(z.object({ success: z.boolean() })),

  getAssistantSettings: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary:
        "Which AI connection voice calls use for the assistant, and the connections to choose from.",
    },
    ai: {
      label: "Get assistant settings",
      effect: "read",
      description:
        "Show which AI connection phone calls use for assistant-written speech and spoken answers, the connections that exist, and whether the assistant can run.",
    },
  })
    .input(z.object({}).optional())
    .output(AssistantSettingsSchema),

  setAssistantSettings: proc({
    userType: "authenticated",
    access: [voiceAccess.provider],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Choose the AI connection voice calls use for the assistant.",
      description:
        "Calls use only this connection, and only within its spend cap and the per-user tool budget. With none chosen, calls speak their fixed texts.",
      idempotent: true,
    },
    ai: {
      label: "Set assistant settings",
      effect: "mutate",
      names: {
        connectionId: { noun: "AI connection", read: { procedure: "getConnection", plugin: "integration", args: { id: "$id" } } },
      },
      description:
        "Choose which AI connection phone calls use for assistant-written speech and spoken answers (or none). The connection's spend cap applies to calls.",
    },
  })
    .input(SetAssistantSettingsInputSchema)
    .output(AssistantSettingsSchema),

  previewAssistantText: proc({
    userType: "user",
    // A read, but a POST the author triggers: it spends AI tokens.
    operationType: "mutation",
    access: [voiceAccess.callFlow.operate],
    // Nothing is stored or placed: a preview is reached by anyone who may
    // operate a flow (a type grant), with the caller's own permissions.
    instanceAccess: { by: "type" },
    docs: {
      summary:
        "Preview the text the assistant would speak for an assistant-written step.",
      description:
        "Runs the same assistant a call uses, with the caller's own permissions and read-only tools, over the sample problem's variables. Reports whether the fallback text would be spoken instead.",
    },
    ai: {
      label: "Preview assistant text",
      effect: "read",
      description:
        "Preview what the call assistant would say for an assistant-written call step: the composed text, and whether the fixed fallback would be spoken instead.",
    },
    accessNote: {
      summary:
        "the assistant runs as the caller with read-only tools, so it reads only what the caller may read; nothing is written or called.",
    },
  })
    .input(PreviewAssistantTextInputSchema)
    .output(PreviewAssistantTextOutputSchema),

  tryConversation: proc({
    userType: "user",
    // A read, but a POST the author triggers: it spends AI tokens.
    operationType: "mutation",
    access: [voiceAccess.callFlow.operate],
    // Nothing is stored or placed: reached by anyone who may operate a flow
    // (a type grant), with the caller's own permissions.
    instanceAccess: { by: "type" },
    docs: {
      summary:
        "Try the spoken conversation of a listen step without a phone call.",
      description:
        "Runs one turn the way a call does: phrase matching, then the same assistant with the step's answers, prompt and time limit, with the caller's own permissions, read-only tools, spend cap and tool budget. Returns what the call would say, the details of the turn and the state to send with the next turn. Nothing is called, stored or acknowledged.",
      errors: [
        {
          code: "BAD_REQUEST",
          when: "The flow cannot run, or the step is not a listen step in assistant mode.",
        },
        {
          code: "TOO_MANY_REQUESTS",
          when: "Your previous turn is still being answered.",
        },
      ],
    },
    ai: {
      label: "Try a call conversation",
      effect: "read",
      description:
        "Talk to the phone assistant of a listen step without being called: send what the person would say (for example \"What else is affected?\") and get what the call would answer, with model, tools, tokens and the reason when there is no answer. Pass the returned state back for the next turn. Get the flow graph with {{tool:voice.getCallFlow}}.",
    },
    accessNote: {
      summary:
        "the assistant runs as the caller with read-only tools, so it reads only what the caller may read; nothing is written, acknowledged or called.",
    },
  })
    .input(TryConversationInputSchema)
    .output(TryConversationOutputSchema),

  getVoiceStatus: proc({
    userType: "user",
    access: [voiceAccess.callFlow.operate],
    instanceAccess: { by: "type" },
    docs: {
      summary:
        "Whether calls can be placed: the speech engine, the provider and your number.",
    },
    ai: {
      label: "Get voice status",
      effect: "read",
      description:
        "Check whether voice calls can be placed: speech engine availability, the active provider and whether the caller saved a phone number.",
    },
    accessNote: {
      summary:
        "reports only the caller's own saved number status, never anyone else's.",
    },
  }).output(VoiceStatusSchema),

  testCall: proc({
    userType: "user",
    access: [voiceAccess.callFlow.operate],
    // No resource id: the draft graph travels in the request. Reached by a
    // team-scoped member who may operate any flow (a type grant).
    instanceAccess: { by: "type" },
    docs: {
      summary: "Place a test call of a (draft) flow to your own number.",
      sideEffects: [
        "Places a real phone call to the number in your voice channel settings.",
      ],
      errors: [
        {
          code: "PRECONDITION_FAILED",
          when: "No provider is active, or you have no number saved.",
        },
        {
          code: "TOO_MANY_REQUESTS",
          when: "You placed a test call in the last 30 seconds.",
        },
      ],
      idempotent: false,
    },
    ai: {
      label: "Place a test call",
      effect: "mutate",
      description:
        "Place a test phone call of a flow to the caller's own saved number, with sample data or about a real problem (variables and facts, as for trying a conversation). Never calls anyone else.",
    },
    accessNote: {
      summary:
        "the destination is always the caller's own saved voice number; a test call cannot dial an arbitrary number. At most one test call per 30 seconds.",
    },
  })
    .input(TestCallInputSchema)
    .output(z.object({ callId: z.string().min(1).max(64) })),

  getCall: proc({
    userType: "user",
    access: [voiceAccess.callFlow.operate],
    instanceAccess: { by: "type" },
    docs: { summary: "Read the status of a call you placed." },
    accessNote: {
      summary:
        "returns null unless the call was placed to the caller (a test call of their own).",
    },
    ai: {
      label: "Get call",
      effect: "read",
      description: "Get the status timeline of a test call you placed.",
    },
  })
    .input(z.object({ callId: z.string().min(1).max(64) }))
    .output(CallRecordSchema.nullable()),

  // Retention get / update procedures come from `callRetentionSettings`.
  ...callRetentionSettings.procedures,
  // Get / update of the call sounds come from `callSoundSettings`.
  ...callSoundSettings.procedures,
};

export type VoiceContract = typeof voiceContract;

export const VoiceApi = createClientDefinition({ plugin: pluginMetadata, contract: voiceContract });
