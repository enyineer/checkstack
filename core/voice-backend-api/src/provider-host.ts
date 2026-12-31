import { pluginMetadata } from "@checkstack/voice-common";
import { createServiceRef } from "@checkstack/backend-api";
import type { FlowNodeRegistry } from "./flow-node";
import type {
  CallEvent,
  CallStatus,
  CompiledCallFlow,
  FillerPhrases,
  InterpreterState,
  SpeechReply,
} from "@checkstack/voice-common";

/** What a provider may read about one of ITS calls. */
export interface ProviderCallView {
  callId: string;
  status: CallStatus;
  /** The flow the call runs (one locale, variables rendered). */
  flow: CompiledCallFlow;
  /** Where the interpreter is: what the next webhook continues from. */
  state: InterpreterState;
}

/**
 * The voice platform as seen by a provider that cannot keep a call in one
 * process: Twilio reports progress from webhooks, and a webhook lands on any
 * pod. `placeCall`'s `onEvent` only lives on the pod that placed the call, so
 * such a provider reports through this host instead. Everything it reads is
 * durable (the call record), never pod-local.
 *
 * Every method is scoped to the calling provider: a provider can read and
 * report only calls it was asked to place.
 */
export interface VoiceProviderHost {
  /** The installed flow node types: what `interpretCall` runs the call's nodes with. */
  readonly flowNodes: FlowNodeRegistry;
  /** Apply one event to a call (any pod, serialized by the platform). */
  reportEvent(args: { providerId: string; event: CallEvent }): Promise<void>;
  /** The call's flow and interpreter state, or `undefined` when unknown or not that provider's. */
  getCall(args: {
    providerId: string;
    callId: string;
  }): Promise<ProviderCallView | undefined>;
  /**
   * What the call assistant decides about `transcript` in listen step
   * `stepId` of one of the provider's calls (assistant mode only). Put the
   * result in the `reply` field of the `speech` event; it is already limited to
   * the step's own actions or a short plain-text answer. Undefined: nothing to
   * add (not an assistant step, no AI configured, too slow). A provider with
   * its own speech recognition (Twilio) reports the text it got and calls this
   * for assistant steps; the platform never transcribes for it.
   */
  respond(args: {
    providerId: string;
    callId: string;
    stepId: string;
    transcript: string;
  }): Promise<SpeechReply | undefined>;
  /** Whether calls play the thinking sound while an answer is worked out (a voice setting). */
  thinkingSound(): Promise<boolean>;
  /**
   * The short phrases one of the provider's calls says while a reply takes
   * long, as text (the provider speaks them itself): `undefined` when the
   * setting is off, the language has none or the call is not that provider's.
   * See `PlaceCallArgs.fillers` for when to say them.
   */
  fillerPhrases(args: {
    providerId: string;
    callId: string;
  }): Promise<FillerPhrases | undefined>;
  /** Whether the caller may speak over what this call says. */
  bargeIn(args: { providerId: string; callId: string }): Promise<boolean>;
  /** The provider's saved settings (secrets decrypted), as `placeCall` receives them. */
  resolveConfig(args: { providerId: string }): Promise<unknown>;
}

/** Provided by `voice-backend`; consumed by providers that report from webhooks. */
export const voiceProviderHostRef =
  createServiceRef<VoiceProviderHost>({ plugin: pluginMetadata, id: "providerHost" });
