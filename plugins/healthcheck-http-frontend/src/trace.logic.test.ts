import { describe, expect, it } from "bun:test";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import {
  describeFlowOutcome,
  parseTrace,
  ruleSampleForStep,
  stepRunStates,
  traceVariableValues,
} from "./trace.logic";

const steps: RequestStep[] = ["login", "me", "logout"].map((id) => ({
  type: "request",
  id,
  name: id,
  method: "GET",
  url: "https://x.test/",
}));

const trace = {
  version: 1,
  steps: [
    {
      id: "login",
      name: "login",
      status: "passed",
      request: { method: "POST", url: "https://x.test/login", headers: { "content-type": "application/json" } },
      response: { statusCode: 200, statusText: "OK", headers: { "content-type": "application/json" }, body: '{"token":"abc"}', bodyBytes: 15 },
      responseTimeMs: 42,
      extracted: { token: "••••••", userId: "7" },
    },
    { id: "me", name: "me", status: "failed", failure: "statusCode equals 200 failed", response: { statusCode: 401, statusText: "Unauthorized", headers: {}, body: "no", bodyBytes: 2 }, responseTimeMs: 12 },
    { id: "logout", name: "logout", status: "skipped" },
  ],
};

describe("parseTrace", () => {
  it("reads the JSON text of the trace field", () => {
    const parsed = parseTrace({ values: { trace: JSON.stringify(trace) } });
    expect(parsed?.map((step) => step.id)).toEqual(["login", "me", "logout"]);
    expect(parsed?.[0]?.response?.statusCode).toBe(200);
  });

  it("accepts an already parsed object", () => {
    expect(parseTrace({ values: { trace } })).toHaveLength(3);
  });

  it("is undefined when there is no usable trace", () => {
    expect(parseTrace({ values: undefined })).toBeUndefined();
    expect(parseTrace({ values: {} })).toBeUndefined();
    expect(parseTrace({ values: { trace: "{" } })).toBeUndefined();
    expect(parseTrace({ values: { trace: "{}" } })).toBeUndefined();
  });
});

describe("stepRunStates", () => {
  const parsed = parseTrace({ values: { trace: JSON.stringify(trace) } });

  it("maps the trace onto the cards by step id", () => {
    const states = stepRunStates({ steps, trace: parsed, running: false });
    expect(states.get("login")).toMatchObject({ status: "passed", durationMs: 42, variableCount: 2 });
    expect(states.get("me")).toMatchObject({ status: "failed", durationMs: 12 });
    expect(states.get("logout")?.status).toBe("skipped");
  });

  it("a step the trace does not hold is not run (cut by Run up to this step)", () => {
    const states = stepRunStates({ steps, trace: parsed?.slice(0, 1), running: false });
    expect(states.get("me")?.status).toBe("notRun");
  });

  it("everything is not run before a test, and running while one runs", () => {
    expect(stepRunStates({ steps, trace: undefined, running: false }).get("login")?.status).toBe("notRun");
    expect(stepRunStates({ steps, trace: parsed, running: true }).get("login")?.status).toBe("running");
  });
});

describe("traceVariableValues", () => {
  it("keys the extracted values by step and variable", () => {
    const parsed = parseTrace({ values: { trace: JSON.stringify(trace) } });
    expect(traceVariableValues({ trace: parsed })).toEqual({ login: { token: "••••••", userId: "7" } });
    expect(traceVariableValues({ trace: undefined })).toEqual({});
  });
});

describe("ruleSampleForStep", () => {
  it("offers the fields a step assertion reads", () => {
    const parsed = parseTrace({ values: { trace: JSON.stringify(trace) } });
    expect(ruleSampleForStep({ step: parsed?.[0] })).toEqual({
      statusCode: 200,
      responseTimeMs: 42,
      ok: true,
      bodyLength: 15,
      body: '{"token":"abc"}',
      headers: { "content-type": "application/json" },
    });
    expect(ruleSampleForStep({ step: parsed?.[1] })?.ok).toBe(false);
    expect(ruleSampleForStep({ step: parsed?.[2] })).toBeUndefined();
  });
});

describe("describeFlowOutcome", () => {
  it("names the step that stopped the flow", () => {
    expect(describeFlowOutcome({ values: { failedStep: "me", failureReason: "Status 401" } })).toBe(
      "Stopped at me: Status 401",
    );
  });

  it("counts the steps that passed", () => {
    expect(describeFlowOutcome({ values: { stepsPassed: 2, stepsTotal: 2 } })).toBe("2 of 2 steps passed.");
    expect(describeFlowOutcome({ values: { stepsPassed: 1, stepsTotal: 1 } })).toBe("1 of 1 step passed.");
    expect(describeFlowOutcome({ values: undefined })).toBeUndefined();
  });
});
