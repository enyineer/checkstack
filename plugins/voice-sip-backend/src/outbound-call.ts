import { extractErrorMessage } from "@checkstack/common";
/**
 * One outbound call, SIP signaling + RTP media glued together.
 *
 * `dial` places the call and resolves with either a non-connected outcome
 * (busy / no_answer / failed) or an `ActiveSipCall` the caller drives:
 * `play` a prompt (digits interrupt it when barge-in is on), `gather` digits,
 * `hangup`. The flow interpretation (WHAT to say or do) lives above this file.
 *
 * Pod-local for the life of the call (see `endpoint-pool.ts`): the RTP socket,
 * the dialog and the timers die with the call.
 */
import { buildTargetUri, type SipConfig } from "./config";
import { mediaFailure, unexplained } from "./failure";
import {
  FILLER_PAUSE_MS,
  UNFINISHED_HANGOVER_MS,
  type CallFailure,
} from "@checkstack/voice-common";
import type {
  SpeechStreamListeners,
  TranscriberStream,
} from "@checkstack/voice-backend-api";
import {
  type PlaybackResult,
  RtpSession,
  type RtpSessionStats,
} from "./rtp/session";
import { OpeningPause } from "./rtp/opening";
import { createEar, type Overhearing, type OverhearArgs } from "./ear";
import { buildAudioOffer, parseAudioSdp } from "./sip/sdp";
import { SipCall } from "./sip/call";
import {
  SAMPLE_RATE,
  SpeechEndpointDetector,
  type EndpointDetectorOptions,
} from "./rtp/vad";
import {
  defaultEndpointPool,
  type EndpointLease,
  type EndpointPool,
} from "./sip/endpoint-pool";
import { connectTrunk, type Attempt } from "./sip/failover";
import { cleanPhoneNumber } from "./phone-number";

export type CallEndReason =
  "remote_hangup" | "local_hangup" | "max_duration" | "transport_closed";

export interface DialLogger {
  debug: (message: string) => void;
  warn: (message: string) => void;
}

export interface DialArgs {
  config: SipConfig;
  to: string;
  pool?: EndpointPool;
  logger?: DialLogger;
  /** Called once when the far end rings (180/183). */
  onRinging?: () => void;
  /** Abort while ringing (CANCEL); an answered call is hung up by the caller. */
  signal?: AbortSignal;
}

export type DialResult =
  | { kind: "answered"; call: ActiveSipCall }
  | { kind: "busy" | "no_answer"; detail: string }
  | { kind: "failed"; detail: string; failure: CallFailure };

const failedDial = ({
  detail,
  failure,
}: {
  detail: string;
  failure: CallFailure;
}): DialResult => ({ kind: "failed", detail, failure });

export type GatherResult =
  | { reason: "digits"; digits: string }
  | { reason: "timeout"; digits: string }
  | { reason: "hangup"; digits: string };

/** 8 kHz 16-bit mono PCM: whole, or piece by piece as it is produced. */
export type PromptAudio = Uint8Array | AsyncIterable<Uint8Array>;

const isSilent = (audio: PromptAudio | undefined) =>
  audio === undefined || (audio instanceof Uint8Array && audio.length === 0);

export interface GatherArgs {
  /** Prompt to play first; a digit interrupts it. */
  promptPcm?: PromptAudio;
  /** How long to wait for a digit after the prompt finished. */
  timeoutMs: number;
  maxDigits: number;
}

export type ListenResult =
  | { reason: "digits"; digits: string }
  /** The caller spoke: 8 kHz 16-bit little-endian mono PCM of the answer. */
  | {
      reason: "speech";
      pcm: Uint8Array;
      endedBy: "silence" | "end_of_turn" | "max_duration";
      /** How long the caller had been quiet when the recording ended. */
      quietMs: number;
      /** How long after listening began (the prompt was over) they started. */
      startedAfterMs?: number;
      /** How loud the voice in it was (see the endpoint detector). */
      speechLevel?: number;
      /** The recognition that listened along; the caller of `listen` finishes or aborts it. */
      stream?: TranscriberStream;
    }
  | { reason: "timeout" }
  | { reason: "hangup" };

