import { pluginMetadata } from "@checkstack/voice-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import { defineHook } from "@checkstack/common";
import type {
  ConnectionTestOutcome,
  RegistryCapabilities,
  RegistryDefinition,
  Text,
} from "@checkstack/common";
import type { PronunciationOverride } from "./pronunciation";
import type {
  CallEvent,
  CallHistoryEntry,
  CallFailure,
  FillerPhrases,
  CallStatus,
  PhoneCheckStage,
  PlaceCallRequest,
  SpeechReply,
  AssistantNoneReason,
} from "@checkstack/voice-common";
import type { CallFacts } from "@checkstack/common";
import type { CallTurnDetails } from "./turn-details";
import { z as zod } from "zod";
import type { FlowNodeRegistry } from "./flow-node";

// What a provider imports from here is the CONTRACT only. The pure flow data
// (graph, compiled flow, call commands, events) lives in
// `@checkstack/voice-common`; the call machinery that RUNS a flow (the node
// type registry contract, flow compiler, interpreter, validator, preview) is
// defined in this package, because it executes node types plugins contribute.
export * from "./flow-node";
export { ANSWER_NOT_RECORDED_TEXT, reportAnswer } from "./report-answer";
export {
  builtInMessages,
  compileCallFlow,
  FlowCompileError,
} from "./flow-compile";
export {
  normalizeFlowGraph,
  parseNodeConfig,
  type NodeConfigProblem,
  type ParsedNodeConfig,
} from "./flow-config";
export { interpretCall } from "./flow-interpreter";
export { MAX_HISTORY_CALLER_CHARS } from "./call-history";
export { redactCredentials } from "./redact";
export {
  CALL_DETAIL_LIMITS,
  clipDetailText,
  type CallTurnDetails,
  type CallTurnDrop,
  type CallTurnProblem,
  type CallTurnRequest,
  type CallTurnTool,
} from "./turn-details";
export {
  createCallSpeech,
  createPreparationQueue,
  MAX_PARALLEL_PREPARATIONS,
  OPENING_GRACE_MS,
  openingText,
  openingTexts,
  type CallSpeech,
  type PreparationQueue,
} from "./call-speech";
export {
  previewCallScript,
} from "./flow-preview";
export { validateFlowGraph } from "./flow-validate";

// The audio helpers an ENGINE plugin legitimately needs (WAV in, 8 kHz PCM out)
// are a small, deliberate surface. The G.711 codec, the cgroup parsing behind
// `effectiveCpuCount` and the pronunciation internals are NOT exported.
export {
  TELEPHONY_SAMPLE_RATE,
  bytesToPcm16,
  parseWavPcm16,
  pcm16ToBytes,
  resamplePcm16,
  createStreamingUpsampler,
  type Pcm16,
} from "./audio";
export { effectiveCpuCount } from "./cpu-count";
export { prepareSpeechText } from "./speech-text";
export {
  matchingPronunciations,
  type PronunciationOverride,
} from "./pronunciation";
export {
  noCallResponder,
  noSpeechTranscriber,
  recognitionHints,
  plainAnswer,
  understandSpeech,
  type ListenStepView,
} from "./speech";
export * from "./provider-host";
export {
  type SpeechArtifact,
  type SpeechArtifactKind,
  SpeechArtifactKindSchema,
  SpeechArtifactSchema,
  type SpeechArtifactSource,
  SpeechArtifactSourceSchema,
  type SpeechConnection,
  type SpeechEngineLayout,
  SpeechEngineLayoutSchema,
  type SpeechLibraryEntry,
  SpeechLibraryEntrySchema,
  type SpeechLibraryExtensionPoint,
  type SpeechLibraryRegisterArgs,
  type SpeechLibraryRegistration,
  KNOWN_SPEECH_ARTIFACT_KINDS,
  type SpeechPlatform,
  SpeechPlatformSchema,
  type SpeechProgram,
  type SpeechVariant,
  SpeechVariantSchema,
  type SpeechPack,
  SpeechPackSchema,
  type SpeechVoice,
  SpeechVoiceSchema,
  TextSchema,
  currentSpeechPlatform,
  speechLibraryExtensionPoint,
} from "./speech-library";

