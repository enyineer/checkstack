import { describe, expect, it } from "bun:test";
import type { HttpRequest, HttpResponse, HttpTransportClient } from "./transport-client";
import { flowConfig, runFlowCheck } from "./flow-test-helpers";
import { FlowCollector } from "./flow-collector";

type Handler = (request: HttpRequest) => Partial<HttpResponse> | Error;

/** A scripted client: the handler answers each exec; every request is recorded. */
function scripted(handler: Handler) {
  const requests: HttpRequest[] = [];
  const client: HttpTransportClient = {
    exec: (request) => {
      requests.push(request);
      const answer = handler(request);
      if (answer instanceof Error) return Promise.reject(answer);
      return Promise.resolve({
        statusCode: 200,
        statusText: "OK",
        headers: {},
        body: "",
        ...answer,
      });
    },
  };
  return { client, requests };
}

const jsonResponse = (body: unknown, extra: Partial<HttpResponse> = {}): Partial<HttpResponse> => ({
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
  ...extra,
});

const loginThenMe = [
  {
    type: "request",
    id: "login",
    name: "Log in",
    method: "POST",
    url: "https://api.test/login",
    body: '{"user":"a"}',
    extract: [{ from: "jsonPath", expression: "$.token", variable: "token" }],
    assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
  },
  {
    type: "request",
    id: "me",
    name: "Me",
    url: "https://api.test/me",
    headers: [{ name: "Authorization", value: "Bearer ${{ steps.login.token }}" }],
    assertions: [{ field: "body", jsonPath: "$.name", operator: "equals", value: "alice" }],
  },
];