export interface ListenArgs {
  /** Prompt to play first; a digit interrupts it. */
  promptPcm?: PromptAudio;
  /** How long to wait for the caller to start speaking (or press a key) after the prompt. */
  timeoutMs: number;
  /** Longest answer recorded. */
  maxMs: number;
  /** Recognize while the caller speaks: called once, when they start. */
  openStream?: (listeners: SpeechStreamListeners) => TranscriberStream;
  /** How loud the caller speaks: much quieter voices are not listened to. */
  callerLevel?: number;
  /** The words so far leave the sentence open: wait longer for the rest. */
  isUnfinished?: (args: { text: string }) => boolean;
  /** Tuning of the end-of-speech detection (tests). */
  detector?: Partial<EndpointDetectorOptions>;
  /** Clock for the detector (tests). */
  now?: () => number;
}

/** The wait between a spoken answer and what the call says to it. */
export interface Thinking {
  /** Settles when a key or the hang-up ends the wait early; never otherwise. */
  readonly interrupted: Promise<
    { reason: "digits"; digits: string } | { reason: "hangup" }
  >;
  /** The key pressed during the wait. */
  readonly pressed: string | undefined;
  /**
   * Say a short phrase now: the sound fades, the phrase is heard in full, a
   * short pause follows and the sound goes on. `stop` lets it finish; only a
   * key or the hang-up cuts it. Resolves false when it was not said in full.
   */
  interject(args: { pcm: Uint8Array }): Promise<boolean>;
  /** The caller speaks again: fade out whatever is heard and start nothing. */
  hold(): void;
  /** It was nothing: the sound goes on. */
  resume(): void;
  /**
   * Fade the sound out; resolves once it is silent. A sound that has only just
   * started is first played long enough to be heard as one. Safe to call twice.
   */
  stop(): Promise<void>;
}

/** Keys pressed while the call talks. */
export interface KeyWatch {
  /** The first key; never settles without one. */
  readonly key: Promise<string>;
  readonly pressed: string | undefined;
  release(): void;
}

export interface ThinkArgs {
  /** 8 kHz PCM looped while waiting; absent: the wait is silent. */
  sound?: Uint8Array;
  /** Silence before the sound starts, so a quick answer has none. */
  delayMs: number;
}

/** How long the thinking sound takes to fade away: long enough not to sound cut off. */
export const THINKING_FADE_MS = 200;
/**
 * A started sound plays at least this long before its fade. With the fade that
 * is one piano note; anything shorter is heard as a glitch.
 */
export const THINKING_MIN_MS = 400;
/** How often the pause after the pick-up is checked. */
const OPENING_TICK_MS = 20;

/** Audio kept from before the speech was detected, so a soft first syllable is not clipped. */
const PREROLL_MS = 300;
/** An end of turn judged this far before the last loud audio is about an earlier pause. */
const TURN_TOLERANCE_MS = 300;
/** How often the detector's clocks are checked: audio may stop arriving. */
const LISTEN_TICK_MS = 50;
/**
 * A trunk may send nothing while the caller is quiet. After this long without
 * audio the recognition is given silence, or it would never hear the pause.
 */
const AUDIO_GAP_MS = 200;

export class ActiveSipCall {
  private readonly queue: string[] = [];
  private digitListener: ((digit: string) => void) | undefined;
  private endReason: CallEndReason | undefined;
  private readonly endListeners = new Set<() => void>();
  private maxTimer: ReturnType<typeof setTimeout> | undefined;
  private cleaned = false;
  private readonly answeredAt = performance.now();
  /** Resolves when the call is over, whoever ended it. */
  readonly ended: Promise<CallEndReason>;
  private resolveEnded!: (reason: CallEndReason) => void;