// ---------------------------------------------------------------------------
// Audio and engine declarations
// ---------------------------------------------------------------------------

/** The audio formats the platform itself understands today. */
export const KNOWN_AUDIO_FORMATS = ["pcm_s16le_8k", "g711_ulaw_8k"] as const;
export type KnownAudioFormat = (typeof KNOWN_AUDIO_FORMATS)[number];

/**
 * Audio a telephony leg can play or an engine can listen to, named
 * `<codec>_<sampleRate>`. OPEN: a new format is added without a breaking change
 * to this contract. A consumer handles the formats it knows and rejects (never
 * guesses at) the others, and an engine DECLARES what it produces or accepts
 * (`outputFormats`, `inputFormats`), so the platform never hands it audio it
 * cannot read. Every engine produces and reads {@link DEFAULT_AUDIO_FORMAT}.
 */
export type AudioFormat = KnownAudioFormat | (string & {});

/** The format every engine produces and accepts unless it declares more. */
export const DEFAULT_AUDIO_FORMAT: AudioFormat = "pcm_s16le_8k";

/** A voice an engine declares it can speak with. */
export interface TtsVoice {
  /** Engine-specific voice name, passed back as `SynthesizeArgs.voice`. */
  id: string;
  label: Text;
  /** BCP-47 language tags the voice speaks (the engine's `locales` when absent). */
  locales?: readonly string[];
}

/**
 * Whether a declared language list covers `locale`. A tag matches by prefix on
 * the language (`en` covers `en-US`; `en-US` covers `en-US` only). An absent or
 * empty declaration means "any language".
 */
export function supportsLocale({
  declared,
  locale,
}: {
  declared: readonly string[] | undefined;
  locale: string;
}): boolean {
  if (declared === undefined || declared.length === 0) return true;
  const wanted = locale.toLowerCase().replaceAll("_", "-");
  const language = wanted.split("-")[0] ?? wanted;
  return declared.some((tag) => {
    const candidate = tag.toLowerCase().replaceAll("_", "-");
    return candidate === wanted || candidate === language;
  });
}

// ---------------------------------------------------------------------------
// Text to speech
// ---------------------------------------------------------------------------

export interface TtsResult {
  /** Raw samples, no container header. */
  audio: Uint8Array;
  format: AudioFormat;
  durationMs: number;
}

export interface SynthesizeArgs {
  text: string;
  locale: string;
  /** Engine-specific voice name (one of the engine's declared `voices`); the engine default when absent. */
  voice?: string;
  /**
   * How fast to speak: 1 is the engine's normal speed, 0.8 is slower. Absent
   * means 1. Only ever set for an engine that declares
   * {@link TtsEngine.speedRange}, and then within that range.
   */
  speed?: number;
  /**
   * The administrator's own pronunciations (and the engines' built-in ones)
   * for the words that occur in `text`. Apply the kinds you understand, see
   * {@link PronunciationOverride}.
   */
  pronunciations?: readonly PronunciationOverride[];
}

/**
 * A text-to-speech engine. Contributed through
 * {@link ttsEngineExtensionPoint}. The id the platform stores and serves is
 * `<pluginId>.<id>`: you pass the LOCAL id and never type your plugin id.
 */