describe("HTTP flow: variables and result shape", () => {
  it("passes a value from one step to the next and grades per-step rules", async () => {
    const { client, requests } = scripted((request) =>
      request.url.endsWith("/login")
        ? jsonResponse({ token: "tok-123" })
        : jsonResponse({ name: "alice" }),
    );
    const outcome = await runFlowCheck({ client, config: flowConfig({ steps: loginThenMe }) });
    expect(requests[1]?.headers?.Authorization).toBe("Bearer tok-123");
    expect(outcome.error).toBeUndefined();
    expect(outcome.verdict).toBe("healthy");
    expect(outcome.result).toMatchObject({
      success: true,
      stepsPassed: 2,
      stepsTotal: 2,
      "steps.login.statusCode": 200,
      "steps.login.ok": true,
      "steps.login.skipped": false,
      "steps.me.statusCode": 200,
    });
    expect(typeof outcome.result["steps.me.responseTimeMs"]).toBe("number");
  });

  it("URL-encodes substituted values in a URL but not in a body or header", async () => {
    const { client, requests } = scripted((request) =>
      request.url.includes("/first") ? jsonResponse({ id: "a b/c?x=1&y" }) : {},
    );
    await runFlowCheck({
      client,
      config: flowConfig({
        steps: [
          {
            type: "request",
            id: "first",
            name: "First",
            url: "https://api.test/first",
            extract: [{ from: "jsonPath", expression: "$.id", variable: "id", sensitive: false }],
          },
          {
            type: "request",
            id: "second",
            name: "Second",
            method: "POST",
            url: "https://api.test/items/${{ steps.first.id }}?q=${{ steps.first.id }}",
            body: "id=${{ steps.first.id }}",
            headers: [{ name: "X-Id", value: "${{ steps.first.id }}" }],
          },
        ],
      }),
    });
    const second = requests[1];
    expect(second?.url).toBe(
      "https://api.test/items/a%20b%2Fc%3Fx%3D1%26y?q=a%20b%2Fc%3Fx%3D1%26y",
    );
    expect(second?.body).toBe("id=a b/c?x=1&y");
    expect(second?.headers?.["X-Id"]).toBe("a b/c?x=1&y");
  });

  it("treats a 401 at step 2 as a metric and a failed rule, not an error", async () => {
    const { client } = scripted((request) =>
      request.url.endsWith("/login")
        ? jsonResponse({ token: "tok-123" })
        : jsonResponse({ error: "no" }, { statusCode: 401, statusText: "Unauthorized" }),
    );
    const outcome = await runFlowCheck({ client, config: flowConfig({ steps: loginThenMe }) });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result["steps.me.statusCode"]).toBe(401);
    expect(outcome.result).toMatchObject({
      success: false,
      stepsPassed: 1,
      failedStep: "me",
      failureClass: "assertion",
    });
    expect(outcome.verdict).toBe("unhealthy");
    expect(outcome.result.failureReason).toContain('Step "Me"');
  });

  it("a failed extract skips later steps and sets failedStep, with no error", async () => {
    const { client, requests } = scripted(() => jsonResponse({ nothing: true }));
    const outcome = await runFlowCheck({ client, config: flowConfig({ steps: loginThenMe }) });
    expect(requests).toHaveLength(1);
    expect(outcome.error).toBeUndefined();
    expect(outcome.result).toMatchObject({
      success: false,
      failedStep: "login",
      failureClass: "extract",
      "steps.me.skipped": true,
    });
    expect(outcome.result["steps.me.statusCode"]).toBeUndefined();
    expect(outcome.verdict).toBe("unhealthy");
    expect(outcome.evaluation.rules.find((rule) => rule.ruleId === "me:0")).toBeUndefined();
  });

  it("a transport failure mid-flow sets error but keeps earlier steps", async () => {
    const { client } = scripted((request) =>
      request.url.endsWith("/login")
        ? jsonResponse({ token: "tok-123" })
        : new Error("connect ECONNREFUSED 10.0.0.1:443"),
    );
    const outcome = await runFlowCheck({ client, config: flowConfig({ steps: loginThenMe }) });
    expect(outcome.error).toMatchObject({ kind: "unreachable" });
    expect(JSON.stringify(outcome.error)).toContain('Step \\"me\\"');
    expect(outcome.result).toMatchObject({
      stepsPassed: 1,
      failedStep: "me",
      failureClass: "transport",
      "steps.login.statusCode": 200,
    });
  });

  it("a step with no assertions must answer 2xx or 3xx", async () => {
    const { client } = scripted(() => ({ statusCode: 500, statusText: "Err" }));
    const outcome = await runFlowCheck({
      client,
      config: flowConfig({
        steps: [{ type: "request", id: "only", name: "Only", url: "https://api.test/x" }],
      }),
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.verdict).toBe("unhealthy");
    expect(outcome.result["steps.only.statusCode"]).toBe(500);
  });

  it("a 'body must not contain' step assertion fails when the text is present", async () => {
    const steps = [
      {
        type: "request",
        id: "page",
        name: "Page",
        url: "https://api.test/",
        assertions: [{ field: "body", operator: "notContains", value: "Exception" }],
      },
    ];
    const clean = await runFlowCheck({
      client: scripted(() => ({ body: "all fine" })).client,
      config: flowConfig({ steps }),
    });
    const dirty = await runFlowCheck({
      client: scripted(() => ({ body: "java.lang.Exception" })).client,
      config: flowConfig({ steps }),
    });
    expect(clean.verdict).toBe("healthy");
    expect(dirty.verdict).toBe("unhealthy");
  });
});