  /** @internal use `dial`. */
  constructor(
    private readonly parts: {
      rtp: RtpSession;
      call: SipCall;
      lease: EndpointLease;
      maxCallMs: number;
      logger?: DialLogger;
    },
  ) {
    this.ended = new Promise<CallEndReason>((resolve) => {
      this.resolveEnded = resolve;
    });
    parts.rtp.onDigit({ listener: ({ digit }) => this.pushDigit({ digit }) });
    parts.lease.endpoint.onClose({
      listener: () => this.finish({ reason: "transport_closed" }),
    });
    this.maxTimer = setTimeout(() => {
      parts.logger?.warn("Maximum call duration reached, hanging up");
      void this.hangup({ reason: "max_duration" });
    }, parts.maxCallMs);
  }

  get stats(): RtpSessionStats {
    return this.parts.rtp.stats;
  }

  /** False when the trunk did not negotiate RFC 4733: only SIP INFO digits can arrive. */
  get dtmfNegotiated(): boolean {
    return this.parts.rtp.dtmfNegotiated;
  }

  get hasEnded(): boolean {
    return this.endReason !== undefined;
  }

  /** @internal Called by dial() wiring. */
  pushDigit({ digit }: { digit: string }): void {
    if (this.endReason !== undefined) return;
    if (this.digitListener === undefined) {
      this.queue.push(digit);
      if (this.queue.length > 16) this.queue.shift();
    } else {
      this.digitListener(digit);
    }
  }

  /** @internal */
  remoteHangup(): void {
    this.finish({ reason: "remote_hangup" });
  }

  /** @internal */
  updateRemoteSdp({ sdp }: { sdp: string }): void {
    const answer = parseAudioSdp({ sdp });
    if (answer?.address === undefined) return; // hold: keep sending to the old address
    this.parts.rtp.configure({
      remote: { address: answer.address, port: answer.port },
      law: answer.audio?.law ?? "ulaw",
      audioPayloadType: answer.audio?.payloadType ?? 0,
      dtmfPayloadType: answer.telephoneEventPayloadType,
    });
  }

  /** Play a prompt to completion (not interruptible). */
  async say({ pcm }: { pcm: Uint8Array }): Promise<PlaybackResult> {
    if (this.hasEnded) return "interrupted";
    return this.parts.rtp.play({ pcm });
  }

