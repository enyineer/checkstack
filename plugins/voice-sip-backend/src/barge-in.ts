/**
 * Says something the caller may interrupt by speaking. Sustained voice stops
 * the talking at once; what was said decides what happens next. The caller
 * taking over ends it, anything else (a cough, "mhm", the call's own echo) lets
 * the call go on from the sentence it was in.
 */
import {
  BARGE_IN_VOICE_MS,
  heardText,
  type HeardKind,
} from "@checkstack/voice-common";
import type { OverhearArgs, Overhearing, Utterance } from "./ear";
import type { KeyWatch } from "./outbound-call";
import type { PlaybackResult } from "./rtp/session";

/** Voice with no words this long after the call stopped: it was not speech. */
export const NO_WORDS_MS = 1500;
/** A quiet stretch this long in synthesized speech is a sentence or clause break. */
const BREAK_MS = 200;
/**
 * A line that stayed silent this long while the call talked has no echo: one
 * loud enough to be heard comes back within half a second.
 */
export const NO_ECHO_MS = 1000;
const SAMPLES_PER_MS = 8;
const BYTES_PER_MS = SAMPLES_PER_MS * 2;
/** Loudest sample of a 20 ms window that still counts as silence. */
const SILENT_PEAK = 200;

export interface InterruptibleCall {
  readonly hasEnded: boolean;
  say(args: { pcm: Uint8Array }): Promise<PlaybackResult>;
  overhear(args: OverhearArgs): Overhearing;
  watchKeys(): KeyWatch;
  hush(): void;
}

/** One text of the call with its audio. */
export interface Segment {
  text: string;
  speech: AsyncIterable<Uint8Array>;
}

export interface Judged {
  kind: HeardKind;
  text: string;
  confidence: number;
}

export type BargeInResult =
  /** Said in full. */
  | {
      kind: "done";
      hearing?: Overhearing;
      /** The line gave nothing back while the call talked. */
      noEcho: boolean;
    }
  | {
      kind: "interrupted";
      text: string;
      confidence: number;
      cutOff: { said: string; heard: string };
    }
  | { kind: "digits"; digits: string }
  | { kind: "hangup" };

/**
 * Where to go on after stopping at `atMs`: the end of the last pause before
 * it, so the interrupted sentence starts over. The start when there is none.
 */
export function resumePointMs({
  pcm,
  atMs,
}: {
  pcm: Uint8Array;
  atMs: number;
}): number {
  const window = 20;
  let quiet = 0;
  let found = 0;
  for (let at = 0; at + window <= atMs; at += window) {
    const from = at * BYTES_PER_MS;
    if (from + window * BYTES_PER_MS > pcm.length) break;
    const samples = new DataView(pcm.buffer, pcm.byteOffset + from);
    let peak = 0;
    for (let index = 0; index < window * SAMPLES_PER_MS; index++) {
      peak = Math.max(peak, Math.abs(samples.getInt16(index * 2, true)));
    }
    if (peak <= SILENT_PEAK) {
      quiet += window;
      continue;
    }
    if (quiet >= BREAK_MS) found = at;
    quiet = 0;
  }
  return found;
}

