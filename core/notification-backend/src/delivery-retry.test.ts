import { describe, expect, it } from "bun:test";
import { eraseWorker } from "@checkstack/backend-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { z } from "zod";
import {
  deliveryRetryWorker,
  MAX_RETRY_AFTER_MS,
  planRetry,
  RETRY_DELAYS_SECONDS,
} from "./delivery-retry";

const failed = ({ retryAfterMs }: { retryAfterMs?: number } = {}) =>
  ({ success: false, failure: "retryable", retryAfterMs }) as const;

describe("deliveryRetryWorker", () => {
  /** Run a retry queued with `delaySeconds`, picked up `lateBySeconds` after it was due. */
  const runRetry = async ({
    delaySeconds,
    lateBySeconds,
  }: {
    delaySeconds: number;
    lateBySeconds: number;
  }) => {
    let sent = false;
    const worker = eraseWorker({
      definition: {
        ...deliveryRetryWorker,
        payload: z.object({}),
        handler: async () => {
          sent = true;
        },
      },
      queue: "q",
    });
    const dueAt = new Date(Date.now() - lateBySeconds * 1000);
    const timestamp = new Date(dueAt.getTime() - delaySeconds * 1000);
    await worker.run({
      job: { id: "j", data: {}, timestamp, dueAt },
      logger: createMockLogger(),
    });
    return sent;
  };

  it("sends every retry it can plan, also the longest one on a busy queue", async () => {
    const longest = planRetry({ result: failed({ retryAfterMs: MAX_RETRY_AFTER_MS }), sent: 1 });
    expect(longest).toEqual({ delaySeconds: 3600 });
    for (const delaySeconds of [...RETRY_DELAYS_SECONDS, longest!.delaySeconds]) {
      expect(await runRetry({ delaySeconds, lateBySeconds: 0 })).toBe(true);
      expect(await runRetry({ delaySeconds, lateBySeconds: 50 * 60 })).toBe(true);
    }
  });

  it("sends nothing that a downtime made old", async () => {
    expect(await runRetry({ delaySeconds: 15, lateBySeconds: 2 * 3600 })).toBe(false);
  });
});
