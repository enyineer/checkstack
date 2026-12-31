/**
 * When a call says its short phrases while the assistant works: one, a second
 * after the caller stopped talking, and one more much later. Nothing is said
 * until the assistant was actually asked: while the words are only being
 * recognized, nobody knows that there is a question.
 */
import {
  FILLER_AFTER_MS,
  fillerAt,
  LONGER_FILLER_AFTER_MS,
  type FillerPhrases,
} from "@checkstack/voice-common";

/**
 * The least time between asking and a phrase: an assistant that cannot take
 * part (no AI connection) answers at once, and "let me check" would be wrong.
 */
export const FILLER_ASK_GRACE_MS = 150;

export interface Clock {
  now(): number;
  /** Run after `ms`; the result cancels it. */
  after(ms: number, run: () => void): () => void;
}

export const systemClock: Clock = {
  now: () => performance.now(),
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

/** A phrase of this call as 8 kHz PCM. */
export interface FillerClip {
  text: string;
  pcm: Uint8Array;
}

/** How many phrases of each list the call has said, so none comes twice in a row. */
export interface FillerCounts {
  first: number;
  longer: number;
}

export interface FillerSchedule {
  /** The assistant was asked: a reply that takes long now gets a phrase. */
  asked(): void;
  /** The reply is there, or the wait is over: nothing further is started. */
  cancel(): void;
}

export function scheduleFillers({
  phrases,
  callId,
  counts,
  quietMs,
  say,
  clock = systemClock,
}: {
  phrases: FillerPhrases<FillerClip>;
  callId: string;
  /** Kept by the call; updated here. */
  counts: FillerCounts;
  /** How long the caller had been quiet when this schedule was made. */
  quietMs: number;
  /** Say one clip; resolves once it (and the pause after it) is over. */
  say: (args: { pcm: Uint8Array }) => Promise<boolean>;
  clock?: Clock;
}): FillerSchedule {
  const startedAt = clock.now();
  let asked = false;
  let cancelled = false;
  let cancelTimer: (() => void) | undefined;
  const speak = async (list: keyof FillerCounts) => {
    const clip = fillerAt({
      phrases: phrases[list],
      callId,
      said: counts[list],
    });
    if (cancelled || !clip) return false;
    counts[list] += 1;
    return say({ pcm: clip.pcm });
  };
  const first = async () => {
    if (!(await speak("first")) || cancelled) return;
    // Counted from the end of the phrase (`say` includes the short pause).
    cancelTimer = clock.after(LONGER_FILLER_AFTER_MS, () => {
      void speak("longer");
    });
  };
  return {
    asked() {
      if (asked || cancelled) return;
      asked = true;
      const quiet = quietMs + clock.now() - startedAt;
      cancelTimer = clock.after(
        Math.max(FILLER_ASK_GRACE_MS, FILLER_AFTER_MS - quiet),
        () => void first(),
      );
    },
    cancel() {
      cancelled = true;
      cancelTimer?.();
    },
  };
}
