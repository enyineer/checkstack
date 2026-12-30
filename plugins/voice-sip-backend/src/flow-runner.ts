/**
 * Drives a compiled call flow over a connected SIP call.
 *
 * WHAT to say or do is decided by the voice platform's own interpreter
 * (`interpretCall` from `@checkstack/voice-backend-api`, a pure state machine
 * that runs every node with the node type registered for it);
 * this file only performs its commands (speak, pause, collect a key) and feeds
 * the results back. Nothing here is durable: every key press is reported
 * through a `digits` CallEvent, and the platform derives the outcome from them.
 *
 * Reporting: after every gather the runner calls `onInput` with the step id and
 * the digits pressed, or EMPTY digits when nobody pressed anything in time. The
 * provider turns those into `digits` / `timeout` CallEvents, so the platform
 * replaying our events through the same interpreter reaches the same state as
 * this in-process run (including `onTimeout` goto/repeat/hangup).
 */
import {
  ANSWER_NOT_RECORDED_TEXT,
  interpretCall,
  understandSpeech,
  type CallResponder,
  type FlowNodeRegistry,
  type SpeechTranscriber,
  type TtsResult,
  type TtsSynthesizer,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  isCompiledListenNode,
  type CallCommand,
  type CompiledCallFlow,
  type InterpreterEvent,
  type InterpreterState,
  type SpeechReply,
} from "@checkstack/voice-common";
import { decodeToLinear } from "./rtp/g711";
import type {
  GatherArgs,
  GatherResult,
  ListenArgs,
  ListenResult,
} from "./outbound-call";
import type { PlaybackResult } from "./rtp/session";

/** The slice of an active call the runner needs (an `ActiveSipCall` fits). */
export interface FlowCall {
  readonly hasEnded: boolean;
  say(args: { pcm: Uint8Array }): Promise<PlaybackResult>;
  pause(args: { ms: number }): Promise<void>;
  gather(args: GatherArgs): Promise<GatherResult>;
  listen(args: ListenArgs): Promise<ListenResult>;
  hangup(): Promise<void>;
}

export interface FlowRunResult {
  /** The interpreter's final state (outcome included when the flow finished). */
  state: InterpreterState;
  /** Why the run stopped. */
  stoppedBy: "flow_finished" | "callee_hung_up" | "answer_not_stored" | "aborted";
}

/** 8 kHz 16-bit little-endian mono PCM from what a TTS engine produced. */
export function ttsToPcm({ result }: { result: TtsResult }): Uint8Array {
  if (result.format === "pcm_s16le_8k") return result.audio;
  // g711_ulaw_8k: expand to linear; the RTP session re-encodes to the negotiated law.
  const linear = decodeToLinear({ data: result.audio, law: "ulaw" });
  return new Uint8Array(linear.buffer, linear.byteOffset, linear.byteLength);
}

export interface RunFlowArgs {
  call: FlowCall;
  flow: CompiledCallFlow;
  /** The installed flow node types (the interpreter runs every node with them). */
  nodes: FlowNodeRegistry;
  locale: string;
  tts: TtsSynthesizer;
  /** Report the result of a gather or listen step: the digits pressed, or "" on timeout. */
  /** Resolves false when the answer could not be stored. */
  onInput: (args: {
    stepId: string;
    digits: string;
  }) => Promise<void | boolean>;
  /** Report a spoken answer of a listen step: what was heard and what the assistant decided. */
  onSpeech?: (args: {
    stepId: string;
    text: string;
    confidence: number;
    reply?: SpeechReply;
  }) => Promise<void | boolean>;
  /**
   * Speech services of the platform. Without them (or while speech recognition
   * is not ready) a `listen` step is answered by key press, exactly like a
   * `gather` step, so a missing engine or model never breaks a call.
   */
  speech?: { stt: SpeechTranscriber; assistant: CallResponder };
  signal?: AbortSignal;
  /** Silence before the first prompt so a fresh pick-up does not clip it. */
  answerPauseMs?: number;
  log?: (message: string) => void;
}