export interface TtsEngine {
  /** Local id, unique within your plugin; stored as `<pluginId>.<id>`. */
  id: string;
  label: Text;
  description?: Text;
  /**
   * Changes whenever a setting of the engine changes how it sounds (the model,
   * the server, its own default voice). Stored audio is only reused while this
   * stays the same. Raise it as well when a new release of your plugin makes the
   * same text sound different. Leave it out for an engine that always sounds the
   * same.
   */
  soundVersion?(): Promise<string>;
  /**
   * The id of the speech-library entry this engine belongs to (the administrator
   * installs the entry, then chooses it as the voice). Absent for an engine that
   * is not in the library.
   */
  libraryEntryId?: string;
  /** Higher wins when several engines are available. The default is 0. */
  precedence?: number;
  /**
   * True for a model that is slow enough that a prompt is spoken in short
   * chunks (a few words each): the platform synthesizes chunk by chunk, so the
   * first words are heard while the rest is still computed, and caches every
   * chunk. Leave unset for an engine that answers a whole prompt at once.
   */
  chunked?: boolean;
  /**
   * BCP-47 languages the engine speaks (`["en"]` covers `en-US`). Absent: any
   * language. The platform prefers an engine that speaks the call's language.
   */
  locales?: readonly string[];
  /**
   * The voices the engine offers. Absent: the engine has one voice (or its
   * voices are declared by its library entry). When present, a `voice` the
   * engine does not list is refused before it reaches `synthesize`.
   */
  voices?: readonly TtsVoice[];
  /**
   * Declare it when `synthesize` honors {@link SynthesizeArgs.speed}: the
   * slowest and fastest speed you support (1 is normal). Administrators can then
   * set a speed per voice. Absent: the speed cannot be changed and no `speed` is
   * ever passed.
   */
  speedRange?: { min: number; max: number };
  /** The audio formats `synthesize` can return. Absent: only {@link DEFAULT_AUDIO_FORMAT}. */
  outputFormats?: readonly AudioFormat[];
  /**
   * Built-in pronunciations of words this engine gets wrong (technical names),
   * in the notation it understands. The administrator's own words win over them.
   */
  pronunciations?: readonly PronunciationOverride[];
  /** Why the engine cannot run (a missing binary), or undefined when ready. */
  checkAvailable(): Promise<EngineAvailability>;
  synthesize(args: SynthesizeArgs): Promise<TtsResult>;
}

/** The answer of `checkAvailable`: ready, or why not (a sentence for the administrator). */
export type EngineAvailability =
  { available: true } | { available: false; reason: string };

export interface TtsEngineExtensionPoint {
  /** The plugin that contributes is bound by the host; never pass its metadata. */
  register(engine: TtsEngine): void;
}

/** Contribute a text-to-speech engine that turns call prompts into telephony audio. */
export const ttsEngineExtensionPoint =
  createExtensionPoint<TtsEngineExtensionPoint>({
    plugin: pluginMetadata,
    id: "ttsEngine",
    contributions: { register: { ids: "local" } },
    description:
      "Contribute a text-to-speech engine that turns call prompts into telephony audio.",
    since: "1.0.0",
  });

/** What providers receive to speak text: cached, engine-agnostic synthesis. */
export interface TtsSynthesizer {
  synthesize(args: SynthesizeArgs): Promise<TtsResult>;
  /**
   * Speak a prompt as consecutive pieces of audio, in order. The next piece is
   * computed while the consumer plays the current one, so playback starts after
   * the FIRST piece (a few words) instead of after the whole prompt. An engine
   * that is not chunked yields one piece.
   */
  synthesizeStream(
    args: SynthesizeArgs,
  ): AsyncGenerator<TtsResult, void, undefined>;
}

/** A synthesizer that speaks every prompt as one piece, from a plain `synthesize` function (tests, simple engines). */
export function wholeSynthesizer({
  synthesize,
}: {
  synthesize: TtsSynthesizer["synthesize"];
}): TtsSynthesizer {
  return {
    synthesize,
    async *synthesizeStream(args) {
      yield await synthesize(args);
    },
  };
}

// ---------------------------------------------------------------------------
// Phone providers
// ---------------------------------------------------------------------------

/**
 * What a provider declares it can do. The platform decides behavior from the
 * DECLARED flag, never from the provider's id. Every flag is optional and
 * additive; an unset flag means "no".
 */
export type VoiceProviderCapabilities = RegistryCapabilities & {
  /**
   * True when Checkstack itself speaks and listens on the call (SIP): the call
   * then runs only on a pod whose speech engines are ready. A provider with its
   * own speech (Twilio) leaves it unset.
   */
  usesPlatformSpeech?: boolean;
  /** The caller can answer with keypad presses (DTMF). */
  dtmf?: boolean;
  /** The caller can answer by speaking (the provider reports transcripts). */
  speechInput?: boolean;
  /** The provider can record the call. */
  recording?: boolean;
  /** The provider speaks to a SIP trunk (a phone number is a SIP URI). */
  sip?: boolean;
};

