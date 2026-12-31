/**
 * Listens to the caller while something else goes on: the wait for a reply, or
 * the call's own talking. It reports sustained voice as soon as it is heard and
 * hands over the utterance when it is over. A sound too short to be somebody
 * talking (a click, a cough) is dropped and listening goes on.
 *
 * It only hears. What the words are worth (the caller, or the call's own echo)
 * is decided by whoever gets the utterance.
 */
import type {
  SpeechStreamListeners,
  TranscriberStream,
} from "@checkstack/voice-backend-api";
import { UNFINISHED_HANGOVER_MS } from "@checkstack/voice-common";
import {
  rmsOf,
  SAMPLE_RATE,
  SpeechEndpointDetector,
  type EndpointDetectorOptions,
} from "./rtp/vad";

/** Audio kept from before the voice was detected, so no first syllable is lost. */
const PREROLL_MS = 300;
const TICK_MS = 50;
/** A trunk may send nothing while the caller is quiet: the engine hears silence. */
const AUDIO_GAP_MS = 200;

export interface Utterance {
  /** 8 kHz 16-bit little-endian mono PCM. */
  pcm: Uint8Array;
  /** The recognition that listened along; whoever gets the utterance ends it. */
  stream?: TranscriberStream;
  /** The loudest 20 ms of it (RMS), for the level an echo has on this line. */
  level: number;
  /** How long it lasted. */
  ms: number;
  /** How loud the voice in it was (see the endpoint detector). */
  speechLevel?: number;
}

export interface OverhearArgs {
  /** Voice this long counts: shorter is not somebody talking. */
  voiceMs: number;
  /** Longest utterance. */
  maxMs: number;
  /** Quieter than this is not the caller (the level of this line's echo). */
  minLevel?: number;
  /** How loud the caller speaks: much quieter voices are not listened to. */
  callerLevel?: number;
  /** Called once per utterance, as soon as the voice is long enough. */
  onVoice?: () => void;
  openStream?: (listeners: SpeechStreamListeners) => TranscriberStream;
  /** The words so far leave the sentence open: wait longer for the rest. */
  isUnfinished?: (args: { text: string }) => boolean;
  /** Tuning (tests). */
  detector?: Partial<EndpointDetectorOptions>;
  now?: () => number;
}

export interface Overhearing {
  /** The next utterance; undefined when cancelled or the call ended. */
  readonly done: Promise<Utterance | undefined>;
  /** Somebody is making a sound right now (it may turn out too short). */
  readonly active: boolean;
  /** The words heard so far of this utterance, when the engine streams. */
  readonly partial: string;
  /** When the first sound came back, whatever it was; undefined while none did. */
  readonly firstSoundAt: number | undefined;
  cancel(): void;
}

export function createEar({
  subscribe,
  ended,
  voiceMs,
  maxMs,
  minLevel,
  callerLevel,
  onVoice,
  openStream,
  isUnfinished,
  detector: tuning,
  now = () => performance.now(),
}: OverhearArgs & {
  subscribe: (args: {
    listener: (args: { samples: Int16Array }) => void;
  }) => () => void;
  /** Run `done` when the call ends; returns an unsubscribe. */
  ended: (done: () => void) => () => void;
}): Overhearing {
  let detector: SpeechEndpointDetector;
  let frames: Int16Array[];
  let buffered = 0;
  let stream: TranscriberStream | undefined;
  let loudSamples = 0;
  let samplesHeard = 0;
  let level = 0;
  let told = false;
  let partial = "";
  let settled = false;
  let audioAt = 0;
  let firstSoundAt: number | undefined;
  let resolve!: (value: Utterance | undefined) => void;
  const done = new Promise<Utterance | undefined>((found) => (resolve = found));
  const prerollSamples = (PREROLL_MS * SAMPLE_RATE) / 1000;

  const reset = () => {
    detector = new SpeechEndpointDetector(
      {
        noSpeechTimeoutMs: Number.POSITIVE_INFINITY,
        maxSpeechMs: maxMs,
        ...(minLevel === undefined ? {} : { minThresholdRms: minLevel }),
        ...(callerLevel === undefined ? {} : { callerLevel }),
        ...tuning,
      },
      now(),
    );
    stream?.abort();
    stream = undefined;
    frames = [];
    buffered = 0;
    loudSamples = 0;
    samplesHeard = 0;
    level = 0;
    partial = "";
    told = false;
  };
  const push = (samples: Int16Array) =>
    stream?.push({
      audio: new Uint8Array(
        samples.buffer,
        samples.byteOffset,
        samples.byteLength,
      ),
    });
  const settle = (value?: Utterance) => {
    if (settled) return;
    settled = true;
    clearInterval(ticker);
    unsubscribe();
    unlisten();
    if (value === undefined) stream?.abort();
    resolve(value);
  };
  const conclude = () => {
    if (detector.decision === undefined) return;
    if (!told) {
      reset();
      return;
    }
    const total = frames.reduce((sum, frame) => sum + frame.length, 0);
    const joined = new Int16Array(total);
    let offset = 0;
    for (const frame of frames) {
      joined.set(frame, offset);
      offset += frame.length;
    }
    settle({
      pcm: new Uint8Array(joined.buffer, joined.byteOffset, joined.byteLength),
      ...(stream ? { stream } : {}),
      level,
      speechLevel: detector.speechLevel,
      ms: (samplesHeard * 1000) / SAMPLE_RATE,
    });
  };
  reset();
  const unsubscribe = subscribe({
    listener: ({ samples }) => {
      if (settled) return;
      const wasSpeaking = detector.speaking;
      frames.push(samples);
      buffered += samples.length;
      detector.push({ samples, nowMs: now() });
      audioAt = now();
      if (detector.speaking) firstSoundAt ??= audioAt;
      if (detector.speaking && !wasSpeaking && openStream && !stream) {
        stream = openStream({
          onPartial: ({ text }) => {
            partial = text;
            detector.expectMore(
              isUnfinished?.({ text }) ? UNFINISHED_HANGOVER_MS : undefined,
            );
          },
          onEndOfTurn: () => detector.turnEnded(),
        });
        for (const frame of frames) push(frame);
      } else {
        push(samples);
      }
      if (detector.speaking) {
        samplesHeard += samples.length;
        if (detector.loud) {
          loudSamples += samples.length;
          level = Math.max(level, rmsOf({ samples }));
        }
        if (!told && (loudSamples * 1000) / SAMPLE_RATE >= voiceMs) {
          told = true;
          onVoice?.();
        }
      } else if (detector.decision === undefined) {
        // Once it is decided, these frames are the utterance: nothing is cut.
        while (buffered - (frames[0]?.length ?? 0) >= prerollSamples) {
          buffered -= frames.shift()?.length ?? 0;
        }
      }
      conclude();
    },
  });
  const unlisten = ended(() => settle());
  const ticker = setInterval(() => {
    const nowMs = now();
    if (stream && nowMs - audioAt >= AUDIO_GAP_MS) {
      push(new Int16Array(Math.round(((nowMs - audioAt) * SAMPLE_RATE) / 1000)));
      audioAt = nowMs;
    }
    detector.tick({ nowMs });
    conclude();
  }, TICK_MS);

  return {
    done,
    get active() {
      return !settled && detector.speaking;
    },
    get partial() {
      return partial;
    },
    get firstSoundAt() {
      return firstSoundAt;
    },
    cancel: () => settle(),
  };
}