/** Long enough for the audio path to open after pickup, short enough not to be heard. */
export const ANSWER_PAUSE_MS = 200;

/** The audio of a sentence, piece by piece as it is produced. */
type Speech = AsyncIterable<Uint8Array>;

/** Ends the flow: the callee's answer is not known to the platform. */
class AnswerNotStored extends Error {}

export async function runFlow({
  call,
  flow,
  nodes,
  locale,
  tts,
  onInput,
  onSpeech,
  speech,
  signal,
  answerPauseMs = ANSWER_PAUSE_MS,
  log,
}: RunFlowArgs): Promise<FlowRunResult> {
  const speak = ({ text }: { text: string }): Speech | undefined =>
    text.trim() === "" ? undefined : pcmPieces({ tts, text, locale });

  let state = initialInterpreterState();
  let event: InterpreterEvent | undefined = { type: "start" };
  if (answerPauseMs > 0) await call.pause({ ms: answerPauseMs });

  while (event !== undefined) {
    if (signal?.aborted) return { state, stoppedBy: "aborted" };
    if (call.hasEnded) {
      event = { type: "hangup" };
    }
    const result = interpretCall({ flow, state, event, nodes });
    state = result.state;
    event = undefined;
    if (call.hasEnded) return { state, stoppedBy: "callee_hung_up" };

    for (const command of result.commands) {
      if (signal?.aborted) return { state, stoppedBy: "aborted" };
      let next: InterpreterEvent | undefined;
      try {
        next = await perform({
          command,
          call,
          flow,
          locale,
          speak,
          onInput,
          onSpeech,
          speech,
          log,
        });
      } catch (error) {
        if (!(error instanceof AnswerNotStored)) throw error;
        // Confirming it would tell the callee the alert is taken care of.
        await sayAll({
          call,
          speech: speak({ text: ANSWER_NOT_RECORDED_TEXT }),
        });
        return { state, stoppedBy: "answer_not_stored" };
      }
      if (next !== undefined) event = next;
      if (call.hasEnded && event === undefined) break;
    }
    if (state.status === "done") break;
    if (event === undefined && !call.hasEnded) break; // nothing to wait on: finished
  }
  return {
    state,
    stoppedBy:
      call.hasEnded && state.outcome === undefined
        ? "callee_hung_up"
        : "flow_finished",
  };
}

async function* pcmPieces({
  tts,
  text,
  locale,
}: {
  tts: TtsSynthesizer;
  text: string;
  locale: string;
}): Speech {
  for await (const piece of tts.synthesizeStream({ text, locale })) {
    yield ttsToPcm({ result: piece });
  }
}

/** Play a sentence that is not interrupted by keys. */
async function sayAll({
  call,
  speech,
}: {
  call: FlowCall;
  speech: Speech | undefined;
}): Promise<void> {
  if (speech === undefined) return;
  for await (const pcm of speech) {
    if (call.hasEnded) break;
    await call.say({ pcm });
  }
}

async function perform({
  command,
  call,
  flow,
  locale,
  speak,
  onInput,
  onSpeech,
  speech,
  log,
}: {
  command: CallCommand;
  call: FlowCall;
  flow: CompiledCallFlow;
  locale: string;
  speak: (args: { text: string }) => Speech | undefined;
  onInput: RunFlowArgs["onInput"];
  onSpeech: RunFlowArgs["onSpeech"];
  speech: RunFlowArgs["speech"];
  log?: (message: string) => void;
}): Promise<InterpreterEvent | undefined> {
  switch (command.type) {
    case "say": {
      // Piece by piece: the first words play while the rest is still being synthesized.
      await sayAll({ call, speech: speak({ text: command.text }) });
      return undefined;
    }
    case "pause": {
      await call.pause({ ms: command.seconds * 1000 });
      return undefined;
    }
    case "listen": {
      if (
        speech !== undefined &&
        onSpeech !== undefined &&
        (await speech.stt.available())
      ) {
        return listenForSpeech({
          command,
          call,
          flow,
          locale,
          speak,
          onInput,
          onSpeech,
          speech,
        });
      }
      // No speech recognition: the step is answered by key press (its keys still apply).
      log?.(
        `listen step ${command.stepId}: speech recognition is not ready, collecting a key press instead`,
      );
      return collectKey({ command, call, speak, onInput });
    }
    case "gather": {
      return collectKey({ command, call, speak, onInput });
    }
    case "hangup":
    case "outcome": {
      return undefined;
    }
  }
}

