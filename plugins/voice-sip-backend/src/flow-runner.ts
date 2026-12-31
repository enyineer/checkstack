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
  recognitionHints,
  understandSpeech,
  type CallFillers,
  type CallResponder,
  type FlowNodeRegistry,
  type SpeechTranscriber,
  type TtsResult,
  type TtsSynthesizer,
  type TranscriberStream,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  isCompiledListenNode,
  THINKING_DELAY_MS,
  type FillerPhrases,
  type CallCommand,
  type CompiledCallFlow,
  type CompiledListenNode,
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
  ThinkArgs,
  Thinking,
} from "./outbound-call";
import type { PlaybackResult } from "./rtp/session";
import {
  scheduleFillers,
  type FillerClip,
  type FillerCounts,
} from "./waiting-phrases";

/** The slice of an active call the runner needs (an `ActiveSipCall` fits). */
export interface FlowCall {
  readonly hasEnded: boolean;
  say(args: { pcm: Uint8Array }): Promise<PlaybackResult>;
  pause(args: { ms: number }): Promise<void>;
  answerPause(args: { minMs: number; maxMs: number }): Promise<void>;
  gather(args: GatherArgs): Promise<GatherResult>;
  listen(args: ListenArgs): Promise<ListenResult>;
  think(args: ThinkArgs): Thinking;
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
    timing?: {
      recognitionMs?: number;
      answerMs?: number;
      silenceMs?: number;
    };
  }) => Promise<void | boolean>;
  /** 8 kHz PCM heard while a spoken answer is worked out; absent: silence. */
  thinkingSound?: Uint8Array;
  /**
   * Short phrases said when the assistant takes long, with their audio; the
   * call id picks them.
   */
  fillers?: { callId: string; phrases: CallFillers };
  /** The call's template variables: their names are recognition hints. */
  variables?: Record<string, string>;
  /**
   * Speech services of the platform. Without them (or while speech recognition
   * is not ready) a `listen` step is answered by key press, exactly like a
   * `gather` step, so a missing engine or model never breaks a call.
   */
  speech?: { stt: SpeechTranscriber; assistant: CallResponder };
  signal?: AbortSignal;
  /**
   * Time from the pick-up to the first prompt, so its first words are heard;
   * a callee speaking then is let finish (up to ANSWER_PAUSE_MAX_MS).
   */
  answerPauseMs?: number;
  log?: (message: string) => void;
}

/**
 * However long the caller has been quiet, no sound for a reply that is ready
 * this soon: it would start only to be faded out again.
 */
export const THINKING_GRACE_MS = 600;

/**
 * With phrases to say, the sound of an assistant step waits this long after the
 * caller stopped talking, so the usual order is silence, phrase, sound.
 */
export const FILLER_SOUND_HOLD_MS = 1500;

/** The phrases of the call as audio, and how many of them were said. */
interface Fillers {
  callId: string;
  phrases: FillerPhrases<FillerClip>;
  counts: FillerCounts;
}

/** The phrases that have audio, as the phone line plays it. */
function fillerClips(list: CallFillers["first"]): FillerClip[] {
  return list.flatMap(({ text, audio }) =>
    audio ? [{ text, pcm: ttsToPcm({ result: audio }) }] : [],
  );
}

function fillersOf(fillers: RunFlowArgs["fillers"]): Fillers | undefined {
  if (!fillers) return;
  return {
    callId: fillers.callId,
    phrases: {
      first: fillerClips(fillers.phrases.first),
      longer: fillerClips(fillers.phrases.longer),
    },
    counts: { first: 0, longer: 0 },
  };
}

/** The wait for what the call says to a spoken answer, until its first words. */
interface Turn {
  thinking?: { handle: Thinking; stepId: string };
  /** A key pressed while the reply was produced, for the step it was pressed in. */
  key?: { stepId: string; digits: string };
}

/**
 * Keep the thinking sound until the first words are there, then fade it out.
 * Returns the speech unchanged otherwise.
 */
async function whenReady({
  turn,
  speech,
}: {
  turn: Turn;
  speech: Speech | undefined;
}): Promise<{ speech: Speech | undefined; pressed?: string }> {
  const waiting = turn.thinking;
  if (!waiting) return { speech };
  const pieces = speech?.[Symbol.asyncIterator]();
  const first = await pieces?.next();
  turn.thinking = undefined;
  await waiting.handle.stop();
  async function* all(): Speech {
    if (!pieces || !first || first.done) return;
    yield first.value;
    for (let next = await pieces.next(); !next.done; next = await pieces.next())
      yield next.value;
  }
  return {
    speech: speech === undefined ? undefined : all(),
    pressed: waiting.handle.pressed,
  };
}

/**
 * Speech starts this long after the pick-up: a mobile phone needs about a
 * second to open its audio path and to reach the ear, and more silence than
 * that sounds like a dead line.
 */