describe("HTTP flow: safety rules", () => {
  it("refuses a variable that would inject a line break into a header", async () => {
    const { client, requests } = scripted((request) =>
      request.url.endsWith("/first") ? jsonResponse({ v: "x\r\nX-Evil: 1" }) : {},
    );
    const outcome = await runFlowCheck({
      client,
      config: flowConfig({
        steps: [
          {
            type: "request",
            id: "first",
            name: "First",
            url: "https://api.test/first",
            extract: [{ from: "jsonPath", expression: "$.v", variable: "v", sensitive: false }],
          },
          {
            type: "request",
            id: "second",
            name: "Second",
            url: "https://api.test/second",
            headers: [{ name: "X-Test", value: "${{ steps.first.v }}" }],
          },
        ],
      }),
    });
    expect(requests).toHaveLength(1);
    expect(outcome.result).toMatchObject({ failureClass: "config", failedStep: "second" });
    expect(outcome.error).toMatchObject({ kind: "config" });
  });

  it("rejects a header value with a line break at config time", () => {
    expect(() =>
      flowConfig({
        steps: [
          {
            type: "request",
            id: "a",
            name: "A",
            url: "https://api.test/",
            headers: [{ name: "X", value: "a\r\nb: c" }],
          },
        ],
      }),
    ).toThrow();
  });

  it("masks extracted sensitive values everywhere and registers them with the masker", async () => {
    const registered: string[] = [];
    const { client } = scripted((request) =>
      request.url.endsWith("/login")
        ? jsonResponse({ token: "super-secret-token-1" }, { headers: { "x-session": "hdr-secret-value-2", "content-type": "application/json" } })
        : jsonResponse({ echoed: "super-secret-token-1" }),
    );
    const outcome = await runFlowCheck({
      client,
      registered,
      config: flowConfig({
        steps: [
          {
            type: "request",
            id: "login",
            name: "Log in",
            url: "https://api.test/login",
            extract: [
              { from: "jsonPath", expression: "$.token", variable: "token", sensitive: true },
              { from: "header", expression: "x-session", variable: "session" },
              { from: "jsonPath", expression: "$.nothing", variable: "n", sensitive: false },
            ].slice(0, 2),
          },
          {
            type: "request",
            id: "use",
            name: "Use",
            url: "https://api.test/use?t=${{ steps.login.token }}",
            headers: [{ name: "X-Session", value: "${{ steps.login.session }}" }],
          },
        ],
      }),
    });
    expect(registered.toSorted()).toEqual(["hdr-secret-value-2", "super-secret-token-1"]);
    const trace = String(outcome.result.trace);
    expect(trace).not.toContain("super-secret-token-1");
    expect(trace).not.toContain("hdr-secret-value-2");
    expect(trace).toContain("••••••");
    expect(String(outcome.result.responses)).not.toContain("super-secret-token-1");
    // A non-sensitive extract stays visible in the trace.
    const visible = await runFlowCheck({
      client: scripted(() => jsonResponse({ id: "visible-id-9" })).client,
      config: flowConfig({
        steps: [
          {
            type: "request",
            id: "a",
            name: "A",
            url: "https://api.test/",
            extract: [{ from: "jsonPath", expression: "$.id", variable: "id" }],
          },
        ],
      }),
    });
    expect(String(visible.result.trace)).toContain("visible-id-9");
  });

  it("masks flow secrets (env) and reads them as ${{ env.NAME }}", async () => {
    const { client, requests } = scripted(() => ({}));
    const outcome = await runFlowCheck({
      client,
      secretEnv: { API_PW: "pw-very-secret" },
      config: flowConfig({
        steps: [
          {
            type: "request",
            id: "a",
            name: "A",
            method: "POST",
            url: "https://api.test/",
            body: "pw=${{ env.API_PW }}",
          },
        ],
        secretEnv: { API_PW: "${{ secrets.pw }}" },
      }),
    });
    expect(requests[0]?.body).toBe("pw=pw-very-secret");
    expect(String(outcome.result.trace)).not.toContain("pw-very-secret");
  });

  it("shares ONE timeout budget: each request gets min(step timeout, remaining)", async () => {
    let clock = 0;
    const { client, requests } = scripted(() => {
      clock += 400;
      return {};
    });
    await runFlowCheck({
      client,
      config: flowConfig({
        timeout: 1500,
        steps: [
          { type: "request", id: "a", name: "A", url: "https://api.test/a", timeout: 5000 },
          { type: "request", id: "b", name: "B", url: "https://api.test/b", timeout: 300 },
        ],
      }),
    });
    expect(requests).toHaveLength(2);
    // (Real clock here: both budgets are bounded by the 1500 ms flow budget.)
    expect(requests[0]?.timeout).toBeLessThanOrEqual(1500);
    expect(requests[1]?.timeout).toBe(300);
    expect(clock).toBe(800);
  });

  it("stops with a timeout error when the budget is spent", async () => {
    const { runFlow } = await import("./flow-runner");
    let clock = 0;
    const { client, requests } = scripted(() => ({}));
    const output = await runFlow({
      steps: [
        { type: "request", id: "a", name: "A", method: "GET", url: "https://api.test/a", delayBeforeMs: 800 },
        { type: "request", id: "b", name: "B", method: "GET", url: "https://api.test/b", delayBeforeMs: 800 },
      ],
      client,
      timeoutMs: 1000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });
    expect(requests).toHaveLength(1);
    expect(output.failureClass).toBe("timeout");
    expect(output.error?.kind).toBe("timeout");
    expect(output.flat["steps.b.skipped"]).toBe(false);
  });

  it("honors delayBeforeMs before sending", async () => {
    const { runFlow } = await import("./flow-runner");
    const slept: number[] = [];
    const { client } = scripted(() => ({}));
    await runFlow({
      steps: [
        { type: "request", id: "a", name: "A", method: "GET", url: "https://api.test/a", delayBeforeMs: 250 },
      ],
      client,
      timeoutMs: 5000,
      sleep: async (ms) => {
        slept.push(ms);
      },
    });
    expect(slept).toEqual([250]);
  });
});

