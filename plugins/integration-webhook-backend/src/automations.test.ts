/**
 * Behavior tests for the webhook automation action.
 *
 * fetch is stubbed in-process so we can exercise the full
 * `webhookSendAction.execute` flow including the retry/error mapping.
 * Template expansion happens at the dispatch-engine level — by the
 * time this action runs, `config.body` is already a rendered string,
 * so we don't need to set up a template runtime here.
 */
import { describe, it, expect, beforeEach } from "bun:test";
import { toJsonSchema } from "@checkstack/common";
import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { createMockLogger, createMockRpcClient } from "@checkstack/test-utils-backend";

import {
  createWebhookSendAction,
  webhookDeliveryArtifactType,
} from "./automations";

/**
 * Resolve every host to a public IP so the SSRF guard passes deterministically
 * without real DNS; specific tests use their own resolver.
 */
const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
/**
 * Delegate to the (per-test stubbed) global fetch. Injecting `fetchImpl` keeps
 * the guarded fetch on its fetch path instead of the DNS-pinned transport.
 */
const stubbedFetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  globalThis.fetch(input, init)) as typeof fetch;
const webhookSendAction = createWebhookSendAction({
  lookupFn: publicLookup,
  fetchImpl: stubbedFetch,
});

const logger = createMockLogger() as Logger;

interface CapturedFetchCall {
  url: string;
  init: RequestInit;
}

interface StagedResponse {
  body?: unknown;
  status?: number;
  headers?: Record<string, string>;
  raw?: string;
  /** Throw this error instead of returning a response. */
  throws?: Error;
}

function setupFetchSequence(responses: StagedResponse[]) {
  const calls: CapturedFetchCall[] = [];
  const originalFetch = globalThis.fetch;
  let i = 0;
  globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    calls.push({ url: String(input), init: init ?? {} });
    const next = responses[i++] ?? { body: {}, status: 200 };
    if (next.throws) throw next.throws;
    const headers = new Headers({ "Content-Type": "application/json", ...next.headers });
    const payload =
      next.raw !== undefined ? next.raw : JSON.stringify(next.body ?? {});
    return new Response(payload, {
      status: next.status ?? 200,
      headers,
    });
  }) as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

let fetchFixture: ReturnType<typeof setupFetchSequence> | undefined;

beforeEach(() => {
  fetchFixture?.restore();
  fetchFixture = undefined;
});

const ctxBase = {
  runId: "run-1",
  automationId: "auto-1",
  contextKey: null,
  logger,
  getService: async <T,>(): Promise<T> => {
    throw new Error("not used");
  },
  rpcClient: createMockRpcClient(),
};

const baseConfig = {
  url: "https://example.com/hook",
  method: "POST" as const,
  contentType: "application/json" as const,
  authType: "none" as const,
  timeout: 10_000,
};

describe("webhookDeliveryArtifactType", () => {
  it("validates the canonical artifact shape", () => {
    const ok = webhookDeliveryArtifactType.schema.safeValidate({
      url: "https://example.com/hook",
      status: 200,
      responseBody: "{}",
    });
    expect(ok.success).toBe(true);
  });

  it("rejects when status is missing", () => {
    const bad = webhookDeliveryArtifactType.schema.safeValidate({
      url: "https://example.com/hook",
      responseBody: "{}",
    });
    expect(bad.success).toBe(false);
  });
});

