
import { decrypt, encrypt } from "@checkstack/backend-api/host";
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
 * Both cached payloads are SEALED with the platform secret encryption
 * (AES-256-GCM under `ENCRYPTION_MASTER_KEY`, see {@link platformSealer}): the
 * request carries inflated configs and `runSecrets`, and the raw result may
 * echo a secret back before the core masks it. The shared cache (Redis) only
 * ever holds ciphertext, so a secret is never at rest in clear there.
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

/**
 * Seals a JSON value into an opaque string and opens it again. Every pod must
 * use the same key, which the platform encryption guarantees (one
 * `ENCRYPTION_MASTER_KEY` per deployment).
 */
export interface CacheSealer {
  seal(value: unknown): string;
  open(sealed: string): unknown;
}

/** The platform secret encryption (`ENCRYPTION_MASTER_KEY`), as a sealer. */
export const platformSealer: CacheSealer = {
  seal: (value) => encrypt(JSON.stringify(value)),
  open: (sealed) => JSON.parse(decrypt(sealed)) as unknown,
};

/** What the cache holds for a request: routing data in clear, the message sealed. */
const StoredRequestSchema = z.object({
  satelliteId: z.string(),
  sealed: z.string(),
});

/** What the cache holds for a result: only ciphertext. */
const StoredResultSchema = z.object({ sealed: z.string() });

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

/** Open a sealed payload and validate it; `undefined` when either fails. */
function openAs<T>({
  sealer,
  sealed,
  schema,
}: {
  sealer: CacheSealer;
  sealed: string;
  schema: z.ZodType<T>;
}): T | undefined {
  let opened: unknown;
  try {
    opened = sealer.open(sealed);
  } catch {
    return undefined;
  }
  const parsed = schema.safeParse(opened);
  return parsed.success ? parsed.data : undefined;
}

export function createSatelliteTestRunRouter({
  cache,
  emitRequest,
  sealer = platformSealer,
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
  /** Seals every cached payload (default: the platform secret encryption). */
  sealer?: CacheSealer;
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
      const full: TestRunMessage = { type: "test_run", correlationId, ...message };
      const stored: z.infer<typeof StoredRequestSchema> = {
        satelliteId,
        sealed: sealer.seal(full),
      };
      await cache.set({ key: requestKey(correlationId), value: stored, ttlMs: timeoutMs });
      try {
        await emitRequest({ correlationId, satelliteId });
        const deadline = now() + timeoutMs;
        while (now() < deadline) {
          const raw = await cache.get<unknown>({ key: resultKey(correlationId) });
          if (raw !== undefined) {
            const envelope = StoredResultSchema.safeParse(raw);
            const answer = envelope.success
              ? openAs({
                  sealer,
                  sealed: envelope.data.sealed,
                  schema: TestResultMessageSchema,
                })
              : undefined;
            if (!answer) {
              throw new SatelliteTestRunError(
                "The satellite answered the test run with a malformed result.",
              );
            }
            if (answer.error !== undefined || !answer.result) {
              throw new SatelliteTestRunError(
                answer.error ?? "The satellite could not run the test.",
              );
            }
            return answer.result;
          }
          await sleep(pollIntervalMs);
        }
        throw new SatelliteTestRunTimeoutError(satelliteId, timeoutMs);
      } finally {
        await Promise.all([
          cache.delete({ key: requestKey(correlationId) }),
          cache.delete({ key: resultKey(correlationId) }),
        ]);
      }
    },

    async deliver({ correlationId, satelliteId, isConnectedHere, send }) {
      if (!isConnectedHere(satelliteId)) return false;
      const raw = await cache.get<unknown>({ key: requestKey(correlationId) });
      if (raw === undefined) return false;
      const envelope = StoredRequestSchema.safeParse(raw);
      // The cached request must be for the satellite the hook names.
      if (!envelope.success || envelope.data.satelliteId !== satelliteId) {
        return false;
      }
      const message = openAs({
        sealer,
        sealed: envelope.data.sealed,
        schema: TestRunMessageSchema,
      });
      if (!message || message.correlationId !== correlationId) return false;
      // Take it out so the message (and any secret in it) is sent once.
      await cache.delete({ key: requestKey(correlationId) });
      prune();
      pending.set(correlationId, {
        satelliteId,
        expiresAt: now() + PENDING_GRACE_MS,
      });
      send(satelliteId, message);
      return true;
    },

    async complete({ satelliteId, message }) {
      prune();
      const entry = pending.get(message.correlationId);
      if (!entry || entry.satelliteId !== satelliteId) return false;
      pending.delete(message.correlationId);
      const stored: z.infer<typeof StoredResultSchema> = {
        sealed: sealer.seal(message),
      };
      await cache.set({ key: resultKey(message.correlationId), value: stored, ttlMs: PENDING_GRACE_MS });
      return true;
    },
  };
}
