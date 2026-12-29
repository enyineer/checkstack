import {
  MAX_FRAME_BYTES,
  RESULT_ACK_TIMEOUT_MS,
  RESULT_BUFFER_CAPACITY,
  RESULT_BUFFER_MAX_BYTES,
  RESULT_MAX_ATTEMPTS,
  RESULT_MAX_INFLIGHT,
} from "@checkstack/satellite-common/host";
import type { ResultMessage } from "@checkstack/satellite-common";

/** Room for what is added to a result when it is sent. */
const FRAME_MARGIN_BYTES = 1024;

interface BufferedResult {
  resultId: string;
  message: ResultMessage;
  bytes: number;
  /** On the monotonic clock, which no clock correction moves. */
  finishedAt: number;
  /** When it was sent over the current connection; undefined when it was not. */
  sentAt: number | undefined;
  attempts: number;
}

/**
 * Every health check result the core has not confirmed yet, oldest first.
 *
 * A result stays here until the core acknowledged it: writing it to a socket
 * proves nothing, because a connection can be dead long before it is closed.
 * An unconfirmed result is sent again, over the next connection or after a
 * while on this one, under the same id, and the core stores it once.
 *
 * Bounded by count and by size; the oldest results go first.
 */
export class ResultBuffer {
  private readonly results = new Map<string, BufferedResult>();
  private bytes = 0;
  private readonly capacity: number;
  private readonly maxBytes: number;

  constructor({
    capacity = RESULT_BUFFER_CAPACITY,
    maxBytes = RESULT_BUFFER_MAX_BYTES,
  }: { capacity?: number; maxBytes?: number } = {}) {
    this.capacity = capacity;
    this.maxBytes = maxBytes;
  }

  /** Keep a result. Returns how many older ones had to go for it. */
  push(result: ResultMessage): { dropped: number } {
    const resultId = crypto.randomUUID();
    let message = result;
    let bytes = Buffer.byteLength(JSON.stringify(message));
    if (bytes > MAX_FRAME_BYTES - FRAME_MARGIN_BYTES) {
      message = tooLargeResult({ result, bytes });
      bytes = Buffer.byteLength(JSON.stringify(message));
    }
    this.results.set(resultId, {
      resultId,
      message,
      bytes,
      finishedAt: performance.now(),
      sentAt: undefined,
      attempts: 0,
    });
    this.bytes += bytes;

    let dropped = 0;
    for (const oldest of this.results.values()) {
      if (this.results.size <= this.capacity && this.bytes <= this.maxBytes) {
        break;
      }
      if (this.results.size === 1) break;
      this.remove(oldest.resultId);
      dropped++;
    }
    return { dropped };
  }

  /**
   * The results to send now, each with its id and its age. `confirms` is
   * whether this core acknowledges results; without it a result is gone from
   * the buffer once it was sent, as nothing will ever confirm it.
   *
   * `abandoned` counts the results given up after too many attempts.
   */
  take({ confirms }: { confirms: boolean }): {
    messages: ResultMessage[];
    abandoned: number;
  } {
    const now = performance.now();
    const messages: ResultMessage[] = [];
    let abandoned = 0;
    let inFlight = 0;
    for (const entry of this.results.values()) {
      if (
        entry.sentAt !== undefined &&
        now - entry.sentAt < RESULT_ACK_TIMEOUT_MS
      ) {
        inFlight++;
      }
    }
    for (const entry of this.results.values()) {
      if (confirms && inFlight >= RESULT_MAX_INFLIGHT) break;
      if (
        entry.sentAt !== undefined &&
        now - entry.sentAt < RESULT_ACK_TIMEOUT_MS
      ) {
        continue;
      }
      if (entry.attempts >= RESULT_MAX_ATTEMPTS) {
        this.remove(entry.resultId);
        abandoned++;
        continue;
      }
      entry.attempts++;
      entry.sentAt = now;
      inFlight++;
      messages.push({
        ...entry.message,
        resultId: entry.resultId,
        ageMs: Math.round(now - entry.finishedAt),
      });
      if (!confirms) this.remove(entry.resultId);
    }
    return { messages, abandoned };
  }

  /** The core dealt with this result. */
  confirm(resultId: string): void {
    this.remove(resultId);
  }

  /** The connection is gone: everything unconfirmed is sent over the next one. */
  connectionLost(): void {
    for (const entry of this.results.values()) entry.sentAt = undefined;
  }

  /** How many results the core has not confirmed. */
  get size(): number {
    return this.results.size;
  }

  private remove(resultId: string): void {
    const entry = this.results.get(resultId);
    if (!entry) return;
    this.results.delete(resultId);
    this.bytes -= entry.bytes;
  }
}

/**
 * Stands in for a result no frame can carry. The core would close the
 * connection on it, so the run is reported as failed with the reason instead.
 */
function tooLargeResult({
  result,
  bytes,
}: {
  result: ResultMessage;
  bytes: number;
}): ResultMessage {
  const message = `The result of this run is too large to send (${Math.ceil(bytes / 1024 / 1024)} MB). Reduce what the check returns, for example fewer screenshots.`;
  return {
    ...result,
    status: "unhealthy",
    result: {
      status: "unhealthy",
      latencyMs: result.latencyMs ?? 0,
      message,
      metadata: { connected: true, error: message },
    },
  };
}
