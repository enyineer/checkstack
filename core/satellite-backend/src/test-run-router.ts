import type { CacheProvider } from "@checkstack/cache-api";
import {
  TestRunMessageSchema,
  TestResultMessageSchema,
  type ResultMessage,
  type TestResultMessage,
  type TestRunMessage,
} from "@checkstack/satellite-common";
import { z } from "zod";

/**
 * Cross-pod routing for an ad-hoc satellite test run ("Test now").
 *
 * The RPC call that asks for the test lands on ANY pod (pod A); the satellite's
 * WebSocket is held by exactly one pod (pod B). The router bridges them with
 * the two shared mechanisms every pod already has:
 *
 * 1. Pod A writes the `test_run` message to the SHARED cache under
 *    `req:<correlationId>` (short TTL) and emits a broadcast hook carrying only
 *    `{ correlationId, satelliteId }`. The message (which may hold resolved
 *    secrets) never travels through the event bus.
 * 2. Every pod receives the hook; only the pod that holds the satellite's
 *    socket takes the request out of the cache (read + delete) and sends it.
 *    It remembers `correlationId -> satelliteId` pod-locally, so a
 *    `test_result` is accepted only from the satellite it was sent to.
 * 3. That pod writes the satellite's `test_result` to `res:<correlationId>`.
 * 4. Pod A polls `res:<correlationId>` until it appears or the timeout passes.
 *
 * With a distributed cache provider this works across pods; with the memory
 * provider (single instance) it degenerates to the same pod, which is correct.
 */

/** Thrown when the satellite did not answer in time. */
export class SatelliteTestRunTimeoutError extends Error {
  constructor(satelliteId: string, timeoutMs: number) {
    super(
      `Satellite ${satelliteId} did not answer the test run within ${Math.round(timeoutMs / 1000)}s. Check that it is online and connected.`,
    );
    this.name = "SatelliteTestRunTimeoutError";
  }
}

/** Thrown when the satellite answered with an error instead of a result. */
export class SatelliteTestRunError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SatelliteTestRunError";
  }
}

const StoredRequestSchema = z.object({
  satelliteId: z.string(),
  message: TestRunMessageSchema,
});

const requestKey = (correlationId: string) => `test-run:req:${correlationId}`;
const resultKey = (correlationId: string) => `test-run:res:${correlationId}`;

/** How long a delivered (but unanswered) correlation stays accepted. */
const PENDING_GRACE_MS = 5 * 60_000;

export interface SatelliteTestRunRouter {
  /** Pod A: send a test run and wait for its raw result. */
  request(input: {
    satelliteId: string;
    message: Omit<TestRunMessage, "type" | "correlationId">;
    timeoutMs: number;
  }): Promise<ResultMessage>;
  /**
   * Hook handler, every pod: deliver the request when THIS pod holds the
   * satellite's socket. Returns whether it was delivered here.
   */
  deliver(input: {
    correlationId: string;
    satelliteId: string;
    isConnectedHere: (satelliteId: string) => boolean;
    send: (satelliteId: string, message: TestRunMessage) => void;
  }): Promise<boolean>;
  /**
   * Pod B: a satellite answered. Accepted only for a correlation this pod
   * delivered to that same satellite; returns whether it was accepted.
   */
  complete(input: {
    satelliteId: string;
    message: TestResultMessage;
  }): Promise<boolean>;
}

export function createSatelliteTestRunRouter({
  cache,
  emitRequest,
  newId = () => crypto.randomUUID(),
  now = () => Date.now(),
  sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  pollIntervalMs = 250,
}: {
  /** The plugin-scoped SHARED cache. */
  cache: CacheProvider;
  /** Emit the broadcast hook that makes every pod call {@link deliver}. */
  emitRequest: (input: {
    correlationId: string;
    satelliteId: string;
  }) => Promise<void>;
  newId?: () => string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  pollIntervalMs?: number;
}): SatelliteTestRunRouter {
  // Pod-local bookkeeping for sockets THIS pod holds (never a source of
  // truth): which satellite a delivered correlation belongs to.
  const pending = new Map<string, { satelliteId: string; expiresAt: number }>();
  const prune = () => {
    const at = now();
    for (const [id, entry] of pending) {
      if (entry.expiresAt <= at) pending.delete(id);
    }
  };

  return {
    async request({ satelliteId, message, timeoutMs }) {
      const correlationId = newId();
      const stored: z.infer<typeof StoredRequestSchema> = {
        satelliteId,
        message: { type: "test_run", correlationId, ...message },
      };
      await cache.set(requestKey(correlationId), stored, timeoutMs);
      try {
        await emitRequest({ correlationId, satelliteId });
        const deadline = now() + timeoutMs;
        while (now() < deadline) {
          const raw = await cache.get<unknown>(resultKey(correlationId));
          if (raw !== undefined) {
            const parsed = TestResultMessageSchema.safeParse(raw);
            if (!parsed.success) {
              throw new SatelliteTestRunError(
                "The satellite answered the test run with a malformed result.",
              );
            }
            if (parsed.data.error !== undefined || !parsed.data.result) {
              throw new SatelliteTestRunError(
                parsed.data.error ?? "The satellite could not run the test.",
              );
            }
            return parsed.data.result;
          }
          await sleep(pollIntervalMs);
        }
        throw new SatelliteTestRunTimeoutError(satelliteId, timeoutMs);
      } finally {
        await Promise.all([
          cache.delete(requestKey(correlationId)),
          cache.delete(resultKey(correlationId)),
        ]);
      }
    },

    async deliver({ correlationId, satelliteId, isConnectedHere, send }) {
      if (!isConnectedHere(satelliteId)) return false;
      const raw = await cache.get<unknown>(requestKey(correlationId));
      if (raw === undefined) return false;
      const parsed = StoredRequestSchema.safeParse(raw);
      // The cached request must be for the satellite the hook names.
      if (!parsed.success || parsed.data.satelliteId !== satelliteId) {
        return false;
      }
      // Take it out so the message (and any secret in it) is sent once.
      await cache.delete(requestKey(correlationId));
      prune();
      pending.set(correlationId, {
        satelliteId,
        expiresAt: now() + PENDING_GRACE_MS,
      });
      send(satelliteId, parsed.data.message);
      return true;
    },

    async complete({ satelliteId, message }) {
      prune();
      const entry = pending.get(message.correlationId);
      if (!entry || entry.satelliteId !== satelliteId) return false;
      pending.delete(message.correlationId);
      await cache.set(resultKey(message.correlationId), message, PENDING_GRACE_MS);
      return true;
    },
  };
}
