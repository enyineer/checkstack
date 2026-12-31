/**
 * When to start talking after the pick-up. A phone needs a moment to open its
 * audio path and to reach the ear, so speech starts `minMs` after the answer.
 * Somebody who is speaking then ("Hallo?") is let finish, but never longer than
 * `maxMs`, which is also all that constant line noise can cost.
 *
 * Clock-free like the detector it uses: every method takes the time.
 */
import { SpeechEndpointDetector } from "./vad";

/** Quiet this long ends a greeting: longer than the gap between two words. */
export const GREETING_HANGOVER_MS = 500;

export class OpeningPause {
  private detector: SpeechEndpointDetector;

  constructor(
    private readonly options: {
      /** When the call was answered. */
      answeredAt: number;
      minMs: number;
      maxMs: number;
    },
  ) {
    this.detector = this.listen({ nowMs: options.answeredAt });
  }

  private listen({ nowMs }: { nowMs: number }): SpeechEndpointDetector {
    return new SpeechEndpointDetector(
      {
        noSpeechTimeoutMs: Number.POSITIVE_INFINITY,
        maxSpeechMs: Number.POSITIVE_INFINITY,
        hangoverMs: GREETING_HANGOVER_MS,
      },
      nowMs,
    );
  }

  /** Feed one frame of 8 kHz audio that arrived at `nowMs`. */
  push({ samples, nowMs }: { samples: Int16Array; nowMs: number }): void {
    this.detector.push({ samples, nowMs });
    // A greeting that ended: the next one is listened for afresh.
    if (this.detector.decision) this.detector = this.listen({ nowMs });
  }

  /** Whether it is time to talk. */
  isOver({ nowMs }: { nowMs: number }): boolean {
    const waited = nowMs - this.options.answeredAt;
    if (waited >= this.options.maxMs) return true;
    if (waited < this.options.minMs) return false;
    // Audio may have stopped arriving, so the clocks are checked too.
    this.detector.tick({ nowMs });
    return !this.detector.speaking;
  }
}