/** One phrase said while the reply takes long. */
export interface CallFillerPhrase {
  text: string;
  /**
   * The phrase already spoken by the platform's voice, complete. Always there
   * for a provider on which the platform speaks (`usesPlatformSpeech`), absent
   * for one that speaks itself: it says `text`.
   */
  audio?: TtsResult;
}

/** The phrases of one call, in its language. */
export type CallFillers = FillerPhrases<CallFillerPhrase>;

/** Everything `placeCall` receives. */
export interface PlaceCallArgs<TConfig = unknown> {
  config: TConfig;
  request: PlaceCallRequest;
  onEvent: (event: CallEvent) => Promise<void>;
  /** Speak text (a provider that plays audio itself, like SIP). */
  tts: TtsSynthesizer;
  /**
   * Turn recorded caller audio into text (a provider that records the answer
   * itself, like SIP). A provider with its own recognition (Twilio) ignores
   * this and reports the text it got in the `speech` event.
   */
  stt: SpeechTranscriber;
  /** Decide what a transcript means in an assistant-mode `listen` step. */
  assistant: CallResponder;
  /**
   * The sound to loop while a spoken answer is transcribed, thought about and
   * its first speech is produced; absent when it is switched off. A provider
   * that plays audio itself starts it `THINKING_DELAY_MS` after the caller
   * stopped talking and fades it out when the speech starts.
   */
  thinkingSound?: TtsResult;
  /**
   * Short phrases to say when the assistant's reply takes more than a moment
   * ("One moment, let me check."); absent when the setting is off or the
   * language has none. Say one only when the assistant was asked and no reply is
   * there `FILLER_AFTER_MS` after the caller stopped talking, never cut it off
   * for the reply (leave `FILLER_PAUSE_MS` after it), and at most one of `first`
   * and, `LONGER_FILLER_AFTER_MS` later, one of `longer` per reply. `fillerAt`
   * picks without repeating. A provider that ignores this stays correct.
   */
  fillers?: CallFillers;
  /**
   * Whether callers may interrupt the call by speaking while it talks (an
   * answer, its follow-up question, the prompt of a `listen` step). A provider
   * that plays audio itself must never act on the echo of its own words
   * (`judgeHeard`). What the caller says BEFORE an answer's first word is
   * always part of their turn, whatever this says.
   */
  bargeIn?: boolean;
  /**
   * The installed flow node types. A provider that runs the flow in-process
   * hands it to `interpretCall`; the interpreter knows no node kind itself.
   */
  flowNodes: FlowNodeRegistry;
  /** Aborted when the platform gives up on the call. */
  signal?: AbortSignal;
}

/**
 * A way to place calls, a {@link RegistryDefinition}: `id` is your local id
 * (`"sip"`, stored as `<pluginId>.<id>`) and `config` the provider's settings.
 * Mark secrets with `secret()`.
 */
export interface VoiceProvider<TConfig = unknown>
  extends RegistryDefinition<TConfig, VoiceProviderCapabilities> {
  /**
   * Place one call and report what happens through `onEvent`. Resolves when
   * the call has been handed off or has ended; failures are reported as a
   * `failed` event (and may also reject). `request.callId` is the idempotency
   * key: placing the same id twice must not dial twice.
   */
  placeCall(args: PlaceCallArgs<TConfig>): Promise<void>;
  /**
   * Check the config and place nothing (or ring `to` when it is given). The
   * platform measures the time and turns a throw into a failed outcome (see
   * `runConnectionTest` in `@checkstack/common`).
   */
  testConnection?(args: {
    config: TConfig;
    to: string;
  }): Promise<PhoneConnectionTestOutcome>;
}

/**
 * The result of a provider's connection check. The platform also runs it on a
 * schedule with an empty `to` (no phone rings) to notice a broken provider
 * before an alert call fails, so both halves are required:
 *
 * - passed: `checked` says how far the check looked, so a later problem of a
 *   deeper stage (a rejected sign-in) is not closed by a check that only saw
 *   that the server answers;
 * - failed: `failure` says whose side it is on (see {@link CallFailure}).
 */
export type PhoneConnectionTestOutcome = ConnectionTestOutcome &
  (
    | { ok: true; checked: PhoneCheckStage }
    | { ok: false; failure: CallFailure }
  );