  /**
   * Wait for the answer to what the caller just said: the sound starts after
   * `delayMs` and loops until `stop`. Keys pressed meanwhile are reported.
   */
  think({ sound, delayMs }: ThinkArgs): Thinking {
    let pressed: string | undefined;
    let playing: Promise<unknown> | undefined;
    let interrupt!: (
      value: { reason: "digits"; digits: string } | { reason: "hangup" },
    ) => void;
    const interrupted: Thinking["interrupted"] = new Promise((resolve) => {
      interrupt = resolve;
    });
    /** Until the sound starts. */
    let delay: ReturnType<typeof setTimeout> | undefined;
    let startedAt = 0;
    /** A key or the hang-up: everything goes without waiting. */
    let cut = false;
    /** A phrase is being heard right now (not the sound). */
    let speaking = false;
    /** The caller speaks: nothing is played until `resume`. */
    let held = false;
    let interjection: Promise<boolean> | undefined;
    let stopping: Promise<void> | undefined;
    let release: (() => void) | undefined;
    /** A wait that a key or the hang-up ends at once. */
    const linger = async (ms: number) => {
      if (cut || ms <= 0) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await new Promise<void>((resolve) => {
        release = resolve;
        timer = setTimeout(resolve, ms);
      });
      clearTimeout(timer);
    };
    const cutShort = () => {
      cut = true;
      clearTimeout(delay);
      release?.();
      // A phrase is cut off at once, as a prompt is by a key.
      if (speaking) this.parts.rtp.stopPlayback();
    };
    const startSound = () => {
      if (!sound || held) return;
      startedAt = performance.now();
      playing = this.parts.rtp.play({ pcm: sound, loop: true });
    };
    /** Fade the sound out, one only just started after it was heard as one. */
    const quietSound = async () => {
      clearTimeout(delay);
      if (!playing) return;
      await linger(startedAt + THINKING_MIN_MS - performance.now());
      this.parts.rtp.fadeOut({ ms: THINKING_FADE_MS });
      await playing;
      playing = undefined;
    };
    const onKey = (digit: string) => {
      pressed = digit;
      cutShort();
      void stop();
      interrupt({ reason: "digits", digits: digit });
    };
    const onEnd = () => {
      cutShort();
      interrupt({ reason: "hangup" });
    };
    const finish = async () => {
      clearTimeout(delay);
      // A phrase that has started is heard to its end, with its pause.
      await interjection;
      await quietSound();
      // Listened for until the sound is gone, so no key falls in between.
      if (this.digitListener === onKey) this.digitListener = undefined;
      this.endListeners.delete(onEnd);
    };
    const stop = () => (stopping ??= finish());
    const say = async (pcm: Uint8Array) => {
      await quietSound();
      // The reply came while the sound faded: the phrase is not started.
      if (cut || stopping || held || this.hasEnded) return false;
      speaking = true;
      const result = await this.parts.rtp.play({ pcm });
      speaking = false;
      if (result !== "completed" || cut || held) return false;
      await linger(FILLER_PAUSE_MS);
      if (!stopping && !cut) startSound();
      return true;
    };
    if (this.hasEnded) {
      cut = true;
      interrupt({ reason: "hangup" });
    } else {
      this.queue.length = 0;
      this.digitListener = onKey;
      this.endListeners.add(onEnd);
      if (sound) delay = setTimeout(startSound, delayMs);
    }
    return {
      interrupted,
      get pressed() {
        return pressed;
      },
      interject({ pcm }) {
        if (cut || stopping || held || interjection)
          return Promise.resolve(false);
        const run = say(pcm).finally(() => (interjection = undefined));
        interjection = run;
        return run;
      },
      stop,
      hold: () => {
        if (held || stopping || cut) return;
        held = true;
        clearTimeout(delay);
        this.parts.rtp.fadeOut({ ms: THINKING_FADE_MS });
      },
      resume: () => {
        if (!held) return;
        held = false;
        if (!stopping && !cut) startSound();
      },
    };
  }

  /**
   * Listen to the caller while something else goes on (a wait, the call's own
   * talking). See `ear.ts`.
   */
  overhear(args: OverhearArgs): Overhearing {
    return createEar({
      subscribe: ({ listener }) => this.parts.rtp.onAudio({ listener }),
      ended: (done) => {
        this.endListeners.add(done);
        return () => this.endListeners.delete(done);
      },
      ...args,
    });
  }

  /** Report a key pressed while the call talks; the key stops the talking. */
  watchKeys(): KeyWatch {
    let pressed: string | undefined;
    let report!: (digit: string) => void;
    const key = new Promise<string>((resolve) => (report = resolve));
    const onKey = (digit: string) => {
      pressed ??= digit;
      this.parts.rtp.stopPlayback();
      report(digit);
    };
    this.queue.length = 0;
    this.digitListener = onKey;
    return {
      key,
      get pressed() {
        return pressed;
      },
      release: () => {
        if (this.digitListener === onKey) this.digitListener = undefined;
      },
    };
  }

  /** Fade out what is being said (the caller speaks over it). */
  hush(): void {
    this.parts.rtp.fadeOut({ ms: THINKING_FADE_MS });
  }