describe("HTTP flow: cookies, redirects and credentials", () => {
  it("carries cookies between steps and scopes them to the host", async () => {
    const { client, requests } = scripted((request) =>
      request.url.endsWith("/login")
        ? { headers: { "set-cookie": "sid=abc; Path=/" }, setCookies: ["sid=abc; Path=/"] }
        : {},
    );
    await runFlowCheck({
      client,
      config: flowConfig({
        steps: [
          { type: "request", id: "login", name: "Login", url: "https://app.test/login" },
          { type: "request", id: "same", name: "Same", url: "https://app.test/home" },
          { type: "request", id: "other", name: "Other", url: "https://evil.test/home" },
        ],
      }),
    });
    expect(requests[1]?.headers?.Cookie).toBe("sid=abc");
    expect(requests[2]?.headers?.Cookie).toBeUndefined();
  });

  it("follows redirects hop by hop, keeping cookies set on an intermediate hop", async () => {
    const { client, requests } = scripted((request) => {
      if (request.url.endsWith("/start")) {
        return {
          statusCode: 302,
          statusText: "Found",
          headers: { location: "/landing" },
          setCookies: ["hop=1; Path=/"],
        };
      }
      return {};
    });
    const outcome = await runFlowCheck({
      client,
      config: flowConfig({
        steps: [{ type: "request", id: "a", name: "A", url: "https://app.test/start" }],
      }),
    });
    expect(requests.map((request) => request.url)).toEqual([
      "https://app.test/start",
      "https://app.test/landing",
    ]);
    expect(requests.every((request) => request.redirect === "manual")).toBe(true);
    expect(requests[1]?.headers?.Cookie).toBe("hop=1");
    expect(outcome.result["steps.a.statusCode"]).toBe(200);
  });

  it("strips Authorization and strategy auth on a cross-origin redirect, keeps them same-origin", async () => {
    const { client, requests } = scripted((request) => {
      if (request.url === "https://app.test/a") {
        return { statusCode: 302, statusText: "Found", headers: { location: "/b" } };
      }
      if (request.url === "https://app.test/b") {
        return { statusCode: 302, statusText: "Found", headers: { location: "https://other.test/c" } };
      }
      return {};
    });
    await runFlowCheck({
      client,
      config: flowConfig({
        steps: [
          {
            type: "request",
            id: "a",
            name: "A",
            url: "https://app.test/a",
            headers: [
              { name: "Authorization", value: "Bearer t" },
              { name: "X-Keep", value: "1" },
            ],
          },
        ],
      }),
    });
    expect(requests.map((request) => request.url)).toEqual([
      "https://app.test/a",
      "https://app.test/b",
      "https://other.test/c",
    ]);
    expect(requests[1]?.headers?.Authorization).toBe("Bearer t");
    expect(requests[1]?.strategyAuth).toBe(true);
    expect(requests[2]?.headers?.Authorization).toBeUndefined();
    expect(requests[2]?.headers?.["X-Keep"]).toBe("1");
    expect(requests[2]?.strategyAuth).toBe(false);
  });

  it("sends strategy auth only to the flow's own origin, even for a later step", async () => {
    const { client, requests } = scripted(() => ({}));
    await runFlowCheck({
      client,
      config: flowConfig({
        steps: [
          { type: "request", id: "a", name: "A", url: "https://app.test/a" },
          { type: "request", id: "b", name: "B", url: "https://third.test/b" },
        ],
      }),
    });
    expect(requests[0]?.strategyAuth).toBe(true);
    expect(requests[1]?.strategyAuth).toBe(false);
  });

  it("rewrites POST to GET on 302/303 and replays on 307", async () => {
    for (const [status, method, hasBody] of [
      [302, "GET", false],
      [303, "GET", false],
      [307, "POST", true],
    ] as const) {
      const { client, requests } = scripted((request) =>
        request.url.endsWith("/post")
          ? { statusCode: status, statusText: "R", headers: { location: "/next" } }
          : {},
      );
      await runFlowCheck({
        client,
        config: flowConfig({
          steps: [
            {
              type: "request",
              id: "a",
              name: "A",
              method: "POST",
              url: "https://app.test/post",
              body: "x=1",
              headers: [{ name: "Content-Type", value: "application/x-www-form-urlencoded" }],
            },
          ],
        }),
      });
      expect(requests[1]?.method).toBe(method);
      expect(requests[1]?.body !== undefined).toBe(hasBody);
    }
  });

  it("fails a redirect loop as a transport error", async () => {
    const { client } = scripted(() => ({
      statusCode: 302,
      statusText: "Found",
      headers: { location: "/loop" },
    }));
    const outcome = await runFlowCheck({
      client,
      config: flowConfig({
        steps: [{ type: "request", id: "a", name: "A", url: "https://app.test/loop" }],
      }),
    });
    expect(outcome.error?.kind).toBe("unreachable");
    expect(outcome.result.failureClass).toBe("transport");
  });
});