export interface VoiceProviderExtensionPoint {
  /** The plugin that contributes is bound by the host; never pass its metadata. */
  register<TConfig>(provider: VoiceProvider<TConfig>): void;
}

/** Contribute a phone provider (SIP, Twilio, ...) that places phone calls and reports what happens on them. */
export const voiceProviderExtensionPoint =
  createExtensionPoint<VoiceProviderExtensionPoint>({
    plugin: pluginMetadata,
    id: "provider",
    contributions: { register: { ids: "local" } },
    description:
      "Contribute a phone provider (SIP, Twilio, ...) that places phone calls and reports what happens on them.",
    since: "1.0.0",
  });

// ---------------------------------------------------------------------------
// Speech to text and the call assistant
// ---------------------------------------------------------------------------

/** What to transcribe: the one request shape of every speech-to-text consumer and engine. */
export interface TranscribeRequest {
  audio: Uint8Array;
  format: AudioFormat;
  locale: string;
  /** Words the caller is likely to say (the step's phrases): a vocabulary bias, never a constraint. */
  hints?: readonly string[];
}

/** One stretch of a transcript. */
export interface TranscriptSegment {
  text: string;
  /** Offsets into the audio, when the engine reports them. */
  startMs?: number;
  endMs?: number;
  confidence?: number;
}

/**
 * What was heard: the one result shape of every speech-to-text engine and of
 * the platform's transcriber. Only `text` and `confidence` are required; the
 * rest is additive, so an engine reports what it knows.
 */
export interface SpeechTranscript {
  text: string;
  /** 0..1. */
  confidence: number;
  /** The BCP-47 language the engine detected or used, when it knows. */
  language?: string;
  segments?: readonly TranscriptSegment[];
  /** Other readings of the same audio, best first, when the engine offers them. */
  alternatives?: ReadonlyArray<{ text: string; confidence: number }>;
}

/** Turns recorded caller audio into text. */
export interface SpeechToTextEngine {
  /** Local id, unique within your plugin; stored as `<pluginId>.<id>`. */
  id: string;
  label: Text;
  description?: Text;
  /** The id of the speech-library entry this engine belongs to (see {@link TtsEngine.libraryEntryId}). */
  libraryEntryId?: string;
  /** Higher wins when several engines are available. The default is 0. */
  precedence?: number;
  /** BCP-47 languages the engine understands. Absent: any language. */
  locales?: readonly string[];
  /** The audio formats `transcribe` accepts. Absent: only {@link DEFAULT_AUDIO_FORMAT}. */
  inputFormats?: readonly AudioFormat[];
  /**
   * Whether the engine as it is set up NOW (the installed model) understands
   * a language. Without it, `locales` decides.
   */
  understands?(args: { locale: string }): Promise<boolean>;
  /** Why the engine cannot run (no binary, no model), or undefined when ready. */
  checkAvailable(): Promise<EngineAvailability>;
  transcribe(
    args: TranscribeRequest & { signal?: AbortSignal },
  ): Promise<SpeechTranscript>;
  /**
   * Optional: recognize WHILE the person speaks, so the text is ready when they
   * stop. An engine without it, and a stream that fails, is answered by
   * `transcribe` with the whole recording; the platform keeps the audio.
   */
  openStream?(args: SpeechStreamRequest): Promise<SpeechStream>;
  /**
   * Optional: get ready for a call in this language (start a process, load a
   * model). Called when a call is about to be placed; it must be safe to repeat.
   */
  prepare?(args: { locale: string }): Promise<void>;
}

/** What a live recognition reports while audio is pushed. */
export interface SpeechStreamListeners {
  /** The words heard so far (they may still change). */
  onPartial?: (args: { text: string }) => void;
  /**
   * The speaker seems to have finished what they were saying. `atMs` is the
   * position in the pushed audio this was judged at: audio after it may show
   * they went on. An engine only reports this when the words so far form a
   * finished sentence.
   */
  onEndOfTurn?: (args: { atMs: number }) => void;
}

export type SpeechStreamRequest = Omit<TranscribeRequest, "audio"> &
  SpeechStreamListeners & {
    /** Aborting it ends the recognition and frees what it holds. */
    signal: AbortSignal;
  };