export const ANSWER_PAUSE_MS = 1200;
/**
 * The longest a greeting (or a noisy line) holds the first words back: enough
 * for a name and a "hello", then the call starts anyway.
 */
export const ANSWER_PAUSE_MAX_MS = 3000;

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
  thinkingSound,
  fillers,
  variables,
  signal,
  answerPauseMs = ANSWER_PAUSE_MS,
  log,
}: RunFlowArgs): Promise<FlowRunResult> {
  const speak = ({ text }: { text: string }): Speech | undefined =>
    text.trim() === "" ? undefined : pcmPieces({ tts, text, locale });

  let state = initialInterpreterState();
  let event: InterpreterEvent | undefined = { type: "start" };
  if (answerPauseMs > 0) {
    await call.answerPause({
      minMs: answerPauseMs,
      maxMs: Math.max(answerPauseMs, ANSWER_PAUSE_MAX_MS),
    });
  }
  const turn: Turn = {};
  const phrases = fillersOf(fillers);
  // The speech engine of this language is made ready before the first question.
  void speech?.stt.prepare?.({ locale })?.catch(() => {});
  const quiet = async () => {
    const waiting = turn.thinking;
    turn.thinking = undefined;
    await waiting?.handle.stop();
  };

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
          thinkingSound,
          fillers: phrases,
          variables,
          history: state.history ?? [],
          turn,
          commands: result.commands,
          log,
        });
      } catch (error) {
        if (!(error instanceof AnswerNotStored)) throw error;
        await quiet();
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
    if (state.status === "done") {
      await quiet();
      break;
    }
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
  thinkingSound,
  fillers,
  variables,
  history,
  turn,
  commands,
  log,
}: {
  fillers: Fillers | undefined;
  thinkingSound: RunFlowArgs["thinkingSound"];
  variables: RunFlowArgs["variables"];
  history: NonNullable<InterpreterState["history"]>;
  turn: Turn;
  /** All commands of this turn (to see whether the same step asks again). */
  commands: readonly CallCommand[];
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
  // A key pressed while the reply was produced answers the question at once.
  if (
    (command.type === "gather" || command.type === "listen") &&
    turn.key?.stepId === command.stepId
  ) {
    const { digits, stepId } = turn.key;
    turn.key = undefined;
    const stored = await onInput({ stepId, digits });
    if (stored === false) throw new AnswerNotStored();
    return { type: "digits", stepId, digits };
  }
  switch (command.type) {
    case "say": {
      if (turn.key) return undefined;
      const stepId = turn.thinking?.stepId;
      // Piece by piece: the first words play while the rest is still being synthesized.
      const next = await whenReady({
        turn,
        speech: speak({ text: command.text }),
      });
      const asksAgain = commands.some(
        (candidate) =>
          (candidate.type === "gather" || candidate.type === "listen") &&
          candidate.stepId === stepId,
      );
      if (next.pressed !== undefined && stepId !== undefined && asksAgain) {
        turn.key = { stepId, digits: next.pressed };
        return undefined;
      }
      await sayAll({ call, speech: next.speech });
      return undefined;
    }
    case "pause": {
      await whenReady({ turn, speech: undefined });
      await call.pause({ ms: command.seconds * 1000 });
      return undefined;
    }
    case "listen": {
      if (
        speech !== undefined &&
        onSpeech !== undefined &&
        (await speech.stt.available({ locale }))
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
          thinkingSound,
          fillers,
          variables,
          history,
          turn,
        });
      }
      // No speech recognition: the step is answered by key press (its keys still apply).
      log?.(
        `listen step ${command.stepId}: speech recognition is not ready, collecting a key press instead`,
      );
      return collectKey({ command, call, speak, onInput, turn });
    }
    case "gather": {
      return collectKey({ command, call, speak, onInput, turn });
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
  turn,
}: {
  command: Extract<CallCommand, { type: "gather" | "listen" }>;
  call: FlowCall;
  speak: (args: { text: string }) => Speech | undefined;
  onInput: RunFlowArgs["onInput"];
  turn: Turn;
}): Promise<InterpreterEvent | undefined> {
  const { speech: promptPcm } = await whenReady({
    turn,
    speech: speak({ text: command.prompt }),
  });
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
  thinkingSound,
  fillers,
  variables,
  history,
  turn,
}: {
  fillers: Fillers | undefined;
  thinkingSound: RunFlowArgs["thinkingSound"];
  variables: RunFlowArgs["variables"];
  history: NonNullable<InterpreterState["history"]>;
  turn: Turn;
  command: Extract<CallCommand, { type: "listen" }>;
  call: FlowCall;
  flow: CompiledCallFlow;
  locale: string;
  speak: (args: { text: string }) => Speech | undefined;
  onInput: RunFlowArgs["onInput"];
  onSpeech: NonNullable<RunFlowArgs["onSpeech"]>;
  speech: NonNullable<RunFlowArgs["speech"]>;
}): Promise<InterpreterEvent | undefined> {
  const { speech: promptPcm } = await whenReady({
    turn,
    speech: speak({ text: command.prompt }),
  });
  const step = flow.nodes.find((candidate) => candidate.id === command.stepId);
  const hints = isCompiledListenNode(step)
    ? recognitionHints({
        phrases: step.speech.flatMap((intent) => intent.phrases),
        variables,
        spoken: history.map((entry) => entry.text),
      })
    : [];
  const openStream = speech.stt.openStream?.bind(speech.stt);
  const heard = await call.listen({
    promptPcm,
    timeoutMs: command.timeoutSeconds * 1000,
    maxMs: command.maxSeconds * 1000,
    ...(openStream && isCompiledListenNode(step)
      ? {
          openStream: (listeners) =>
            openStream({
              format: "pcm_s16le_8k",
              locale,
              hints,
              ...listeners,
            }),
        }
      : {}),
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
      if (!isCompiledListenNode(step)) {
        heard.stream?.abort();
        return { type: "timeout", stepId: command.stepId };
      }
      const filled = step.mode === "assistant" ? fillers : undefined;
      const thinking = call.think({
        sound: thinkingSound,
        delayMs: Math.max(
          THINKING_GRACE_MS,
          THINKING_DELAY_MS - heard.quietMs,
          filled ? FILLER_SOUND_HOLD_MS - heard.quietMs : 0,
        ),
      });
      const { handle, asked } = withFillers({
        thinking,
        fillers: filled,
        quietMs: heard.quietMs,
      });
      turn.thinking = { handle, stepId: command.stepId };
      const work = understandAnswer({
        step,
        audio: heard.pcm,
        stream: heard.stream,
        silenceMs: Math.round(heard.quietMs),
        locale,
        hints,
        speech: {
          ...speech,
          assistant: {
            respond: (args) => {
              asked();
              return speech.assistant.respond(args);
            },
          },
        },
      });
      const first = await Promise.race([work, handle.interrupted]);
      if ("reason" in first) {
        // A key wins over the answer still being worked out.
        work.catch(() => {});
        heard.stream?.abort();
        turn.thinking = undefined;
        await handle.stop();
        if (first.reason === "hangup") return { type: "hangup" };
        const stored = await onInput({
          stepId: command.stepId,
          digits: first.digits,
        });
        if (stored === false) throw new AnswerNotStored();
        return {
          type: "digits",
          stepId: command.stepId,
          digits: first.digits,
        };
      }
      const { text, confidence, reply, timing } = first;
      const stored = await onSpeech({
        stepId: command.stepId,
        text,
        confidence,
        ...(reply === undefined ? {} : { reply }),
        timing,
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

/**
 * The wait, with the short phrases said into it once the assistant is asked.
 * Ending the wait starts none further; one already started is heard in full.
 */
function withFillers({
  thinking,
  fillers,
  quietMs,
}: {
  thinking: Thinking;
  fillers: Fillers | undefined;
  quietMs: number;
}): { handle: Thinking; asked: () => void } {
  if (!fillers) return { handle: thinking, asked: () => {} };
  const schedule = scheduleFillers({
    ...fillers,
    quietMs,
    say: (args) => thinking.interject(args),
  });
  return {
    handle: {
      interrupted: thinking.interrupted,
      get pressed() {
        return thinking.pressed;
      },
      interject: (args) => thinking.interject(args),
      stop: () => {
        schedule.cancel();
        return thinking.stop();
      },
    },
    asked: () => schedule.asked(),
  };
}

/** Transcribe one spoken answer and let the assistant decide, timing both. */
async function understandAnswer({
  step,
  audio,
  stream,
  silenceMs,
  locale,
  hints,
  speech,
}: {
  step: CompiledListenNode;
  audio: Uint8Array;
  /** The recognition that listened along; it keeps the audio itself. */
  stream: TranscriberStream | undefined;
  /** How long the caller had been quiet when the recording ended. */
  silenceMs: number;
  locale: string;
  hints: string[];
  speech: NonNullable<RunFlowArgs["speech"]>;
}) {
  const started = performance.now();
  const timeoutMs = step.transcribeSeconds * 1000;
  const transcript = stream
    ? await stream.finish({ timeoutMs })
    : await speech.stt.transcribe({
        audio,
        format: "pcm_s16le_8k",
        locale,
        hints,
        timeoutMs,
      });
  const transcribed = performance.now();
  const text = transcript?.text ?? "";
  const confidence = transcript?.confidence ?? 0;
  const reply = await understandSpeech({
    step,
    text,
    confidence,
    responder: speech.assistant,
  });
  return {
    text,
    confidence,
    reply,
    timing: {
      recognitionMs: Math.round(transcribed - started),
      silenceMs,
      ...(reply === undefined
        ? {}
        : { answerMs: Math.round(performance.now() - transcribed) }),
    },
  };
}
