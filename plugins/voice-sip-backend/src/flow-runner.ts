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
  type SpeechStreamListeners,
} from "@checkstack/voice-backend-api";
import {
  ECHO_TAIL_MS,
  endsUnfinished,
  FILLER_AFTER_MS,
  initialInterpreterState,
  isCompiledListenNode,
  judgeHeard,
  MAX_FALSE_INTERRUPTIONS,
  THINKING_DELAY_MS,
  type FillerPhrases,
  type CallCommand,
  type CompiledCallFlow,
  type InterpreterEvent,
  type InterpreterState,
  type CallEvent,
  type SpeechReply,
} from "@checkstack/voice-common";
import { decodeToLinear } from "./rtp/g711";
import { callerOnly } from "./rtp/vad";
import type {
  GatherArgs,
  GatherResult,
  ListenArgs,
  ListenResult,
  ThinkArgs,
  Thinking,
  KeyWatch,
} from "./outbound-call";
import {
  sayInterruptible,
  type InterruptibleCall,
  type Judged,
  type Segment,
} from "./barge-in";
import type { OverhearArgs, Overhearing, Utterance } from "./ear";
import { awaitReply } from "./turn";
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
  /** Hearing the caller while the call waits or talks; absent: only keys then. */
  overhear?(args: OverhearArgs): Overhearing;
  watchKeys?(): KeyWatch;
  hush?(): void;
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
    matchText?: string;
    turn?: Extract<CallEvent, { type: "speech" }>["turn"];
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
  /** Whether the caller may speak over the call. */
  bargeIn?: boolean;
  /** How long the caller must be quiet before an action counts (tests). */
  actionQuietMs?: number;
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
export const FILLER_SOUND_HOLD_MS = FILLER_AFTER_MS + 500;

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
  /** Audio of the reply already being produced, by its text. */
  prepared?: Map<string, Speech>;
  /** The assistant's answer that is about to be said. */
  answer?: string;
  /** The answer, said together with the question after it so both can be interrupted. */
  lead?: Segment;
}

/** How voice has behaved on this call. */
interface Voice {
  /** Whether it may stop what the call says. */
  interrupts: boolean;
  falseInterruptions: number;
  /** Not yet noted on the call. */
  unreported: number;
  switchedOff: boolean;
  /** The level this line's echo has, once it was heard. */
  minLevel?: number;
  /** How loud the caller speaks, once they said something. */
  callerLevel?: number;
  /** Voice is ignored while the call thinks or talks: keys only there. */
  deaf: boolean;
}

/** After a listen nobody was heard in, the caller may be quieter than before. */
const SOFTER_AFTER_SILENCE = 0.7;

/** Too noisy a line, or one that keeps hearing itself. */
function stopReacting({ voice }: { voice: Voice }) {
  if (voice.deaf) return;
  voice.deaf = true;
  voice.interrupts = false;
  voice.switchedOff = true;
}

/** The caller's own speech sets (and follows) how loud they are. */
function hearCaller({ voice, level }: { voice: Voice; level?: number }) {
  if (!level) return;
  voice.callerLevel =
    voice.callerLevel === undefined ? level : (voice.callerLevel + level) / 2;
}

