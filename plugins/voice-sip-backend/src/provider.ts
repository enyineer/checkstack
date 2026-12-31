/**
 * The `VoiceProvider` adapter for direct SIP.
 *
 * `placeCall` dials over the configured trunk, reports the call lifecycle as
 * CallEvents (`ringing`, `answered`, `no_answer`, `busy`, `failed`,
 * `completed`, and `digits` carrying the current gather step id) and runs the
 * call flow in-process through the platform's interpreter (see `flow-runner.ts`).
 *
 * State and scale: the RTP socket, the SIP dialog and the in-flight call map
 * are pod-local bookkeeping for the lifetime of one call (see
 * `sip/endpoint-pool.ts`). The call record and its outcome are durable on the
 * platform side, fed only by the CallEvents emitted here. Placing the same
 * `callId` twice on one pod is a no-op; cross-pod idempotency is the queue
 * job's `(callId)` key on the platform side.
 */
import { extractErrorMessage } from "@checkstack/common";
import {
  type PhoneConnectionTestOutcome,
  reportAnswer,
  type CallFillers,
  type CallResponder,
  type TtsResult,
  FlowNodeRegistry,
  SpeechTranscriber,
  TtsSynthesizer,
  VoiceProvider,
} from "@checkstack/voice-backend-api";
import type {
  CallEvent,
  CallFailure,
  PlaceCallRequest,
} from "@checkstack/voice-common";
import {
  describeConfig,
  resolveSipConfig,
  sipVersionedConfig,
  type SipConfig,
} from "./config";
import {
  reachFailure,
  setupFailure,
  UNANSWERED_CHECK_MESSAGE,
  unexplained,
} from "./failure";
import {
  ANSWER_PAUSE_MAX_MS,
  ANSWER_PAUSE_MS,
  runFlow,
  ttsToPcm,
} from "./flow-runner";
import { dial, type DialLogger, type DialResult } from "./outbound-call";
import { defaultEndpointPool, type EndpointPool } from "./sip/endpoint-pool";
import { probeOptions, type OptionsProbe } from "./sip/options";
import { connectTrunk } from "./sip/failover";
import { cleanPhoneNumber } from "./phone-number";
import { tonePcm } from "./rtp/tone";

export interface SipProviderOptions {
  pool?: EndpointPool;
  logger?: DialLogger;
  /** Silence after answer before the first prompt (ms). */
  answerPauseMs?: number;
}

/** A CallEvent without the fields the adapter fills in. */
type EventInput = CallEvent extends infer E
  ? E extends unknown
    ? Omit<E, "callId" | "at">
    : never
  : never;

type LifecycleType =
  "ringing" | "answered" | "no_answer" | "busy" | "completed";

const noopLogger: DialLogger = { debug: () => {}, warn: () => {} };

export function createSipVoiceProvider({
  pool = defaultEndpointPool,
  logger = noopLogger,
  answerPauseMs,
}: SipProviderOptions = {}): VoiceProvider {
  /** callIds running on THIS pod (pod-local bookkeeping, see header). */
  const running = new Map<string, Promise<void>>();

  const placeCall: VoiceProvider["placeCall"] = async ({
    config,
    request,
    onEvent,
    tts,
    stt,
    assistant,
    thinkingSound,
    fillers,
    bargeIn,
    flowNodes,
    signal,
  }) => {
    const existing = running.get(request.callId);
    if (existing !== undefined) {
      logger.debug(
        `Call ${request.callId} is already running on this pod, ignoring duplicate placeCall`,
      );
      return existing;
    }
    const run = runCall({
      config,
      request,
      onEvent,
      tts,
      speech: { stt, assistant },
      thinkingSound,
      fillers,
      bargeIn,
      nodes: flowNodes,
      signal,
      pool,
      logger,
      answerPauseMs,
    });
    running.set(request.callId, run);
    try {
      await run;
    } finally {
      running.delete(request.callId);
    }
  };

  const test: VoiceProvider["testConnection"] = async (args: {
    config: unknown;
    to: string;
    tts?: TtsSynthesizer;
  }) => {
    return testTrunk({ ...args, pool, logger });
  };

  return {
    id: "sip",
    label: "SIP trunk (direct)",
    capabilities: {
      usesPlatformSpeech: true,
      dtmf: true,
      speechInput: true,
      sip: true,
    },
    config: sipVersionedConfig,
    placeCall,
    testConnection: test,
  };
}

