import { describe, expect, it } from "bun:test";
import { createMockLogger, createMockRpcClient } from "@checkstack/test-utils-backend";
import type { Logger } from "@checkstack/backend-api";

import { createWebhookSendAction } from "./automations";

/** Regression: a request timeout must be retried (the abort message is "The operation timed out."). */
describe("webhook.send timeout retry", () => {
  const ctx = {
    runId: "r",
    automationId: "a",
    contextKey: null,
    logger: createMockLogger() as Logger,
    getService: async <T,>(): Promise<T> => {
      throw new Error("unused");
    },
    rpcClient: createMockRpcClient(),
    consumedArtifacts: {},
  };
  const config = {
    url: "https://example.com/hook",
    method: "POST" as const,
    contentType: "application/json" as const,
    authType: "none" as const,
    timeout: 1000,
  };

  for (const message of ["The operation timed out.", "request timeout", "Timed out waiting"]) {
    it(`asks for a retry when the transport fails with "${message}"`, async () => {
      const action = createWebhookSendAction({
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: (async () => {
          throw new Error(message);
        }) as unknown as typeof fetch,
      });
      const result = await action.execute({ ...ctx, config: config as never });
      expect(result).toMatchObject({ success: false, retryAfterMs: 30_000 });
    });
  }

  it("does not retry other transport errors", async () => {
    const action = createWebhookSendAction({
      lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
      fetchImpl: (async () => {
        throw new Error("certificate has expired");
      }) as unknown as typeof fetch,
    });
    const result = await action.execute({ ...ctx, config: config as never });
    expect(result.success).toBe(false);
    expect(result.retryAfterMs).toBeUndefined();
  });
});