/** Prompt and collect one key press (or nothing before the timeout). */
async function collectKey({
  command,
  call,
  speak,
  onInput,
}: {
  command: Extract<CallCommand, { type: "gather" | "listen" }>;
  call: FlowCall;
  speak: (args: { text: string }) => Speech | undefined;
  onInput: RunFlowArgs["onInput"];
}): Promise<InterpreterEvent | undefined> {
  const promptPcm = speak({ text: command.prompt });
  const gathered = await call.gather({
    promptPcm,
    timeoutMs: command.timeoutSeconds * 1000,
    maxDigits: 1,
  });
  if (gathered.reason === "hangup") return { type: "hangup" };
  const stored = await onInput({
    stepId: command.stepId,
    digits: gathered.digits,
  });
  // A silence that was not reported is not an answer that got lost.
  if (stored === false && gathered.digits !== "") throw new AnswerNotStored();
  return gathered.digits === ""
    ? { type: "timeout", stepId: command.stepId }
    : { type: "digits", stepId: command.stepId, digits: gathered.digits };
}

/**
 * Prompt, record the spoken answer, transcribe it and let the call assistant
 * (assistant mode) decide. A key press wins over speech at every point. An
 * answer that could not be transcribed is reported as heard-nothing-usable
 * (empty text), so the interpreter apologizes and asks again within the step's
 * own repeat budget.
 */
async function listenForSpeech({
  command,
  call,
  flow,
  locale,
  speak,
  onInput,
  onSpeech,
  speech,
}: {
  command: Extract<CallCommand, { type: "listen" }>;
  call: FlowCall;
  flow: CompiledCallFlow;
  locale: string;
  speak: (args: { text: string }) => Speech | undefined;
  onInput: RunFlowArgs["onInput"];
  onSpeech: NonNullable<RunFlowArgs["onSpeech"]>;
  speech: NonNullable<RunFlowArgs["speech"]>;
}): Promise<InterpreterEvent | undefined> {
  const promptPcm = speak({ text: command.prompt });
  const heard = await call.listen({
    promptPcm,
    timeoutMs: command.timeoutSeconds * 1000,
    maxMs: command.maxSeconds * 1000,
  });
  switch (heard.reason) {
    case "hangup": {
      return { type: "hangup" };
    }
    case "digits": {
      const stored = await onInput({
        stepId: command.stepId,
        digits: heard.digits,
      });
      if (stored === false) throw new AnswerNotStored();
      return { type: "digits", stepId: command.stepId, digits: heard.digits };
    }
    case "timeout": {
      await onInput({ stepId: command.stepId, digits: "" });
      return { type: "timeout", stepId: command.stepId };
    }
    case "speech": {
      const step = flow.nodes.find(
        (candidate) => candidate.id === command.stepId,
      );
      if (!isCompiledListenNode(step))
        return { type: "timeout", stepId: command.stepId };
      const hints = step.speech.flatMap((intent) => intent.phrases);
      const transcript = await speech.stt.transcribe({
        audio: heard.pcm,
        format: "pcm_s16le_8k",
        locale,
        hints,
        timeoutMs: step.transcribeSeconds * 1000,
      });
      const text = transcript?.text ?? "";
      const confidence = transcript?.confidence ?? 0;
      const reply = await understandSpeech({
        step,
        text,
        confidence,
        responder: speech.assistant,
      });
      const stored = await onSpeech({
        stepId: command.stepId,
        text,
        confidence,
        ...(reply === undefined ? {} : { reply }),
      });
      if (stored === false) throw new AnswerNotStored();
      return {
        type: "speech",
        stepId: command.stepId,
        text,
        confidence,
        ...(reply === undefined ? {} : { reply }),
      };
    }
  }
}