/** One live recognition of one answer. */
export interface SpeechStream {
  /** Audio in the format the stream was opened with, in order. Never waits. */
  push(args: { audio: Uint8Array }): void;
  /** No more audio: the text of everything pushed. Rejects when the stream failed. */
  finish(): Promise<SpeechTranscript>;
  /** Throw it away. Safe to call more than once and after `finish`. */
  abort(): void;
}

export interface SpeechToTextEngineExtensionPoint {
  /** The plugin that contributes is bound by the host; never pass its metadata. */
  register(engine: SpeechToTextEngine): void;
}

/** Contribute a speech-to-text engine that turns a caller's spoken answer into text. */
export const speechToTextEngineExtensionPoint =
  createExtensionPoint<SpeechToTextEngineExtensionPoint>({
    plugin: pluginMetadata,
    id: "speechToText",
    contributions: { register: { ids: "local" } },
    description:
      "Contribute a speech-to-text engine that turns a caller's spoken answer into text.",
    since: "1.0.0",
  });

/**
 * What the assistant decided to do with a spoken answer. The platform handles
 * the kinds listed here and treats a kind it does not know as `none`, so a
 * newer assistant plugin never breaks an older platform.
 */
export type CallConversationReply =
  /** `action` is the id of one of the listen node's intents. */
  | { kind: "action"; action: string }
  | {
      kind: "speak";
      text: string;
      /** It did not understand the words: said, and counted as not understood. */
      notUnderstood?: boolean;
    }
  /**
   * The person wants to hang up or is done, without choosing an action: the
   * call says `text` (or its own goodbye) and ends. It acknowledges nothing.
   */
  | { kind: "end"; text?: string }
  | {
      kind: "none";
      /** Why, for the call's timeline. An unknown or missing one reads as `nothing-usable`. */
      reason?: CallNoAnswerReason;
      diagnostics?: CallConversationDiagnostics;
    };

/** Why an assistant that answered gave nothing a call can use. */
export type CallNoAnswerReason = AssistantNoneReason;

/** How a run of the assistant went, for the log. Never holds what the model wrote. */
export interface CallConversationDiagnostics {
  finishReason?: string;
  steps: number;
  /** The names of the lookup tools it called. */
  tools: string[];
}

/** A composed text; empty text means the call speaks its fallback. */
export interface CallConversationComposed {
  text: string;
  reason?: CallNoAnswerReason;
  diagnostics?: CallConversationDiagnostics;
}

/**
 * The most words of a reply (`respond`) that a call says. A reply aims for
 * `maxWords`; a somewhat longer one is said to its end, because the last
 * sentence is often the answer to the second half of a question. The person can
 * interrupt it at any time.
 */
export function callReplyWordLimit({ maxWords }: { maxWords: number }): number {
  return Math.round(maxWords * 1.7);
}

/** Shared by `compose` and `respond`: who the call is for and the limits that apply. */
export interface CallConversationContext {
  /** The AI connection to speak through (the voice setting). */
  connectionId: string | undefined;
  variables: Record<string, string>;
  locale: string;
  /** The words to aim for; how many of a reply are said: {@link callReplyWordLimit}. */
  maxWords: number;
  calleeUserId: string;
  signal: AbortSignal;
  /**
   * The call this turn belongs to; absent without a phone call (trying a
   * conversation). Lets the assistant reuse what it read for an earlier turn.
   */
  callId?: string;
  /**
   * The ids of the system and the problem the call is about, as far as the
   * alert knows them. For lookups only: never say an id.
   */
  facts?: CallFacts;
  /**
   * The IANA time zone of the person on the call, when it is known. Absent
   * means unknown: then no clock time or part of the day may be named.
   */
  timeZone?: string;
  /**
   * The engine hands over a reader of what it has done so far, so the platform
   * can show it, also for a run it gave up on. What it returns must hold no
   * credentials.
   */
  observe?: (read: () => CallTurnDetails) => void;
}

export type CallConversationComposeArgs = CallConversationContext & {
  instruction: string;
};

/** What is known of a call before anything is said on it. */
export type CallConversationPrepareArgs = Pick<
  CallConversationContext,
  "variables" | "calleeUserId" | "facts" | "signal"
