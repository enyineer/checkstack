import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  describeItInProcess,
  startTestHttpServer,
  type TestHttpServer,
} from "@checkstack/test-utils-backend";
import { HttpHealthCheckStrategy } from "./strategy";
import { flowConfig, runFlowCheck } from "./flow-test-helpers";

// Real sockets end to end: the REAL strategy (SSRF guard, guarded fetch, body
// reader), the REAL flow collector and the stock assertion evaluator against an
// in-process server that behaves like a small API: log in, get a token, call an
// authorized endpoint. Rule under test: only a transport failure is an error; a
// 401 is a metric and a failed rule.

const strategy = new HttpHealthCheckStrategy();

async function runFlow({
  steps,
  timeout,
}: {
  steps: unknown[];
  timeout?: number;
}) {
  const connected = await strategy.createClient({
    config: { timeout: 5000 } as Parameters<typeof strategy.createClient>[0]["config"],
  });
  try {
    return await runFlowCheck({
      client: connected.client,
      config: flowConfig({ steps, ...(timeout ? { timeout } : {}) }),
    });
  } finally {
    await connected.close();
  }
}

describeItInProcess("HTTP flow (real sockets): login -> token -> authorized call", () => {
  let server: TestHttpServer;

  beforeAll(() => {
    server = startTestHttpServer({
      handler: async (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === "/login" && request.method === "POST") {
          const body = (await request.json()) as { user?: string; password?: string };
          if (body.password !== "hunter2") {
            return Response.json({ error: "bad credentials" }, { status: 401 });
          }
          return Response.json(
            { token: "tok-9f8e7d6c", user: { id: 42, name: body.user } },
            { headers: { "set-cookie": "session=s3ss10n; Path=/; HttpOnly" } },
          );
        }
        if (pathname === "/me") {
          const auth = request.headers.get("authorization");
          if (auth !== "Bearer tok-9f8e7d6c") {
            return Response.json({ error: "unauthorized" }, { status: 401 });
          }
          const sessionOk = request.headers.get("cookie")?.includes("session=s3ss10n") === true;
          return Response.json({ id: 42, name: "alice", sessionOk });
        }
        if (pathname === "/items/42") return Response.json({ items: [1, 2, 3] });
        return new Response("not found", { status: 404 });
      },
    });
  });

  afterAll(async () => {
    await server.stop();
  });

  const loginStep = (password: string) => ({
    type: "request",
    id: "login",
    name: "Log in",
    method: "POST",
    url: `${server.url}/login`,
    headers: [{ name: "Content-Type", value: "application/json" }],
    body: JSON.stringify({ user: "alice", password }),
    extract: [
      { from: "jsonPath", expression: "$.token", variable: "token" },
      { from: "jsonPath", expression: "$.user.id", variable: "user_id", sensitive: false },
    ],
    assertions: [
      { field: "statusCode", operator: "equals", value: 200 },
      { field: "responseTimeMs", operator: "lessThan", value: 2000 },
    ],
  });

  const meStep = () => ({
    type: "request",
    id: "me",
    name: "Who am I",
    url: `${server.url}/me`,
    headers: [{ name: "Authorization", value: "Bearer ${{ steps.login.token }}" }],
    assertions: [
      { field: "statusCode", operator: "equals", value: 200 },
      { field: "body", jsonPath: "$.name", operator: "equals", value: "alice" },
      { field: "body", jsonPath: "$.sessionOk", operator: "isTrue" },
      { field: "headers", jsonPath: '$["content-type"]', operator: "contains", value: "json" },
    ],
  });

  const itemsStep = () => ({
    type: "request",
    id: "items",
    name: "Items",
    url: `${server.url}/items/\${{ steps.login.user_id }}`,
    assertions: [{ field: "body", jsonPath: "$.items", operator: "lengthEquals", value: 3 }],
  });

  it("passes end to end with the token, the cookie and the extracted id", async () => {
    const outcome = await runFlow({ steps: [loginStep("hunter2"), meStep(), itemsStep()] });
    expect(outcome.error).toBeUndefined();
    expect(outcome.summary).toBeUndefined();
    expect(outcome.verdict).toBe("healthy");
    expect(outcome.result).toMatchObject({
      success: true,
      stepsPassed: 3,
      stepsTotal: 3,
      "steps.login.statusCode": 200,
      "steps.me.statusCode": 200,
      "steps.items.statusCode": 200,
    });
    const me = server.requests.find((request) => request.path === "/me");
    expect(me?.headers.authorization).toBe("Bearer tok-9f8e7d6c");
    expect(me?.headers.cookie).toContain("session=s3ss10n");
    // The token never reaches the stored trace; the visible extract does.
    const trace = String(outcome.result.trace);
    expect(trace).not.toContain("tok-9f8e7d6c");
    expect(trace).toContain('"user_id":"42"');
  });

  it("wrong password: step 1 is a 401 metric and a failed rule; later steps are skipped", async () => {
    server.clear();
    const outcome = await runFlow({ steps: [loginStep("nope"), meStep(), itemsStep()] });
    expect(outcome.error).toBeUndefined();
    expect(outcome.verdict).toBe("unhealthy");
    expect(outcome.result).toMatchObject({
      success: false,
      "steps.login.statusCode": 401,
      "steps.me.skipped": true,
      "steps.items.skipped": true,
      failedStep: "login",
    });
    expect(server.requests).toHaveLength(1);
  });

  it("an unreachable server is a transport failure with the earlier step kept", async () => {
    const outcome = await runFlow({
      steps: [
        loginStep("hunter2"),
        {
          type: "request",
          id: "down",
          name: "Down",
          url: "http://127.0.0.1:1/never",
          timeout: 1000,
        },
      ],
    });
    expect(outcome.error).toBeDefined();
    expect(outcome.result).toMatchObject({
      failureClass: "transport",
      failedStep: "down",
      "steps.login.statusCode": 200,
      stepsPassed: 1,
    });
  });
});