function falseInterruption({
  voice,
  kind,
  level,
}: {
  voice: Voice;
  kind: string;
  level: number;
}) {
  voice.falseInterruptions++;
  voice.unreported++;
  if (kind === "echo" && level > 0) {
    voice.minLevel = Math.max(voice.minLevel ?? 0, level * 1.2);
  }
  if (voice.falseInterruptions >= MAX_FALSE_INTERRUPTIONS) {
    stopReacting({ voice });
  }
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
  bargeIn = true,
  actionQuietMs,
  signal,
  answerPauseMs = ANSWER_PAUSE_MS,
  log,
}: RunFlowArgs): Promise<FlowRunResult> {
  const produce = (text: string): Speech | undefined =>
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
  const speak = ({ text }: { text: string }): Speech | undefined => {
    const ready = turn.prepared?.get(text);
    turn.prepared?.delete(text);
    return ready ?? produce(text);
  };
  const voice: Voice = {
    interrupts: bargeIn,
    falseInterruptions: 0,
    unreported: 0,
    switchedOff: false,
    deaf: false,
  };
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
          state,
          nodes,
          produce,
          voice,
          actionQuietMs,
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
  state,
  nodes,
  produce,
  voice,
  actionQuietMs,
  turn,
  commands,
  log,
}: {
  state: InterpreterState;
  nodes: FlowNodeRegistry;
  produce: (text: string) => Speech | undefined;
  voice: Voice;
  actionQuietMs: number | undefined;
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
      const isAnswer = command.text === turn.answer;
      if (isAnswer) turn.answer = undefined;
      // The answer and the question after it are one thing to speak over.
      if (
        isAnswer &&
        asksAgain &&
        next.speech &&
        voice.interrupts &&
        call.overhear &&
        speech !== undefined &&
        (await speech.stt.available({ locale }))
      ) {
        turn.lead = { text: command.text, speech: next.speech };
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
          state,
          nodes,
          produce,
          voice,
          actionQuietMs,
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

/** What ended a listen with speech, however it was heard. */
interface Heard {
  part: Promise<{ text: string; confidence: number }>;
  /** The recognition that listened along, until it is finished. */
  stream: TranscriberStream | undefined;
  /** How long the caller had been quiet. */
  quietMs: number;
  /** How long they spoke. */
  spokenMs: number;
  cutOff?: { said: string; heard: string };
}

const PCM_BYTES_PER_MS = 16;

/**
 * Prompt, record the spoken answer, transcribe it and let the call assistant
 * (assistant mode) decide. A key press wins over speech at every point. The
 * caller may speak over the prompt and may go on until the reply's first word
 * (`turn.ts`); what they hear of the call's own words never counts. An answer
 * that could not be transcribed is reported as heard-nothing-usable (empty
 * text), so the interpreter apologizes and asks again within the step's own
 * repeat budget.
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
  state,
  nodes,
  produce,
  voice,
  actionQuietMs,
  turn,
}: {
  fillers: Fillers | undefined;
  thinkingSound: RunFlowArgs["thinkingSound"];
  variables: RunFlowArgs["variables"];
  history: NonNullable<InterpreterState["history"]>;
  state: InterpreterState;
  nodes: FlowNodeRegistry;
  produce: (text: string) => Speech | undefined;
  voice: Voice;
  actionQuietMs: number | undefined;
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
  const lead = turn.lead;
  turn.lead = undefined;
  const { speech: prompt } = await whenReady({
    turn,
    speech: speak({ text: command.prompt }),
  });
  const step = flow.nodes.find((candidate) => candidate.id === command.stepId);
  const listening = isCompiledListenNode(step) ? step : undefined;
  const phrases = listening?.speech.flatMap((intent) => intent.phrases) ?? [];
  const hints = listening
    ? recognitionHints({
        phrases,
        variables,
        spoken: history.map((entry) => entry.text),
      })
    : [];
  const openStream = speech.stt.openStream?.bind(speech.stt);
  const streaming =
    openStream && listening
      ? {
          openStream: (listeners: SpeechStreamListeners) =>
            openStream({
              format: "pcm_s16le_8k",
              locale,
              hints,
              ...listeners,
            }),
          isUnfinished: ({ text }: { text: string }) =>
            endsUnfinished({ text, locale }),
        }
      : {};
  const transcribe = async ({
    audio: recorded,
    stream: listened,
  }: {
    audio: Uint8Array;
    stream: TranscriberStream | undefined;
  }) => {
    // What others said around the caller is not recognized as theirs.
    const own = callerOnly({ pcm: recorded, callerLevel: voice.callerLevel });
    if (own) listened?.abort();
    const audio = own ?? recorded;
    const stream = own ? undefined : listened;
    const timeoutMs = (listening?.transcribeSeconds ?? 10) * 1000;
    const transcript = stream
      ? await stream.finish({ timeoutMs })
      : await speech.stt.transcribe({
          audio,
          format: "pcm_s16le_8k",
          locale,
          hints,
          timeoutMs,
        });
    return {
      text: transcript?.text ?? "",
      confidence: transcript?.confidence ?? 0,
    };
  };
  // An echo can only be of what was said a moment ago: the further back the
  // comparison reached, the more of the caller's own words would look like one.
  const lastCaller = history.findLastIndex(
    (entry) => entry.speaker === "caller",
  );
  const phraseTexts = fillers
    ? [...fillers.phrases.first, ...fillers.phrases.longer].map(
        (clip) => clip.text,
      )
    : [];
  /** What the call is saying or has just said, around the question. */
  const justSaid = [
    ...history.slice(lastCaller + 1).map((entry) => entry.text),
    ...(lead ? [lead.text] : []),
    command.prompt,
  ];
  const yesNoAsked = lead !== undefined && lead.text.trimEnd().endsWith("?");
  const judgeText = ({
    part,
    spoken = justSaid,
  }: {
    part: { text: string; confidence: number };
    spoken?: readonly string[];
  }): Judged => ({
    ...part,
    kind: judgeHeard({
      heard: part.text,
      spoken,
      phrases,
      locale,
      yesNoAsked,
    }),
  });
  const judgeAgainst =
    (spoken: readonly string[]) => async (utterance: Utterance) =>
      judgeText({
        spoken,
        part: await transcribe({
          audio: utterance.pcm,
          stream: utterance.stream,
        }),
      });
  const judge = async (utterance: Utterance) => {
    const judged = await judgeAgainst(justSaid)(utterance);
    if (judged.kind === "speech") {
      hearCaller({ voice, level: utterance.speechLevel });
    }
    return judged;
  };
  const onFalse = ({ kind, level }: { kind: string; level: number }) =>
    falseInterruption({ voice, kind, level });
  const listenOptions = () => ({
    ...streaming,
    maxMs: command.maxSeconds * 1000,
    ...(voice.minLevel === undefined ? {} : { minLevel: voice.minLevel }),
    ...(voice.callerLevel === undefined
      ? {}
      : { callerLevel: voice.callerLevel }),
  });
  const pressKey = async (digits: string): Promise<InterpreterEvent> => {
    const stored = await onInput({ stepId: command.stepId, digits });
    if (stored === false) throw new AnswerNotStored();
    return { type: "digits", stepId: command.stepId, digits };
  };
  const fromUtterance = ({
    judged,
    cutOff,
    spokenMs,
  }: {
    judged: Judged;
    cutOff?: Heard["cutOff"];
    spokenMs: number;
  }): Heard => ({
    part: Promise.resolve(judged),
    stream: undefined,
    quietMs: 0,
    spokenMs,
    ...(cutOff ? { cutOff } : {}),
  });

  const segments: Segment[] = [
    ...(lead ? [lead] : []),
    ...(prompt ? [{ text: command.prompt, speech: prompt }] : []),
  ];
  let heard: Heard | undefined;
  /** What an answer right after the question may be an echo of. */
  let mayEcho: readonly string[] = justSaid;
  const interruptible =
    voice.interrupts &&
    segments.length > 0 &&
    call.overhear !== undefined &&
    call.watchKeys !== undefined &&
    call.hush !== undefined;
  if (interruptible) {
    const said = await sayInterruptible({
      call: call as FlowCall & InterruptibleCall,
      segments,
      listen: listenOptions,
      judge,
      onFalse,
      stillOn: () => voice.interrupts,
    });
    if (said.kind === "hangup") return { type: "hangup" };
    if (said.kind === "digits") return pressKey(said.digits);
    if (said.kind === "interrupted") {
      heard = fromUtterance({
        judged: {
          kind: "speech",
          text: said.text,
          confidence: said.confidence,
        },
        cutOff: said.cutOff,
        spokenMs: 1000,
      });
    } else {
      // A quick "I'll take it" repeats the call's own words, and is no echo on
      // a line that gave nothing back while the call talked.
      if (said.noEcho) mayEcho = [];
    }
    if (said.kind === "done" && said.hearing) {
      // Started as the call finished: the answer, unless it was the call itself.
      const utterance = await said.hearing.done;
      const judged = utterance
        ? await judgeAgainst(mayEcho)(utterance)
        : undefined;
      if (utterance && judged?.kind === "speech") {
        heard = fromUtterance({ judged, spokenMs: utterance.ms });
      }
    }
  }
  let promptPcm = interruptible ? undefined : prompt;
  while (heard === undefined) {
    const result = await call.listen({
      promptPcm,
      timeoutMs: command.timeoutSeconds * 1000,
      maxMs: command.maxSeconds * 1000,
      ...(listening ? streaming : {}),
      ...(voice.callerLevel === undefined
        ? {}
        : { callerLevel: voice.callerLevel }),
    });
    promptPcm = undefined;
    if (result.reason === "hangup") return { type: "hangup" };
    if (result.reason === "digits") return pressKey(result.digits);
    if (result.reason === "timeout") {
      if (voice.callerLevel !== undefined) {
        voice.callerLevel *= SOFTER_AFTER_SILENCE;
      }
      await onInput({ stepId: command.stepId, digits: "" });
      return { type: "timeout", stepId: command.stepId };
    }
    if (!listening) {
      result.stream?.abort();
      return { type: "timeout", stepId: command.stepId };
    }
    const recorded = {
      stream: result.stream,
      quietMs: result.quietMs,
      spokenMs: result.pcm.length / PCM_BYTES_PER_MS,
    };
    const part = () =>
      transcribe({ audio: result.pcm, stream: result.stream });
    // Heard right after the call stopped talking: it may be the call's echo.
    if (
      result.startedAfterMs !== undefined &&
      result.startedAfterMs < ECHO_TAIL_MS
    ) {
      const judged = judgeText({ part: await part(), spoken: mayEcho });
      if (judged.kind === "echo") {
        onFalse({ kind: "echo", level: 0 });
        continue;
      }
      heard = { ...recorded, stream: undefined, part: Promise.resolve(judged) };
    } else {
      heard = { ...recorded, part: part() };
    }
    const level = result.speechLevel;
    void heard.part.then(
      ({ text }) => {
        if (text.trim() !== "") hearCaller({ voice, level });
      },
      () => {},
    );
  }

  const answered = heard;
  const filled = listening?.mode === "assistant" ? fillers : undefined;
  const thinking = call.think({
    sound: thinkingSound,
    delayMs: Math.max(
      THINKING_GRACE_MS,
      THINKING_DELAY_MS - answered.quietMs,
      filled ? FILLER_SOUND_HOLD_MS - answered.quietMs : 0,
    ),
  });
  const { handle, asked } = withFillers({
    thinking,
    fillers: filled,
    quietMs: answered.quietMs,
  });
  turn.thinking = { handle, stepId: command.stepId };
  const started = performance.now();
  let transcribed = started;
  const first = answered.part.then((part) => {
    transcribed = performance.now();
    return part;
  });
  first.catch(() => {});

  const outcome = await awaitReply({
    thinking: handle,
    first,
    firstMs: answered.spokenMs,
    maxMs: command.maxSeconds * 1000,
    lastHeardAt: started - answered.quietMs,
    overhear: voice.deaf ? undefined : call.overhear?.bind(call),
    stillHearing: () => !voice.deaf,
    listen: () => {
      const { maxMs: _maxMs, ...rest } = listenOptions();
      return rest;
    },
    // While the answer is worked out the call only says its short phrases.
    judge: judgeAgainst(phraseTexts),
    onFalse,
    mayHold: () => voice.interrupts,
    actionQuietMs,
    work: async ({ part, matchText, signal, asked: assistantAsked }) => {
      const reply = await understandSpeech({
        step: listening!,
        ...part,
        matchText,
        signal,
        responder: {
          respond: (args) => {
            asked();
            assistantAsked();
            return speech.assistant.respond(args);
          },
        },
      });
      const answeredAt = performance.now();
      // The reply's first words are produced while the caller may still go on,
      // so it is only reported once it can really be said.
      const next = interpretCall({
        flow,
        state,
        nodes,
        event: {
          type: "speech",
          stepId: command.stepId,
          ...part,
          matchText,
          ...(reply === undefined ? {} : { reply }),
        },
      }).commands.find((candidate) => candidate.type === "say");
      const audio =
        next && !signal.aborted ? produce(next.text) : undefined;
      if (next && audio) {
        const ready = await firstPiece(audio);
        if (!signal.aborted)
          turn.prepared = new Map([[next.text, ready]]);
      }
      return { reply, answeredAt };
    },
  });

  if (outcome.kind !== "answer") {
    // A key or the hang-up wins over the answer still being worked out.
    answered.stream?.abort();
    turn.thinking = undefined;
    await handle.stop();
    return outcome.kind === "hangup"
      ? { type: "hangup" }
      : pressKey(outcome.digits);
  }
  const { text, confidence, matchText, result } = outcome;
  if (outcome.limited) stopReacting({ voice });
  const { reply } = result;
  const notes = {
    ...(outcome.continued > 0 ? { continued: outcome.continued } : {}),
    ...(outcome.stoppedRequests > 0
      ? { stoppedRequests: outcome.stoppedRequests }
      : {}),
    ...(voice.unreported > 0 ? { falseInterruptions: voice.unreported } : {}),
    ...(voice.switchedOff ? { bargeInOff: true } : {}),
    ...(answered.cutOff ? { cutOff: answered.cutOff } : {}),
  };
  voice.unreported = 0;
  voice.switchedOff = false;
  const said = {
    stepId: command.stepId,
    text,
    confidence,
    ...(reply === undefined ? {} : { reply }),
    ...(matchText === text ? {} : { matchText }),
  };
  const stored = await onSpeech({
    ...said,
    ...(Object.keys(notes).length > 0 ? { turn: notes } : {}),
    timing: {
      recognitionMs: Math.round(transcribed - started),
      silenceMs: Math.round(answered.quietMs),
      ...(reply === undefined
        ? {}
        : { answerMs: Math.round(result.answeredAt - transcribed) }),
    },
  });
  if (stored === false) throw new AnswerNotStored();
  turn.answer = reply?.kind === "speak" ? reply.text : undefined;
  return {
    type: "speech",
    ...said,
    ...(answered.cutOff ? { cutOff: answered.cutOff } : {}),
  };
}

/** The same speech, returned once its first piece is there. */
async function firstPiece(speech: Speech): Promise<Speech> {
  const pieces = speech[Symbol.asyncIterator]();
  const first = await pieces.next();
  return (async function* () {
    if (first.done) return;
    yield first.value;
    for (let next = await pieces.next(); !next.done; next = await pieces.next())
      yield next.value;
  })();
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
      hold: () => thinking.hold(),
      resume: () => thinking.resume(),
      stop: () => {
        schedule.cancel();
        return thinking.stop();
      },
    },
    asked: () => schedule.asked(),
  };
}
