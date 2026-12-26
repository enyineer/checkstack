import { describe, it, expect } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { createMockLogger, createMockRpcClient } from "@checkstack/test-utils-backend";

import { createWebhookSendAction } from "./automations";

let fetchCalls = 0;
const countingFetch = (async () => {
  fetchCalls++;
  return new Response("{}");
}) as unknown as typeof fetch;
const action = createWebhookSendAction({
  lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
  fetchImpl: countingFetch,
});

const ctx = {
  runId: "r",
  automationId: "a",
  contextKey: null,
  logger: createMockLogger() as Logger,
  getService: async <T>(): Promise<T> => {
    throw new Error("unused");
  },
  rpcClient: createMockRpcClient(),
  consumedArtifacts: {},
};

const base = {
  url: "https://example.com/hook",
  method: "POST" as const,
  contentType: "application/json" as const,
  authType: "none" as const,
  timeout: 5000,
};

describe("webhook.send dryRun", () => {
  it("reports the exact request without calling fetch", async () => {
    fetchCalls = 0;
    const result = await action.dryRun!({
      ...ctx,
      config: {
        ...base,
        body: '{"x":1}',
        customHeaders: [{ name: "X-Trace", value: "t1" }],
      },
    });
    expect(result.ok).toBe(true);
    expect(result.dryRun?.summary).toContain("POST https://example.com/hook");
    expect(result.dryRun?.payload).toEqual({
      method: "POST",
      url: "https://example.com/hook",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Checkstack-Automation/1.0",
        "X-Trace": "t1",
      },
      body: '{"x":1}',
    });
    expect(fetchCalls).toBe(0);
  });

  it("redacts bearer, basic and custom auth header secrets", async () => {
    for (const config of [
      { ...base, authType: "bearer" as const, bearerToken: "tok-secret" },
      {
        ...base,
        authType: "basic" as const,
        basicUsername: "u",
        basicPassword: "pw-secret",
      },
      {
        ...base,
        authType: "header" as const,
        authHeaderName: "X-Custom-Auth",
        authHeaderValue: "hdr-secret",
      },
    ]) {
      const result = await action.dryRun!({ ...ctx, config });
      expect(result.ok).toBe(true);
      const text = JSON.stringify(result.dryRun);
      expect(text).not.toContain("tok-secret");
      expect(text).not.toContain("pw-secret");
      expect(text).not.toContain("hdr-secret");
      expect(text).toContain("[redacted]");
    }
  });

  it("reports every validation problem at once", async () => {
    const result = await action.dryRun!({
      ...ctx,
      config: { ...base, url: "not a url", authType: "bearer" },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not valid");
    expect(result.error).toContain("bearer token");
    expect(fetchCalls).toBe(0);
  });
});