  /** Comfort silence for `ms` (the stream keeps flowing). Resolves early on hangup. */
  async pause({ ms }: { ms: number }): Promise<void> {
    if (this.hasEnded) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.endListeners.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.endListeners.add(done);
    });
  }

  /**
   * The pause between the pick-up and the first words: `minMs` after the answer,
   * longer (up to `maxMs`) while the callee is still speaking. Keys pressed
   * meanwhile are treated as in any other pause. Resolves early on hangup.
   */
  async answerPause({
    minMs,
    maxMs,
  }: {
    minMs: number;
    maxMs: number;
  }): Promise<void> {
    if (this.hasEnded) return;
    const opening = new OpeningPause({
      answeredAt: this.answeredAt,
      minMs,
      maxMs,
    });
    const unsubscribe = this.parts.rtp.onAudio({
      listener: ({ samples }) =>
        opening.push({ samples, nowMs: performance.now() }),
    });
    await new Promise<void>((resolve) => {
      const done = () => {
        clearInterval(ticker);
        this.endListeners.delete(done);
        resolve();
      };
      const ticker = setInterval(() => {
        if (opening.isOver({ nowMs: performance.now() })) done();
      }, OPENING_TICK_MS);
      this.endListeners.add(done);
    });
    unsubscribe();
  }

  /** Play a prompt until it ends or `isOver` says a key or the hangup ended it. */
  private async playPrompt({
    prompt,
    isOver,
  }: {
    prompt: PromptAudio;
    isOver: () => boolean;
  }): Promise<PlaybackResult> {
    for await (const pcm of prompt instanceof Uint8Array ? [prompt] : prompt) {
      if (isOver()) return "interrupted";
      if (pcm.length === 0) continue;
      if ((await this.parts.rtp.play({ pcm })) === "interrupted")
        return "interrupted";
    }
    return isOver() ? "interrupted" : "completed";
  }

  /**
   * Play an optional prompt (barge-in: the first digit cuts it) and collect
   * digits. Digits pressed before the gather starts are discarded.
   */
  async gather({
    promptPcm,
    timeoutMs,
    maxDigits,
  }: GatherArgs): Promise<GatherResult> {
    if (this.hasEnded) return { reason: "hangup", digits: "" };
    this.queue.length = 0;
    const collected: string[] = [];
    return new Promise<GatherResult>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      const finish = (result: GatherResult) => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        this.digitListener = undefined;
        this.endListeners.delete(onEnd);
        resolve(result);
      };
      const onEnd = () =>
        finish({ reason: "hangup", digits: collected.join("") });
      this.endListeners.add(onEnd);
      const armTimeout = () => {
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(
          () => finish({ reason: "timeout", digits: collected.join("") }),
          timeoutMs,
        );
      };
      this.digitListener = (digit) => {
        collected.push(digit);
        this.parts.rtp.stopPlayback(); // barge-in
        if (collected.length >= maxDigits)
          finish({ reason: "digits", digits: collected.join("") });
        else armTimeout();
      };
      if (promptPcm === undefined || isSilent(promptPcm)) {
        armTimeout();
      } else {
        this.playPrompt({
          prompt: promptPcm,
          isOver: () => settled || collected.length > 0,
        }).then((result) => {
          if (!settled && result === "completed" && collected.length === 0)
            armTimeout();
          // interrupted by a digit: the digit handler already armed the timer
        }, reject);
      }
    });
  }

  /**
   * Play an optional prompt, then record the caller's spoken answer until they
   * stop talking (energy-based end-of-speech detection, see `rtp/vad.ts`). A
   * key press at any point wins: during the prompt it cuts it, during the wait
   * or the recording it ends the listen with the digit. Resolves with the
   * recording as 8 kHz PCM, a timeout (nobody spoke), a digit or a hangup.
   * Never keeps audio longer than the answer plus a short pre-roll.
   */
  async listen({
    promptPcm,
    timeoutMs,
    maxMs,
    openStream,
    isUnfinished,
    callerLevel,
    detector: detectorOptions,
    now = () => performance.now(),
  }: ListenArgs): Promise<ListenResult> {
    if (this.hasEnded) return { reason: "hangup" };
    this.queue.length = 0;
    return new Promise<ListenResult>((resolve, reject) => {
      let settled = false;
      let listening = false;
      let detector: SpeechEndpointDetector | undefined;
      let ticker: ReturnType<typeof setInterval> | undefined;
      let unsubscribeAudio: (() => void) | undefined;
      /** Frames since the last quiet-to-loud edge (the pre-roll while waiting, then the answer). */
      const frames: Int16Array[] = [];
      let bufferedSamples = 0;
      let stream: TranscriberStream | undefined;
      /** Samples pushed into the stream, and how many of them up to the last loud frame. */
      let streamed = 0;
      let loudUpTo = 0;
      let audioAt = 0;
      const stream16 = (samples: Int16Array) => {
        streamed += samples.length;
        stream?.push({
          audio: new Uint8Array(
            samples.buffer,
            samples.byteOffset,
            samples.byteLength,
          ),
        });
      };
      let listeningSince = 0;
      let startedAfterMs: number | undefined;
      const startStream = () => {
        stream = openStream?.({
          onPartial: ({ text }) => {
            if (!settled)
              detector?.expectMore(
                isUnfinished?.({ text })
                  ? UNFINISHED_HANGOVER_MS
                  : undefined,
              );
          },
          onEndOfTurn: ({ atMs }) => {
            const judged = ((atMs + TURN_TOLERANCE_MS) * SAMPLE_RATE) / 1000;
            if (settled || judged < loudUpTo) return;
            detector?.turnEnded();
            conclude();
          },
        });
        // The pre-roll first.
        for (const frame of frames) stream16(frame);
      };
      const prerollSamples = Math.round((PREROLL_MS * SAMPLE_RATE) / 1000);

      const finish = (result: ListenResult) => {
        if (settled) return;
        settled = true;
        if (ticker !== undefined) clearInterval(ticker);
        unsubscribeAudio?.();
        this.digitListener = undefined;
        this.endListeners.delete(onEnd);
        // A key, the hangup or silence: nobody wants this recognition.
        if (result.reason !== "speech") stream?.abort();
        resolve(result);
      };
      const onEnd = () => finish({ reason: "hangup" });
      this.endListeners.add(onEnd);

      // Keys always win, during the prompt and afterwards.
      this.digitListener = (digit) => {
        this.parts.rtp.stopPlayback();
        finish({ reason: "digits", digits: digit });
      };

      const conclude = () => {
        const decision = detector?.decision;
        if (decision === undefined) return;
        if (decision.kind === "no_speech") {
          finish({ reason: "timeout" });
          return;
        }
        const total = frames.reduce((sum, frame) => sum + frame.length, 0);
        const joined = new Int16Array(total);
        let offset = 0;
        for (const frame of frames) {
          joined.set(frame, offset);
          offset += frame.length;
        }
        finish({
          reason: "speech",
          pcm: new Uint8Array(
            joined.buffer,
            joined.byteOffset,
            joined.byteLength,
          ),
          endedBy: decision.reason,
          speechLevel: detector?.speechLevel,
          quietMs: Math.max(0, now() - (detector?.lastHeardAt ?? now())),
          ...(startedAfterMs === undefined ? {} : { startedAfterMs }),
          ...(stream === undefined ? {} : { stream }),
        });
      };

      const startListening = () => {
        if (settled || listening) return;
        listening = true;
        listeningSince = now();
        detector = new SpeechEndpointDetector(
          {
            noSpeechTimeoutMs: timeoutMs,
            maxSpeechMs: maxMs,
            ...(callerLevel === undefined ? {} : { callerLevel }),
            ...detectorOptions,
          },
          now(),
        );
        unsubscribeAudio = this.parts.rtp.onAudio({
          listener: ({ samples }) => {
            if (settled || detector === undefined) return;
            frames.push(samples);
            bufferedSamples += samples.length;
            if (!detector.speaking) {
              // Waiting: keep only the pre-roll.
              while (
                bufferedSamples - (frames[0]?.length ?? 0) >=
                prerollSamples
              ) {
                bufferedSamples -= frames.shift()?.length ?? 0;
              }
            }
            const wasSpeaking = detector.speaking;
            detector.push({ samples, nowMs: now() });
            if (detector.speaking && !wasSpeaking)
              startedAfterMs = now() - listeningSince;
            if (openStream && detector.speaking && !wasSpeaking && !stream) {
              startStream();
            } else if (stream) {
              stream16(samples);
            }
            if (detector.loud) loudUpTo = streamed;
            audioAt = now();
            conclude();
          },
        });
        ticker = setInterval(() => {
          const nowMs = now();
          if (stream && nowMs - audioAt >= AUDIO_GAP_MS) {
            stream16(
              new Int16Array(Math.round(((nowMs - audioAt) * SAMPLE_RATE) / 1000)),
            );
            audioAt = nowMs;
          }
          detector?.tick({ nowMs });
          conclude();
        }, LISTEN_TICK_MS);
      };

      if (promptPcm === undefined || isSilent(promptPcm)) {
        startListening();
      } else {
        this.playPrompt({ prompt: promptPcm, isOver: () => settled }).then(
          (result) => {
            // Interrupted by a key: the digit listener already finished the listen.
            if (result === "completed") startListening();
          },
          reject,
        );
      }
    });
  }

  /** Hang up (BYE) and release the media and signaling resources. */
  async hangup({
    reason = "local_hangup",
  }: { reason?: CallEndReason } = {}): Promise<void> {
    if (this.hasEnded) {
      await this.parts.lease.release();
      return;
    }
    this.finish({ reason });
    await this.parts.call.hangup();
    await this.parts.lease.release();
  }

  /** Wait for the call to end and make sure everything is released. */
  async closeWhenEnded(): Promise<CallEndReason> {
    const reason = await this.ended;
    await this.parts.lease.release();
    return reason;
  }

  private finish({ reason }: { reason: CallEndReason }): void {
    if (this.endReason !== undefined) return;
    this.endReason = reason;
    this.resolveEnded(reason);
    if (this.maxTimer !== undefined) clearTimeout(this.maxTimer);
    this.maxTimer = undefined;
    for (const listener of this.endListeners) listener();
    this.endListeners.clear();
    if (!this.cleaned) {
      this.cleaned = true;
      this.parts.rtp.close();
    }
  }
}