describe("HTTP flow: collector contract", () => {
  const collector = new FlowCollector();
  const config = flowConfig({ steps: loginThenMe });

  it("compiles the per-step rules and a flow-level rule", () => {
    const rules = collector.compileAssertions({ config, result: {} }) as Array<{
      id: string;
      field: string;
    }>;
    expect(rules.map((rule) => rule.id)).toEqual(["login:0", "me:0", "flow:success"]);
    expect(rules[1]?.field).toBe("responses");
    const afterStop = collector.compileAssertions({
      config,
      result: { "steps.me.skipped": true },
    }) as Array<{ id: string }>;
    expect(afterStop.map((rule) => rule.id)).toEqual(["login:0", "flow:success"]);
  });

  it("limitToStep keeps the steps through the named one", () => {
    expect(collector.limitToStep({ config, stepId: "login" }).steps.map((step) => step.id)).toEqual([
      "login",
    ]);
    expect(collector.limitToStep({ config, stepId: "nope" }).steps).toHaveLength(2);
  });

  it("describes an instance by its first request", () => {
    expect(collector.describeInstance({ config, result: undefined })).toBe(
      "POST https://api.test/login (2 steps)",
    );
  });

  it("labels the flattened fields in failure messages", () => {
    expect(collector.resultContract.describeField("steps.login.statusCode")).toEqual({
      label: 'Step "login" status code',
    });
    expect(collector.resultContract.describeField("success")?.label).toBe("Flow completed");
  });

  it("rejects an env reference that is not in the flow's secrets", () => {
    expect(() =>
      flowConfig({
        steps: [
          { type: "request", id: "a", name: "A", url: "https://x.test/${{ env.MISSING }}" },
        ],
      }),
    ).toThrow();
  });

  it("rejects a forward reference and a duplicate step id", () => {
    expect(() =>
      flowConfig({
        steps: [
          { type: "request", id: "a", name: "A", url: "https://x.test/${{ steps.b.v }}" },
          { type: "request", id: "b", name: "B", url: "https://x.test/" },
        ],
      }),
    ).toThrow();
    expect(() =>
      flowConfig({
        steps: [
          { type: "request", id: "a", name: "A", url: "https://x.test/" },
          { type: "request", id: "a", name: "A2", url: "https://x.test/" },
        ],
      }),
    ).toThrow();
  });
});