async function runCall({
  config: rawConfig,
  request,
  onEvent,
  tts,
  speech,
  thinkingSound,
  fillers,
  bargeIn,
  nodes,
  signal,
  pool,
  logger,
  answerPauseMs,
}: {
  config: unknown;
  request: PlaceCallRequest;
  onEvent: (event: CallEvent) => Promise<void>;
  tts: TtsSynthesizer;
  speech: { stt: SpeechTranscriber; assistant: CallResponder };
  thinkingSound?: TtsResult;
  fillers?: CallFillers;
  bargeIn?: boolean;
  nodes: FlowNodeRegistry;
  signal?: AbortSignal;
  pool: EndpointPool;
  logger: DialLogger;
  answerPauseMs?: number;
}): Promise<void> {
  /**
   * Events are reported one after the other, each with the time it happened:
   * reported side by side, "ringing" could be stored after "answered".
   */
  let reported: Promise<unknown> = Promise.resolve();
  const emit = (event: EventInput): Promise<boolean> => {
    const at = new Date().toISOString();
    const report = reported.then(() =>
      reportAnswer({
        report: () => onEvent({ ...event, callId: request.callId, at }),
        onFailure: (error) =>
          logger.warn(
            `Reporting ${event.type} for call ${request.callId} failed: ${extractErrorMessage(error)}`,
          ),
      }),
    );
    reported = report;
    return report;
  };
  /** Nothing on the line waits for these: a slow store never delays the greeting. */
  const progress = (type: "ringing" | "answered") => void emit({ type });
  const lifecycle = async (type: LifecycleType, detail?: string) => {
    await emit({ type, ...(detail === undefined ? {} : { detail }) });
  };
  const failed = async (failure: CallFailure) => {
    await emit({ type: "failed", failure });
  };

  const resolved = resolveSipConfig({ input: rawConfig });
  if (!resolved.ok) {
    await failed(setupFailure(resolved.message));
    return;
  }
  const config: SipConfig = resolved.config;
  logger.debug(
    `Call ${request.callId}: dialing via ${describeConfig({ config })}`,
  );

  // Load the speech recognition while the phone rings.
  void speech.stt.prepare?.({ locale: request.locale })?.catch(() => {});

  let result: DialResult;
  try {
    result = await dial({
      config,
      to: request.to,
      pool,
      logger,
      signal,
      onRinging: () => progress("ringing"),
    });
  } catch (error) {
    await failed(unexplained(extractErrorMessage(error)));
    return;
  }
  if (result.kind !== "answered") {
    await (result.kind === "failed"
      ? failed(result.failure)
      : lifecycle(result.kind, result.detail));
    return;
  }

  const { call } = result;
  const onAbort = () => void call.hangup();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    progress("answered");
    const run = await runFlow({
      call,
      flow: request.flow,
      locale: request.locale,
      tts,
      speech,
      thinkingSound:
        thinkingSound && ttsToPcm({ result: thinkingSound }),
      fillers: fillers && { callId: request.callId, phrases: fillers },
      variables: request.variables,
      bargeIn,
      nodes,
      signal,
      answerPauseMs,
      log: (message) => logger.debug(`Call ${request.callId}: ${message}`),
      onInput: ({ stepId, digits }) =>
        emit(
          digits === ""
            ? { type: "timeout", stepId }
            : { type: "digits", stepId, digits },
        ),
      onSpeech: ({
        stepId,
        text,
        confidence,
        reply,
        timing,
        matchText,
        turn,
      }) =>
        emit({
          ...(matchText === undefined ? {} : { matchText }),
          ...(turn === undefined ? {} : { turn }),
          ...(timing === undefined ? {} : { timing }),
          type: "speech",
          stepId,
          text,
          confidence,
          ...(reply === undefined ? {} : { reply }),
        }),
    });
    if (!call.hasEnded) await call.hangup();
    const reason = await call.closeWhenEnded();
    const detail =
      run.stoppedBy === "answer_not_stored"
        ? "The answer could not be recorded"
        : run.stoppedBy === "callee_hung_up" || reason === "remote_hangup"
          ? "The callee hung up"
          : run.stoppedBy === "aborted"
            ? "Call aborted by the platform"
            : reason === "max_duration"
              ? "Maximum call duration reached"
              : "Call flow finished";
    await lifecycle("completed", detail);
  } catch (error) {
    logger.warn(
      `Call ${request.callId} failed during the flow: ${extractErrorMessage(error)}`,
    );
    await call.hangup().catch(() => {});
    await failed(unexplained(`Call flow error: ${extractErrorMessage(error)}`));
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * Check the config; with a destination also place a short call. Without a
 * destination only a SIP OPTIONS probe runs, which proves the trunk is
 * reachable. A spoken sentence needs a TTS synthesizer; when the platform does
 * not pass one the call plays a short two-tone chime instead.
 */
async function testTrunk({
  config: rawConfig,
  to,
  tts,
  pool,
  logger,
}: {
  config: unknown;
  to: string;
  tts?: TtsSynthesizer;
  pool: EndpointPool;
  logger: DialLogger;
}): Promise<PhoneConnectionTestOutcome> {
  const resolved = resolveSipConfig({ input: rawConfig });
  if (!resolved.ok) {
    return {
      ok: false,
      message: resolved.message,
      failure: setupFailure(resolved.message),
    };
  }
  const { config } = resolved;

  if (to.trim() === "") {
    // A registration that succeeded proves the address and the sign-in, also
    // for a trunk that ignores OPTIONS.
    const registered = config.register && config.username !== undefined;
    const connected = await connectTrunk<{
      probe: OptionsProbe;
      server: string;
    }>({
      config,
      pool,
      attempt: async ({ lease, limitMs }) => {
        try {
          const probe = await probeOptions({
            endpoint: lease.endpoint,
            domain: config.domain ?? config.host,
            user: cleanPhoneNumber({ number: config.fromNumber }),
            timeoutMs: limitMs,
          });
          const value = { probe, server: lease.endpoint.remoteAddress };
          if (probe.reachable || registered) return { silent: false, value };
          lease.markSilent();
          // Many trunks ignore OPTIONS, so silence alone proves nothing.
          return {
            silent: true,
            failure: probe.timedOut
              ? unexplained(UNANSWERED_CHECK_MESSAGE)
              : reachFailure(probe.detail),
            value,
          };
        } finally {
          await lease.release();
        }
      },
    });
    if (!connected.ok) {
      const { failure } = connected;
      return {
        ok: false,
        message:
          failure.message === UNANSWERED_CHECK_MESSAGE
            ? UNANSWERED_CHECK_MESSAGE
            : connected.message,
        failure,
      };
    }
    const { probe, server } = connected.value;
    return {
      ok: true,
      checked: registered ? "sign-in" : "reach",
      message: probe.reachable
        ? `The trunk answered OPTIONS with ${probe.status} ${probe.reason} from ${server} (${describeConfig({ config })})`
        : `The trunk accepted the registration but did not answer OPTIONS (${describeConfig({ config })})`,
    };
  }

  // Synthesized while the phone rings, so it is heard as soon as it is answered.
  const speaking = tts
    ? tts
        .synthesize({
          text: "This is a test call from Checkstack.",
          locale: "en",
        })
        .catch((error: unknown) => {
          logger.warn(
            `Test call: speech synthesis failed, playing a chime instead: ${extractErrorMessage(error)}`,
          );
          return;
        })
    : undefined;

  const result = await dial({ config, to, pool, logger });
  if (result.kind !== "answered") {
    return {
      ok: false,
      message: `Test call to ${to} did not connect (${result.kind}). ${result.detail}`,
      failure:
        result.kind === "failed"
          ? result.failure
          : { cause: "callee", message: result.detail },
    };
  }
  const { call } = result;
  try {
    await call.answerPause({
      minMs: ANSWER_PAUSE_MS,
      maxMs: ANSWER_PAUSE_MAX_MS,
    });
    const spoken = await speaking;
    if (spoken) await call.say({ pcm: ttsToPcm({ result: spoken }) });
    const spoke = spoken !== undefined;
    if (!spoke) {
      await call.say({ pcm: tonePcm({ ms: 350, hz: 880 }) });
      await call.say({ pcm: tonePcm({ ms: 350, hz: 660 }) });
    }
    return {
      ok: true,
      checked: "call",
      message: `Test call to ${to} was answered and played ${spoke ? "a spoken test sentence" : "a test chime"}`,
    };
  } finally {
    await call.hangup();
  }
}