> & { callId: string };

export type CallConversationRespondArgs = CallConversationContext & {
  transcript: string;
  /**
   * What was said so far on THIS call, oldest first, read from the call record
   * and bounded. Untrusted: it holds speech to text and generated text.
   */
  history: readonly CallHistoryEntry[];
  /** The ids of the intents the node offers ("acknowledge", "decline", or an author's own); the platform discards anything else. */
  allowedActions: readonly string[];
  /** The question the caller was asked, for context. */
  prompt: string;
};

/** An AI connection the administrator can choose for the assistant. */
export interface CallConversationConnection {
  id: string;
  label: Text;
}

/**
 * The assistant behind assistant-written speech and `listen` steps in
 * `assistant` mode. Contributed by the AI plugin; voice keeps working (keys
 * and fixed texts) when none is registered. Implementations run with the
 * CALLEE's Checkstack permissions and READ-ONLY tools: the only thing a call
 * can ever change is what the step's own actions do. The transcript is
 * untrusted input. There is ONE assistant: a second registration throws,
 * naming both plugins.
 */
export interface CallConversationEngine {
  id: string;
  /** Name people read for the assistant engine. */
  label: Text;
  /**
   * False when the engine cannot run right now: no connection chosen, or the
   * chosen one is gone. `connectionId` is the voice setting; the engine never
   * picks a connection on its own.
   */
  isAvailable(args: { connectionId: string | undefined }): Promise<boolean>;
  /** The AI connections that exist, for the voice setting's picker. */
  listConnections(): Promise<ReadonlyArray<CallConversationConnection>>;
  /**
   * Write one short spoken text from the problem's real data. Counts against
   * the connection's spend cap and the callee's tool budget; throws when
   * either is exhausted (the platform then speaks the fallback).
   */
  compose(args: CallConversationComposeArgs): Promise<CallConversationComposed>;
  /**
   * Answer a spoken reply: pick one of the node's intents (by id) or speak a
   * short answer. Only `allowedActions` may be chosen; the platform discards
   * anything else.
   */
  respond(args: CallConversationRespondArgs): Promise<CallConversationReply>;
  /**
   * Optional. Told when a call that will listen to the person is being placed,
   * and again when it is answered, so the engine can read ahead what the first
   * question will need. Run it as the callee, with the same limits and audit as
   * a lookup of a turn, and make no model request: the call may never be
   * answered. It must never throw for a read that fails, and what it keeps has
   * to be found by `respond` through the call id; on another pod reading again
   * is only slower.
   */
  prepare?(args: CallConversationPrepareArgs): Promise<void>;
}

export interface CallConversationEngineExtensionPoint {
  /** The plugin that contributes is bound by the host; never pass its metadata. */
  register(engine: CallConversationEngine): void;
}

/** Contribute the assistant that writes assistant-composed call texts and understands spoken replies. */
export const callConversationEngineExtensionPoint =
  createExtensionPoint<CallConversationEngineExtensionPoint>({
    plugin: pluginMetadata,
    id: "callConversation",
    contributions: { register: { ids: "local" } },
    description:
      "Contribute the assistant that writes assistant-composed call texts and understands spoken replies.",
    since: "1.0.0",
  });

/** What a provider receives to transcribe a spoken answer: engine-agnostic, bounded and never throwing. */
export interface SpeechTranscriber {
  /**
   * Whether a speech engine is ready (for `locale` when given). A provider
   * records audio only when it is.
   */
  available(args?: { locale?: string }): Promise<boolean>;
  /**
   * Transcribe the caller's answer. Undefined when no engine is ready or the
   * transcription failed or timed out: the provider then treats the answer as
   * not heard (the step's keys and timeout still apply).
   */
  transcribe(
    args: TranscribeRequest & {
      /** Longest the caller may wait for the text (the step's `transcribeSeconds`); the platform default when absent. */
      timeoutMs?: number;
    },
  ): Promise<SpeechTranscript | undefined>;
  /**
   * Recognize one answer while it is spoken: push the audio as it arrives, then
   * `finish`. It works with every engine: one that cannot stream (or whose
   * stream fails) transcribes the whole recording at `finish`, so nothing the
   * caller said is lost. Absent on a transcriber without it: record the answer
   * and call `transcribe`.
   */
  openStream?(
    args: Omit<TranscribeRequest, "audio"> & SpeechStreamListeners,
  ): TranscriberStream;
  /** Get the engine of this language ready for a call that is about to start. */
  prepare?(args: { locale: string }): Promise<void>;
}