describe("webhook.send", () => {
  it("delivers a payload and emits a webhook.delivery artifact", async () => {
    fetchFixture = setupFetchSequence([
      { body: { id: "msg-42" }, status: 201 },
    ]);
    const result = await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig, body: '{"x":1}' },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const artifact = result.artifact as {
      url: string;
      status: number;
      externalId?: string;
      responseBody: string;
    };
    expect(artifact.url).toBe("https://example.com/hook");
    expect(artifact.status).toBe(201);
    expect(artifact.externalId).toBe("msg-42");
    expect(result.externalId).toBe("msg-42");
    const call = fetchFixture.calls[0]!;
    expect(call.init.method).toBe("POST");
    expect(call.init.body).toBe('{"x":1}');
    const headers = call.init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("reads only the start of an answer that never ends", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.enqueue(new Uint8Array(64 * 1024).fill(97));
          },
        }),
      )) as unknown as typeof fetch;
    try {
      const result = await webhookSendAction.execute({
        ...ctxBase,
        consumedArtifacts: {},
        config: { ...baseConfig, body: "{}" },
      });
      expect(result).toMatchObject({
        ok: true,
        artifact: { responseBody: "a".repeat(1000) },
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("attaches a bearer token to the Authorization header", async () => {
    fetchFixture = setupFetchSequence([{ body: {} }]);
    await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        ...baseConfig,
        authType: "bearer",
        bearerToken: "secret-token",
      },
    });
    const headers = fetchFixture.calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer secret-token");
  });

  it("attaches Basic auth when username and password are set", async () => {
    fetchFixture = setupFetchSequence([{ body: {} }]);
    await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        ...baseConfig,
        authType: "basic",
        basicUsername: "alice",
        basicPassword: "wonderland",
      },
    });
    const headers = fetchFixture.calls[0]!.init.headers as Record<string, string>;
    const expected = `Basic ${Buffer.from("alice:wonderland").toString("base64")}`;
    expect(headers.Authorization).toBe(expected);
  });

  it("attaches a custom header when authType is header", async () => {
    fetchFixture = setupFetchSequence([{ body: {} }]);
    await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        ...baseConfig,
        authType: "header",
        authHeaderName: "X-API-Key",
        authHeaderValue: "k123",
      },
    });
    const headers = fetchFixture.calls[0]!.init.headers as Record<string, string>;
    expect(headers["X-API-Key"]).toBe("k123");
  });

  it("appends extra custom headers", async () => {
    fetchFixture = setupFetchSequence([{ body: {} }]);
    await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: {
        ...baseConfig,
        customHeaders: [
          { name: "X-Source", value: "checkstack" },
          { name: "X-Trace", value: "abc" },
        ],
      },
    });
    const headers = fetchFixture.calls[0]!.init.headers as Record<string, string>;
    expect(headers["X-Source"]).toBe("checkstack");
    expect(headers["X-Trace"]).toBe("abc");
  });

  it("returns a retryable failure when the status matches retryOnStatus", async () => {
    fetchFixture = setupFetchSequence([
      { status: 429, raw: "rate limited", headers: { "Retry-After": "5" } },
    ]);
    const result = await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig, retryOnStatus: [429, 503] },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.retryAfterMs).toBe(5_000);
    expect(result.error).toMatch(/429/);
  });

  it("understands a Retry-After date", async () => {
    fetchFixture = setupFetchSequence([
      {
        status: 503,
        raw: "",
        headers: { "Retry-After": new Date(Date.now() + 120_000).toUTCString() },
      },
    ]);
    const result = await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig, retryOnStatus: [503] },
    });
    if (result.ok) throw new Error("expected a failure");
    expect(result.retryAfterMs).toBeGreaterThan(100_000);
    expect(result.retryAfterMs).toBeLessThanOrEqual(120_000);
  });

  it("defaults retryAfterMs to 30s when Retry-After is missing", async () => {
    fetchFixture = setupFetchSequence([
      { status: 503, raw: "unavailable" },
    ]);
    const result = await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig, retryOnStatus: [503] },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.retryAfterMs).toBe(30_000);
  });

  it("returns a non-retryable failure for an unmatched 4xx/5xx", async () => {
    fetchFixture = setupFetchSequence([
      { status: 500, raw: "boom" },
    ]);
    const result = await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/HTTP 500/);
    expect(result.retryAfterMs).toBeUndefined();
  });

  it("classifies network errors as retryable", async () => {
    fetchFixture = setupFetchSequence([
      { throws: new Error("ECONNREFUSED 127.0.0.1") },
    ]);
    const result = await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.retryAfterMs).toBe(30_000);
  });

  it("does not retry generic non-network errors", async () => {
    fetchFixture = setupFetchSequence([
      { throws: new Error("something else broke") },
    ]);
    const result = await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.retryAfterMs).toBeUndefined();
  });

  it("returns success without externalId when the response body is not JSON", async () => {
    fetchFixture = setupFetchSequence([
      { status: 200, raw: "ok" },
    ]);
    const result = await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.externalId).toBeUndefined();
    const artifact = result.artifact as { responseBody: string };
    expect(artifact.responseBody).toBe("ok");
  });

  it("truncates the captured response body to 1000 chars", async () => {
    const big = "x".repeat(5_000);
    fetchFixture = setupFetchSequence([{ status: 200, raw: big }]);
    const result = await webhookSendAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const artifact = result.artifact as { responseBody: string };
    expect(artifact.responseBody.length).toBe(1_000);
  });
});