export async function sayInterruptible({
  call,
  segments,
  listen,
  judge,
  onFalse,
  stillOn,
  now = () => performance.now(),
  noWordsMs = NO_WORDS_MS,
}: {
  call: InterruptibleCall;
  segments: readonly Segment[];
  /** How to listen while talking (stream, limits). */
  listen: () => Omit<OverhearArgs, "onVoice" | "voiceMs">;
  judge: (utterance: Utterance) => Promise<Judged>;
  /** Voice stopped the talking and it was not the caller taking over. */
  onFalse: (args: { kind: HeardKind; level: number }) => void;
  /** False once voice may no longer interrupt this call. */
  stillOn: () => boolean;
  now?: () => number;
  noWordsMs?: number;
}): Promise<BargeInResult> {
  const keys = call.watchKeys();
  let voice!: () => void;
  let voiced = new Promise<"voice">((resolve) => (voice = () => resolve("voice")));
  let hearing: Overhearing | undefined;
  const talkingSince = now();
  /** Listened from the first word on, without a break. */
  let listenedThroughout = true;
  let listened = 0;
  const hear = () => {
    if (listened++ > 0 || !stillOn()) listenedThroughout = false;
    if (!stillOn()) return;
    voiced = new Promise<"voice">((resolve) => (voice = () => resolve("voice")));
    hearing = call.overhear({
      ...listen(),
      voiceMs: BARGE_IN_VOICE_MS,
      onVoice: () => voice(),
    });
  };
  const stopHearing = () => {
    hearing?.cancel();
    hearing = undefined;
  };
  const gone = (): BargeInResult | undefined => {
    if (keys.pressed !== undefined)
      return { kind: "digits", digits: keys.pressed };
    return call.hasEnded ? { kind: "hangup" } : undefined;
  };

  /**
   * The voice just heard: the caller taking over, or nothing and the talking
   * goes on.
   */
  const weigh = async (): Promise<Judged | undefined> => {
    const current = hearing;
    if (!current) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const silent = new Promise<"silent">((resolve) => {
      timer = setTimeout(() => {
        // Only an engine that streams can tell this early there are no words.
        if (current.partial === "" && !current.active) resolve("silent");
      }, noWordsMs);
    });
    const utterance = await Promise.race([
      current.done,
      silent,
      keys.key.then(() => "key" as const),
    ]);
    clearTimeout(timer);
    if (utterance === "key") return undefined;
    if (utterance === "silent" || utterance === undefined) {
      stopHearing();
      if (!call.hasEnded) onFalse({ kind: "nothing", level: 0 });
      return undefined;
    }
    const judged = await judge(utterance);
    hearing = undefined;
    if (judged.kind === "speech") return judged;
    // A listening sound is the caller paying attention, not a mistake.
    if (judged.kind !== "backchannel")
      onFalse({ kind: judged.kind, level: utterance.level });
    return undefined;
  };

  try {
    hear();
    for (const segment of segments) {
      const pieces = segment.speech[Symbol.asyncIterator]();
      /** Milliseconds of this segment already said in full. */
      let saidMs = 0;
      for (
        let next = await pieces.next();
        !next.done;
        next = await pieces.next()
      ) {
        const pcm = next.value;
        let from = 0;
        for (;;) {
          const stopped = gone();
          if (stopped) return stopped;
          const startedAt = now();
          const playing = call.say({ pcm: pcm.subarray(from * BYTES_PER_MS) });
          const first = hearing
            ? await Promise.race([playing, voiced])
            : await playing;
          if (first !== "voice") break;
          const atMs = from + (now() - startedAt);
          call.hush();
          await playing;
          const judged = await weigh();
          const after = gone();
          if (after) return after;
          if (judged) {
            // The rest is produced anyway: the whole length places the cut.
            let totalMs = saidMs + pcm.length / BYTES_PER_MS;
            for (
              let rest = await pieces.next();
              !rest.done;
              rest = await pieces.next()
            ) {
              totalMs += rest.value.length / BYTES_PER_MS;
            }
            return {
              kind: "interrupted",
              text: judged.text,
              confidence: judged.confidence,
              cutOff: {
                said: segment.text,
                heard: heardText({
                  text: segment.text,
                  fraction: (saidMs + atMs) / totalMs,
                }),
              },
            };
          }
          from = resumePointMs({ pcm, atMs });
          hear();
        }
        saidMs += pcm.length / BYTES_PER_MS;
      }
    }
    const last = gone();
    if (last) return last;
    // Somebody started talking as the call finished: they are listened to.
    const tail = hearing?.active ? hearing : undefined;
    const noEcho =
      listenedThroughout &&
      hearing !== undefined &&
      (hearing.firstSoundAt ?? now()) - talkingSince >= NO_ECHO_MS;
    if (!tail) stopHearing();
    hearing = undefined;
    return { kind: "done", noEcho, ...(tail ? { hearing: tail } : {}) };
  } finally {
    stopHearing();
    keys.release();
  }
}