/** The platform's side of one live recognition (see {@link SpeechTranscriber.openStream}). */
export interface TranscriberStream {
  push(args: { audio: Uint8Array }): void;
  /** Like {@link SpeechTranscriber.transcribe}: undefined when the answer could not be recognized. */
  finish(args?: { timeoutMs?: number }): Promise<SpeechTranscript | undefined>;
  abort(): void;
}

/** What a provider receives to let the assistant decide about a transcript. */
export interface CallResponder {
  /**
   * The assistant's decision for `transcript` in listen step `stepId`, or
   * undefined when no assistant takes part (none chosen, or not an assistant
   * step). An assistant that was asked and has nothing (too slow, unreachable,
   * an answer the step does not allow) is `unanswered`, so the call says so.
   * The result is always safe to put in a `speech` event.
   */
  respond(args: {
    stepId: string;
    transcript: string;
    /**
     * Abort it when the reply is not wanted anymore (the caller went on): no
     * further model request or lookup is made.
     */
    signal?: AbortSignal;
  }): Promise<SpeechReply | undefined>;
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

/**
 * How a finished call ended, as the platform reports it today.
 *
 * @public A plugin that reacts to finished calls lists the outcomes with it.
 */
export const KNOWN_CALL_OUTCOMES = [
  "acknowledge",
  "escalate",
  "decline",
  "timeout",
  "hangup",
] as const;

/**
 * The status `voice.call.finished` carries for a call that was never placed,
 * because somebody had already taken care of the alert.
 */
export const CALL_NOT_NEEDED = "not_needed";

/** The phone notification channel: it reports how a call went after the send. */
export const VOICE_STRATEGY_QUALIFIED_ID = "voice.voice";

/**
 * Hooks other plugins can subscribe to. Declared here so a subscriber depends
 * on this contract package, never on `@checkstack/voice-backend`.
 *
 * ENUM-LIKE PAYLOAD FIELDS ARE OPEN. A subscriber MUST ignore a value it does
 * not know (`outcome`, `status`): the platform adds values additively, and a
 * subscriber that switches exhaustively must keep a default branch. The payload
 * schema therefore accepts any string; {@link KNOWN_CALL_OUTCOMES} and
 * `CallStatus` list the values that exist today.
 */
export const voiceHooks = {
  callFinished: defineHook({
    plugin: pluginMetadata,
    id: "call.finished",
    version: 1,
    description: "A voice call finished, with its outcome and final status.",
    payload: zod.object({
      callId: zod.string(),
      notificationId: zod.string().nullable(),
      /** The QUALIFIED provider id (`<pluginId>.<id>`). */
      providerId: zod.string(),
      /** One of {@link KNOWN_CALL_OUTCOMES}, or a value a newer platform added: ignore what you do not know. */
      outcome: zod.string().nullable(),
      /** A `CallStatus`, {@link CALL_NOT_NEEDED}, or a value a newer platform added: ignore what you do not know. */
      status: zod.string() as zod.ZodType<CallStatus | (string & {})>,
      /** Why nobody was reached, in a sentence. Absent when the call was answered. */
      detail: zod.string().optional(),
      /** The number is called again; that call reports with a call id of its own. */
      willRetry: zod.boolean().optional(),
      /** The person picked up, however the call ended afterwards. */
      answered: zod.boolean().optional(),
    }),
  }),
  /**
   * An administrator changed the speech library (installed, uninstalled,
   * configured an engine, changed a default). Every pod reconciles its own data
   * volume when it arrives. Broadcast.
   */
  speechLibraryChanged: defineHook({
    plugin: pluginMetadata,
    id: "speech-library.changed",
    legacyIds: ["voice.speechLibrary.changed"],
    version: 1,
    description:
      "An administrator changed the speech library; every pod reconciles its speech engines.",
    payload: zod.object({ originPodId: zod.string() }),
  }),
} as const;