describe("webhook.send SSRF guard", () => {
  /** metadata.evil.test -> metadata IP, internal.corp -> RFC1918, else public. */
  const splitLookup = async (host: string) => {
    if (host === "metadata.evil.test") {
      return [{ address: "169.254.169.254", family: 4 }];
    }
    if (host === "internal.corp") return [{ address: "10.1.2.3", family: 4 }];
    return [{ address: "93.184.216.34", family: 4 }];
  };
  const guardedAction = createWebhookSendAction({
    lookupFn: splitLookup,
    fetchImpl: stubbedFetch,
  });

  it("refuses a URL whose host resolves to the cloud-metadata IP", async () => {
    fetchFixture = setupFetchSequence([{ body: {} }]);
    const result = await guardedAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig, url: "http://metadata.evil.test/latest/meta-data" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/denied egress range/);
    expect(fetchFixture.calls).toHaveLength(0);
  });

  it("refuses a hex-mapped IPv6 metadata literal", async () => {
    fetchFixture = setupFetchSequence([{ body: {} }]);
    const result = await guardedAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig, url: "http://[::ffff:169.254.169.254]/" },
    });
    expect(result.ok).toBe(false);
    expect(fetchFixture.calls).toHaveLength(0);
  });

  it("still delivers to an internal RFC1918 receiver (default policy)", async () => {
    fetchFixture = setupFetchSequence([{ body: {}, status: 200 }]);
    const result = await guardedAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig, url: "http://internal.corp/hook" },
    });
    expect(result.ok).toBe(true);
    expect(fetchFixture.calls).toHaveLength(1);
  });

  it("refuses a redirect hop to the metadata host", async () => {
    fetchFixture = setupFetchSequence([
      {
        status: 307,
        raw: "",
        headers: { location: "http://metadata.evil.test/latest/meta-data" },
      },
      { body: { leaked: true } },
    ]);
    const result = await guardedAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig },
    });
    expect(result.ok).toBe(false);
    // Only the first (allowed) hop was ever issued.
    expect(fetchFixture.calls.map((c) => c.url)).toEqual([
      "https://example.com/hook",
    ]);
  });

  it("follows a redirect to an allowed host and drops Authorization cross-origin", async () => {
    fetchFixture = setupFetchSequence([
      {
        status: 307,
        raw: "",
        headers: { location: "https://other.example/hook" },
      },
      { body: { id: "after-redirect" }, status: 200 },
    ]);
    const result = await guardedAction.execute({
      ...ctxBase,
      consumedArtifacts: {},
      config: { ...baseConfig, authType: "bearer", bearerToken: "fixture-token" },
    });
    expect(result.ok).toBe(true);
    expect(fetchFixture.calls.map((c) => c.url)).toEqual([
      "https://example.com/hook",
      "https://other.example/hook",
    ]);
    expect(new Headers(fetchFixture.calls[1]!.init.headers).get("authorization")).toBeNull();
    // The 307 replays the method + body.
    expect(fetchFixture.calls[1]!.init.method).toBe("POST");
  });
});


/**
 * The fields of an action's served config JSON Schema that carry no `x-help`
 * with a summary. The form and AI agents both read the served schema.
 */
function fieldsWithoutHelp({
  schema,
  fields,
}: {
  schema: unknown;
  fields: string[];
}): string[] {
  const json = toJsonSchema(schema as never) as {
    properties: Record<string, Record<string, unknown>>;
  };
  return fields.filter((field) => {
    const help = json.properties[field]?.["x-help"] as
      | { summary?: unknown }
      | undefined;
    return typeof help?.summary !== "string" || help.summary.length === 0;
  });
}

describe("webhook actions config field help", () => {
  it("serves x-help in the config JSON Schema for fields that need explaining", () => {
    const cases = [
      { schema: webhookSendAction.config.schema, fields: ["url", "contentType", "authType", "bearerToken", "customHeaders", "body", "timeout", "retryOnStatus"] },
    ];
    for (const { schema, fields } of cases) {
      expect(fieldsWithoutHelp({ schema, fields })).toEqual([]);
    }
  });
});

describe("webhook.send delivery health", () => {
  function recordingAction() {
    const observed: Array<{ url: string; ok: boolean; status: number | null; secrets: unknown[] }> = [];
    const action = createWebhookSendAction({
      lookupFn: publicLookup,
      fetchImpl: stubbedFetch,
      deliveryHealth: {
        observe: async ({ url, outcome, secrets, automationId, runId }) => {
          expect(automationId).toBe("auto-1");
          expect(runId).toBe("run-1");
          observed.push({ url, ok: outcome.ok, status: outcome.status, secrets: [...secrets] });
        },
      },
    });
    return { action, observed };
  }

  it("reports every outcome: success, non-2xx, retryable status and network error", async () => {
    const { action, observed } = recordingAction();
    fetchFixture = setupFetchSequence([
      { status: 200, raw: "ok" },
      { status: 500, raw: "boom" },
      { status: 503, raw: "later" },
      { throws: new Error("ECONNREFUSED 127.0.0.1") },
    ]);
    const config = {
      ...baseConfig,
      authType: "bearer" as const,
      bearerToken: "tok",
      retryOnStatus: [503],
    };
    for (let i = 0; i < 4; i++) {
      await action.execute({ ...ctxBase, consumedArtifacts: {}, config });
    }
    expect(observed.map(({ ok, status }) => ({ ok, status }))).toEqual([
      { ok: true, status: 200 },
      { ok: false, status: 500 },
      { ok: false, status: 503 },
      { ok: false, status: null },
    ]);
    expect(observed[0]!.secrets).toContain("tok");
    expect(observed[0]!.url).toBe(baseConfig.url);
  });
});