describe("HTTP flow: failure messages and masking of assertion values", () => {
  it("labels a failed body, JSONPath or header assertion with the step, not the compiled path", async () => {
    const steps = [
      {
        type: "request",
        id: "me",
        name: "Who am I",
        url: "https://api.test/me",
        assertions: [
          { field: "body", jsonPath: "$.name", operator: "equals", value: "alice" },
          { field: "headers", jsonPath: '$["x-env"]', operator: "equals", value: "prod" },
          { field: "body", operator: "contains", value: "zzz" },
        ],
      },
    ];
    const outcome = await runFlowCheck({
      client: scripted(() => ({ body: '{"name":"bob"}', headers: { "x-env": "dev" } })).client,
      config: flowConfig({ steps }),
    });
    const text = outcome.evaluation.rules.map((rule) => rule.message ?? "").join("\n");
    expect(text).toContain('Step "me" body $.name');
    expect(text).toContain('Step "me" header x-env');
    expect(text).toContain('Step "me" body should');
    expect(text).not.toContain('["json"]');
    expect(text).not.toContain('["headers"]');
  });

  it("a sensitive extracted value never reaches a failing assertion's actual, even without a masker (satellite)", async () => {
    const secret = "sat-secret-token-77";
    const config = flowConfig({
      steps: [
        {
          type: "request",
          id: "login",
          name: "Log in",
          url: "https://api.test/login",
          extract: [{ from: "jsonPath", expression: "$.token", variable: "token" }],
          assertions: [
            { field: "body", jsonPath: "$.token", operator: "equals", value: "other" },
            { field: "body", operator: "notContains", value: "token" },
          ],
        },
      ],
    });
    const collector = new FlowCollector();
    // A satellite passes no registerSecretValue: the output must already be masked.
    const bare = await collector.execute({
      config,
      client: scripted(() => jsonResponse({ token: secret })).client,
      pluginId: "healthcheck-http",
    });
    const graded = await runFlowCheck({
      client: scripted(() => jsonResponse({ token: secret })).client,
      config,
    });
    expect(graded.verdict).toBe("unhealthy");
    expect(JSON.stringify(bare.result)).not.toContain(secret);
    expect(JSON.stringify(graded.evaluation)).not.toContain(secret);
  });
});

describe("regex extract", () => {
  const extractWith = async ({ expression, body }: { expression: string; body: string }) => {
    const { client } = scripted(() => jsonResponse({ id: body }));
    const { result } = await runFlowCheck({
      client,
      config: flowConfig({
        steps: [
          {
            type: "request",
            id: "a",
            name: "A",
            url: "https://api.test/a",
            extract: [{ from: "regex", expression, variable: "v", sensitive: false }],
          },
        ],
      }),
    });
    return String(result.trace);
  };

  it("reads the first capture group", async () => {
    expect(await extractWith({ expression: 'id":"(\\w+)-', body: "abc-1" })).toContain('"abc"');
  });

  it("answers at once on a body made to be slow, and says when it cannot run", async () => {
    const started = performance.now();
    const body = "error code id ".repeat(4500);
    expect(await extractWith({ expression: "error.*code.*id.*timeout", body })).toContain("did not match");
    expect(await extractWith({ expression: "(.{0,400}){9}#", body })).toContain("cannot run");
    expect(performance.now() - started).toBeLessThan(4000);
  });
});