/**
 * Place a call. Never throws for network problems; they become `failed`. The
 * addresses of the provider are tried until one answers (see `failover.ts`);
 * once one has answered anything, the call is not placed anywhere else.
 */
export async function dial(args: DialArgs): Promise<DialResult> {
  const { config, pool = defaultEndpointPool, signal } = args;
  if (signal?.aborted)
    return failedDial({
      detail: "Call canceled before dialing",
      failure: unexplained("Call canceled before dialing"),
    });
  try {
    const result = await connectTrunk<DialResult>({
      config,
      pool,
      signal,
      attempt: ({ lease, limitMs }) => dialOn({ ...args, lease, limitMs }),
    });
    return result.ok
      ? result.value
      : failedDial({ detail: result.message, failure: result.failure });
  } catch (error) {
    const detail = extractErrorMessage(error);
    return failedDial({ detail, failure: unexplained(detail) });
  }
}

/** One call attempt over one address of the provider. Owns the lease. */
async function dialOn({
  config,
  to,
  logger,
  onRinging,
  signal,
  lease,
  limitMs,
}: DialArgs & {
  lease: EndpointLease;
  limitMs: number;
}): Promise<Attempt<DialResult>> {
  const settled = (value: DialResult) => ({ silent: false, value }) as const;

  let rtp: RtpSession;
  try {
    rtp = await RtpSession.open({
      portRange: { min: config.rtpPortMin, max: config.rtpPortMax },
      mediaLocalAddress: lease.address,
      signalingAddress: lease.endpoint.remoteAddress,
    });
  } catch (error) {
    await lease.release();
    const detail = extractErrorMessage(error);
    return settled(failedDial({ detail, failure: mediaFailure(detail) }));
  }

  const codecs =
    config.preferredCodec === "ulaw"
      ? (["ulaw", "alaw"] as const)
      : (["alaw", "ulaw"] as const);
  const sdpOffer = buildAudioOffer({
    address: lease.address,
    rtpPort: rtp.localPort,
    sessionId: String(Math.floor(Date.now() / 1000)),
    codecs: [...codecs],
  });

  const holder: { active?: ActiveSipCall } = {};
  const pendingDigits: string[] = [];
  const call = new SipCall({
    endpoint: lease.endpoint,
    targetUri: buildTargetUri({ to, config }),
    fromUser: cleanPhoneNumber({ number: config.fromNumber }),
    fromDisplayName: config.fromDisplayName,
    fromDomain: config.domain ?? config.host,
    credentials:
      config.username !== undefined && config.password !== undefined
        ? { username: config.username, password: config.password }
        : undefined,
    sdpOffer,
    ringTimeoutMs: config.ringTimeoutSeconds * 1000,
    responseTimeoutMs: limitMs,
    callbacks: {
      onRinging: () => onRinging?.(),
      onEarlyMedia: ({ sdp }) => {
        const early = parseAudioSdp({ sdp });
        if (early?.address !== undefined) {
          rtp.configure({
            remote: { address: early.address, port: early.port },
            law: early.audio?.law ?? "ulaw",
            audioPayloadType: early.audio?.payloadType ?? 0,
            dtmfPayloadType: early.telephoneEventPayloadType,
          });
        }
      },
      onRemoteSdp: ({ sdp }) => holder.active?.updateRemoteSdp({ sdp }),
      onInfoDigit: ({ digit }) => {
        if (holder.active) holder.active.pushDigit({ digit });
        else pendingDigits.push(digit);
      },
      onRemoteBye: () => holder.active?.remoteHangup(),
    },
  });

  const onAbort = () => void call.hangup();
  signal?.addEventListener("abort", onAbort, { once: true });
  const outcome = await call.invite();
  signal?.removeEventListener("abort", onAbort);
  if (outcome.kind === "failed" && outcome.unanswered && !signal?.aborted) {
    rtp.close();
    lease.markSilent();
    // Hold the socket a while, so a late answer can still be canceled. A fixed
    // local port is needed by the next attempt, so it is given back at once.
    if (config.localSipPort === 0) {
      setTimeout(() => void lease.release(), 64 * lease.endpoint.t1Ms).unref();
    } else {
      await lease.release();
    }
    const { detail, failure } = outcome;
    return { silent: true, failure, value: failedDial({ detail, failure }) };
  }
  if (outcome.kind === "failed" && outcome.unavailable && !signal?.aborted) {
    rtp.close();
    await lease.release();
    return {
      silent: false,
      unavailable: true,
      value: failedDial({ detail: outcome.detail, failure: outcome.failure }),
    };
  }
  if (outcome.kind !== "answered") {
    rtp.close();
    await lease.release();
    return settled(
      outcome.kind === "failed"
        ? failedDial({ detail: outcome.detail, failure: outcome.failure })
        : { kind: outcome.kind, detail: outcome.detail },
    );
  }

  const answer = parseAudioSdp({ sdp: outcome.answerSdp });
  if (answer?.audio === undefined) {
    logger?.warn("Trunk answered without a usable G.711 stream");
    await call.hangup();
    rtp.close();
    await lease.release();
    const detail =
      answer === undefined
        ? "The trunk answered without a usable audio stream"
        : "The trunk answered without PCMU/PCMA audio (only G.711 is supported)";
    return settled(failedDial({ detail, failure: unexplained(detail) }));
  }
  rtp.configure({
    remote:
      answer.address === undefined
        ? undefined
        : { address: answer.address, port: answer.port },
    law: answer.audio.law,
    audioPayloadType: answer.audio.payloadType,
    dtmfPayloadType: answer.telephoneEventPayloadType,
  });
  if (answer.telephoneEventPayloadType === undefined) {
    logger?.warn(
      "The trunk did not negotiate telephone-event (RFC 4733); keypad presses only work via SIP INFO",
    );
  }
  rtp.start();
  const active = new ActiveSipCall({
    rtp,
    call,
    lease,
    maxCallMs: config.maxCallSeconds * 1000,
    logger,
  });
  holder.active = active;
  for (const digit of pendingDigits) active.pushDigit({ digit });
  return settled({ kind: "answered", call: active });
}
