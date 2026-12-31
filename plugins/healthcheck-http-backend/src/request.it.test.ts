import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import {
  describeItInProcess,
  freePort,
  runProbe,
  selfSignedTls,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import { RequestCollector } from "./request-collector";
import { HttpHealthCheckStrategy } from "./strategy";

// Real sockets end to end: the REAL strategy (SSRF guard, guarded redirect
// follower, body reader) and the REAL request collector against an in-process
// server. The contract under test is `.claude/rules/healthcheck-collectors.md`:
// only a transport failure is an error; every received status is a metric.

const strategy = new HttpHealthCheckStrategy();
const collector = new RequestCollector();

function probe({
  url,
  collectorConfig = {},
  strategyConfig = {},
  rules,
}: {
  url: string;
  collectorConfig?: Record<string, unknown>;
  strategyConfig?: Record<string, unknown>;
  rules?: unknown;
}) {
  return runProbe({
    strategy,
    strategyConfig: { timeout: 5000, ...strategyConfig },
    collector,
    collectorConfig: { url, timeout: 5000, ...collectorConfig },
    rules,
  });
}

describeItInProcess("HTTP strategy + request collector (real sockets)", () => {
  let server: TestHttpServer;

  beforeAll(() => {
    server = startTestHttpServer({
      handler: (request) => {
        const { pathname } = new URL(request.url);
        switch (pathname) {
          case "/json": {
            return Response.json(
              { status: "ok", nested: { count: 7 }, items: [1, 2, 3] },
              { headers: { "x-build": "abc123" } },
            );
          }
          case "/missing": {
            return new Response("nope", { status: 404 });
          }
          case "/boom": {
            return new Response("kaput", { status: 500 });
          }
          case "/redirect": {
            return new Response(undefined, {
              status: 302,
              headers: { location: "/json" },
            });
          }
          case "/hang": {
            return new Promise<Response>(() => {});
          }
          default: {
            return new Response("ok");
          }
        }
      },
    });
  });

  afterEach(() => {
    server.clear();
  });

  afterAll(async () => {
    await server.stop();
  });

  it("200 JSON: exposes statusCode, body, headers and success", async () => {
    const outcome = await probe({ url: `${server.url}/json` });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.statusCode).toBe(200);
    expect(outcome.result?.success).toBe(true);
    expect(JSON.parse(outcome.result?.body ?? "{}")).toEqual({
      status: "ok",
      nested: { count: 7 },
      items: [1, 2, 3],
    });
    expect(outcome.result?.headers?.["x-build"]).toBe("abc123");
    expect(outcome.result?.responseTimeMs).toBeGreaterThanOrEqual(0);
    expect(outcome.result?.bodyLength).toBeGreaterThan(0);
  });

  it("JSONPath and header assertions read the real response", async () => {
    const passing = await probe({
      url: `${server.url}/json`,
      rules: [
        { field: "statusCode", operator: "equals", value: 200 },
        { field: "body", jsonPath: "$.nested.count", operator: "equals", value: 7 },
        { field: "headers", jsonPath: '$["x-build"]', operator: "equals", value: "abc123" },
      ],
    });
    expect(passing.verdict).toBe("healthy");

    const failing = await probe({
      url: `${server.url}/json`,
      rules: [{ field: "body", jsonPath: "$.status", operator: "equals", value: "down" }],
    });
    expect(failing.verdict).not.toBe("healthy");
    expect(failing.transportFailure).toBeUndefined();
  });

  it("HTTP 404 is a successful collection exposing statusCode", async () => {
    const outcome = await probe({
      url: `${server.url}/missing`,
      rules: [{ field: "statusCode", operator: "equals", value: 404 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.statusCode).toBe(404);
    expect(outcome.result?.success).toBe(false);
    expect(outcome.verdict).toBe("healthy");
  });

  it("HTTP 500 is a successful collection exposing statusCode", async () => {
    const outcome = await probe({
      url: `${server.url}/boom`,
      rules: [{ field: "statusCode", operator: "equals", value: 500 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.statusCode).toBe(500);
    expect(outcome.result?.body).toBe("kaput");
    expect(outcome.verdict).toBe("healthy");
  });

  it("a 500 fails a default-style 'statusCode < 400' assertion, not the collector", async () => {
    const outcome = await probe({
      url: `${server.url}/boom`,
      rules: [{ field: "statusCode", operator: "lessThan", value: 400 }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.verdict).not.toBe("healthy");
  });

  it("follows a redirect to the final response (no toggle exists)", async () => {
    const outcome = await probe({ url: `${server.url}/redirect` });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.statusCode).toBe(200);
    expect(server.requests.map((request) => request.path)).toEqual([
      "/redirect",
      "/json",
    ]);
  });

  it("sends the configured method, headers and body", async () => {
    const outcome = await probe({
      url: `${server.url}/echo`,
      collectorConfig: {
        method: "POST",
        headers: [
          { name: "x-custom", value: "custom-value" },
          { name: "content-type", value: "application/json" },
        ],
        body: JSON.stringify({ hello: "world" }),
      },
    });
    expect(outcome.transportFailure).toBeUndefined();
    const received = server.requests.at(-1);
    expect(received?.method).toBe("POST");
    expect(received?.path).toBe("/echo");
    expect(received?.headers["x-custom"]).toBe("custom-value");
    expect(received?.json).toEqual({ hello: "world" });
  });

  it("emits a W3C traceparent whose trace id is reported on the result", async () => {
    const outcome = await probe({ url: `${server.url}/json` });
    const traceparent = server.requests.at(-1)?.headers["traceparent"];
    expect(traceparent).toMatch(/^00-[\da-f]{32}-[\da-f]{16}-01$/);
    expect(traceparent?.split("-")[1]).toBe(outcome.result?.traceId ?? "");
  });

  it("sends Basic authentication from the strategy config", async () => {
    await probe({
      url: `${server.url}/json`,
      strategyConfig: {
        authType: "basic",
        authUsername: "alice",
        authPassword: "s3cret",
      },
    });
    expect(server.requests.at(-1)?.headers["authorization"]).toBe(
      `Basic ${Buffer.from("alice:s3cret").toString("base64")}`,
    );
  });

  it("sends a Bearer token from the strategy config", async () => {
    await probe({
      url: `${server.url}/json`,
      strategyConfig: { authType: "token", authToken: "tok-123" },
    });
    expect(server.requests.at(-1)?.headers["authorization"]).toBe("Bearer tok-123");
  });

  it("a server that never answers is a transport failure (timeout)", async () => {
    const outcome = await probe({
      url: `${server.url}/hang`,
      collectorConfig: { timeout: 300 },
    });
    expect(outcome.transportFailure).toMatch(/timed out/i);
    expect(outcome.verdict).toBe("unhealthy");
  });

  it("a closed port is a transport failure (connection refused)", async () => {
    const port = await freePort();
    const outcome = await probe({ url: `http://127.0.0.1:${port}/` });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.verdict).toBe("unhealthy");
    expect(outcome.result).toBeUndefined();
  });
});

describeItInProcess("HTTP strategy over TLS (real sockets)", () => {
  const tls = selfSignedTls({ commonName: "localhost", hosts: ["localhost", "127.0.0.1"] });
  let server: TestHttpServer;

  beforeAll(() => {
    server = startTestHttpServer({ tls });
  });

  afterAll(async () => {
    await server.stop();
  });

  it("a self-signed certificate is a transport (TLS) failure: the strategy has no trust or verify-off option", async () => {
    const outcome = await runProbe({
      strategy,
      strategyConfig: { timeout: 5000 },
      collector,
      collectorConfig: { url: `${server.url}/`, timeout: 5000 },
    });
    expect(outcome.transportFailure).toBeTruthy();
    expect(outcome.verdict).toBe("unhealthy");
    expect(server.requests).toHaveLength(0);
  });
});