describe("rules on values that are masked", () => {
  const loginSteps = ({ operator, value }: { operator: string; value: string }) => [
    {
      type: "request",
      id: "login",
      name: "Log in",
      url: "https://api.test/login",
      extract: [{ from: "jsonPath", expression: "$.access_token", variable: "access_token" }],
      assertions: [{ field: "body", jsonPath: "$.access_token", operator, value }],
    },
  ];
  const run = (steps: unknown[]) =>
    runFlowCheck({
      client: scripted(() => jsonResponse({ access_token: "eyJhbGciOi.secret" })).client,
      config: flowConfig({ steps }),
    });

  it("grades them on the received value and still hides it", async () => {
    const passing = await run(loginSteps({ operator: "startsWith", value: "eyJ" }));
    expect(passing.result.success).toBe(true);
    expect(passing.verdict).toBe("healthy");
    expect(passing.evaluation.rules[0]).toMatchObject({ state: "pass", actual: "****" });
    expect(JSON.stringify(passing.result)).not.toContain("eyJhbGciOi");
  });

  it("a rule the mask would satisfy still fails", async () => {
    const failing = await run(loginSteps({ operator: "notContains", value: "eyJ" }));
    expect(failing.verdict).toBe("unhealthy");
    expect(failing.evaluation.rules[0]?.state).toBe("fail");
    expect(failing.evaluation.rules[0]?.message).toContain("its value is hidden");
    expect(JSON.stringify(failing.evaluation)).not.toContain("eyJhbGciOi");
  });

  it("a rule edited after the run is not graded with the old rule's state", async () => {
    const { result } = await run(loginSteps({ operator: "startsWith", value: "eyJ" }));
    const edited = flowConfig({ steps: loginSteps({ operator: "equals", value: "other" }) });
    expect(new FlowCollector().settledRuleStates({ config: edited, result })).toEqual({});
  });

  it("ignores unreadable states", () => {
    const config = flowConfig({ steps: loginSteps({ operator: "exists", value: "" }) });
    const collector = new FlowCollector();
    expect(collector.settledRuleStates({ config, result: { ruleStates: "{" } })).toEqual({});
    expect(collector.settledRuleStates({ config, result: { ruleStates: '{"a":"maybe"}' } })).toEqual({});
    expect(collector.settledRuleStates({ config, result: {} })).toEqual({});
  });
});

describe("secrets in a URL", () => {
  it("masks every encoding this check gives them, in the trace, the errors and the run's masker", async () => {
    const secret = "p@ss/it's \"word\"+1";
    const registered: string[] = [];
    const steps = [
      {
        type: "request",
        id: "a",
        name: "A",
        method: "POST",
        url: "https://api.test/x?key=${{ env.API_KEY }}",
        body: "k=${{ env.API_KEY }}",
      },
    ];
    const secretEnv = { API_KEY: "${{ secrets.key }}" };
    const ok = await runFlowCheck({
      client: scripted((request) => ({ body: `asked ${request.url}` })).client,
      config: flowConfig({ steps, secretEnv }),
      secretEnv: { API_KEY: secret },
      registered,
    });
    const broken = await runFlowCheck({
      client: scripted((request) => new Error(`cannot reach ${new URL(request.url).href}`)).client,
      config: flowConfig({ steps, secretEnv }),
      secretEnv: { API_KEY: secret },
    });
    const text = JSON.stringify([ok.result, broken.result, broken.error]);
    expect(text).toContain("key=****");
    expect(text).not.toContain("p%40ss");
    expect(text).not.toContain("p@ss");
    expect(registered).toContain(encodeURIComponent(secret));
  });
});

describe("a step whose body is too large", () => {
  const client: HttpTransportClient = {
    exec: async () => ({
      statusCode: 200,
      statusText: "OK",
      headers: {},
      body: "start of a very long page",
      bodyBytes: 50 * 1024 * 1024,
      bodyTruncated: true,
    }),
  };
  const run = (value: string) =>
    runFlowCheck({
      client,
      config: flowConfig({
        steps: [
          {
            type: "request",
            id: "page",
            name: "Page",
            method: "GET",
            url: "https://example.com/",
            assertions: [{ field: "body", operator: "contains", value }],
          },
        ],
      }),
    });

  it("keeps the status and marks the rule as checked on the start only", async () => {
    const passed = await run("start of");
    expect(passed.error).toBeUndefined();
    expect(passed.verdict).toBe("healthy");
    expect(passed.result["steps.page.statusCode"]).toBe(200);
    expect(passed.result["steps.page.bodyTruncated"]).toBe(true);

    const failed = await run("end of the page");
    expect(failed.error).toBeUndefined();
    expect(failed.result.failureReason).toContain("only its start was checked");
  });
});
