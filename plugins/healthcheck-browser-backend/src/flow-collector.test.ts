import { describe, expect, it } from "bun:test";
import { auditConfigBounds } from "@checkstack/backend-api";
import { evaluateAssertionSet, normalizeAssertionSet, toJsonSchema } from "@checkstack/common";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import {
  BrowserFlowCollector,
  browserFlowResultContract,
  envNamesUsedBy,
  type BrowserFlowConfig,
} from "./flow-collector";
import { BrowserUnavailableError, type BrowserRunOutcome } from "./execute";
import type { BrowserTransportClient } from "./transport-client";
import { BrowserCapacityError } from "./semaphore";
import { failingFinal, passingFinal } from "./testing/fakes";

const steps: BrowserStep[] = [
  { id: "open", type: "goto", url: "https://example.test/login" },
  {
    id: "pw",
    type: "fill",
    target: { label: "Password" },
    value: "${{ env.APP_PASSWORD }}",
    sensitive: true,
  },
  { id: "done", type: "check", target: { text: "Welcome" }, matcher: "toBeVisible" },
];

const config: BrowserFlowConfig = {
  version: 1,
  steps,
  secretEnv: { APP_PASSWORD: "${{ secrets.login_password }}" },
};

function clientReturning(outcome: Partial<BrowserRunOutcome> & Pick<BrowserRunOutcome, "final">) {
  const calls: Array<Parameters<BrowserTransportClient["exec"]>[0]> = [];
  const client: BrowserTransportClient = {
    exec: async (request) => {
      calls.push(request);
      return { retriesUsed: 0, queuedMs: 0, durationMs: 42, ...outcome };
    },
  };
  return { client, calls };
}

function execute({
  client,
  secretEnv = { APP_PASSWORD: "s3cret-value" },
  override = config,
}: {
  client: BrowserTransportClient;
  secretEnv?: Record<string, string>;
  override?: BrowserFlowConfig;
}) {
  return new BrowserFlowCollector().execute({
    config: override,
    client,
    pluginId: "healthcheck-browser",
    secretEnv,
  });
}

function verdictOf(result: Record<string, unknown>, rules: Parameters<typeof normalizeAssertionSet>[0]) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

describe("BrowserFlowCollector config", () => {
  it("is described and bounded (the registration audit)", () => {
    expect(auditConfigBounds({ schema: new BrowserFlowCollector().config.schema })).toEqual([]);
  });

  it("declares the steps with the browserSteps field kind (x-field-kind, not x-editor-kind)", () => {
    const json = toJsonSchema(new BrowserFlowCollector().config.schema) as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(json.properties.steps?.["x-field-kind"]).toBe("healthcheck-browser.steps");
    expect(json.properties.steps?.["x-editor-kind"]).toBeUndefined();
  });

  it("lists the env names the steps reference", () => {
    expect(envNamesUsedBy({ steps })).toEqual(["APP_PASSWORD"]);
  });

  it("validateConfig names a secret a step uses but the check does not list", async () => {
    const issues = await new BrowserFlowCollector().validateConfig({
      config: { ...config, secretEnv: {} },
      strategyConfig: {},
    });
    expect(issues).toEqual([
      expect.objectContaining({ path: ["secretEnv"], message: expect.stringContaining("APP_PASSWORD") }),
    ]);
    expect(await new BrowserFlowCollector().validateConfig({ config, strategyConfig: {} })).toEqual([]);
  });

  it("validateConfig refuses a pattern that can backtrack catastrophically", async () => {
    const issues = await new BrowserFlowCollector().validateConfig({
      config: {
        version: 1,
        steps: [{ id: "u", type: "check", matcher: "toHaveURL", expected: { regex: "(a+)+$" } }],
      },
      strategyConfig: {},
    });
    expect(issues[0]?.path).toEqual(["steps", 0, "expected"]);
  });
});

describe("BrowserFlowCollector execute", () => {
  it("maps a passing run to metrics, delivering the secret by name", async () => {
    const { client, calls } = clientReturning({ final: { ...passingFinal({ steps }), vitals: { lcpMs: 800, cls: 0.01, ttfbMs: 90 } } });
    const { result, error } = await execute({ client });
    expect(error).toBeUndefined();
    expect(result).toMatchObject({
      passed: true,
      stepsPassed: 3,
      stepsTotal: 3,
      retriesUsed: 0,
      lcpMs: 800,
      cls: 0.01,
      ttfbMs: 90,
      totalMs: 42,
    });
    expect(calls[0]?.secrets).toEqual({ APP_PASSWORD: "s3cret-value" });
    expect(verdictOf(result, [{ field: "passed", operator: "isTrue" }])).toBe("healthy");
  });

  it("regression: a missing element is a completed run with failedStep, never an error", async () => {
    const { client } = clientReturning({
      final: failingFinal({ steps, failedId: "pw", failureClass: "locator_not_found" }),
    });
    const { result, error } = await execute({ client });
    expect(error).toBeUndefined();
    expect(result).toMatchObject({ passed: false, failedStep: "pw", failureClass: "locator_not_found", stepsPassed: 1 });
    expect(verdictOf(result, [{ field: "passed", operator: "isTrue" }])).toBe("unhealthy");
    expect(
      verdictOf(result, [{ field: "failureClass", operator: "equals", value: "locator_not_found" }]),
    ).toBe("healthy");
  });

  it("regression: a failed check is a metric too", async () => {
    const { client } = clientReturning({ final: failingFinal({ steps, failedId: "done" }) });
    const { error, result } = await execute({ client });
    expect(error).toBeUndefined();
    expect(result.failureClass).toBe("assertion");
  });

  it("a transport failure (the page could not load) sets error", async () => {
    const { client } = clientReturning({
      final: failingFinal({
        steps,
        failedId: "open",
        failureClass: "navigation_timeout",
        transportFailure: true,
        message: "The page did not load within 1000 ms.",
      }),
    });
    const { error } = await execute({ client });
    expect(error).toMatchObject({ message: "The page did not load within 1000 ms.", kind: "timeout" });
  });

  it("an unavailable browser is an error with the reason, a busy node a capacity error", async () => {
    const unavailable: BrowserTransportClient = {
      exec: async () => {
        throw new BrowserUnavailableError("Browser unavailable: no browser");
      },
    };
    const first = await execute({ client: unavailable });
    expect(first.error).toMatchObject({ message: "Browser unavailable: no browser", kind: "config" });
    expect(first.result.passed).toBe(false);

    const busy: BrowserTransportClient = {
      exec: async () => {
        throw new BrowserCapacityError(2, 30_000);
      },
    };
    expect((await execute({ client: busy })).error).toMatchObject({ kind: "aborted" });
  });

  it("masks the secret in every text field of the result", async () => {
    const leaked = "typed s3cret-value here";
    const { client } = clientReturning({
      final: {
        ...failingFinal({ steps, failedId: "done", message: leaked }),
        finalUrl: "https://example.test/?pw=s3cret-value",
        finalTitle: leaked,
      },
    });
    const { result } = await execute({ client });
    expect(JSON.stringify(result)).not.toContain("s3cret-value");
  });

  it("fails clearly (a configuration error) when a referenced secret was not delivered", async () => {
    const { client, calls } = clientReturning({ final: passingFinal({ steps }) });
    const { error, result } = await execute({ client, secretEnv: {} });
    expect(calls).toHaveLength(0);
    expect(String(typeof error === "string" ? error : error?.message)).toContain("Configuration");
    expect(result.passed).toBe(false);
  });

  it("renders environment templates in step strings before the run", async () => {
    const { client, calls } = clientReturning({ final: passingFinal({ steps }) });
    await new BrowserFlowCollector().execute({
      config: {
        version: 1,
        steps: [{ id: "open", type: "goto", url: "{{ environment.baseUrl }}/x" }],
      },
      client,
      pluginId: "healthcheck-browser",
      runContext: {
        check: { id: "c", name: "n", intervalSeconds: 60 },
        system: { id: "s", name: "S" },
        environment: { id: "e", name: "prod", fields: { baseUrl: "https://prod.test" } },
      },
    });
    expect(calls[0]?.steps[0]).toMatchObject({ url: "https://prod.test/x" });
  });

  it("emits screenshots as a capturable image list and the step trace as JSON", async () => {
    const final = {
      ...failingFinal({ steps, failedId: "done" }),
      screenshots: [
        { stepId: "done", mimeType: "image/jpeg" as const, base64: "AAAA", byteLength: 3, width: 10, height: 10, maskedElements: 0 },
      ],
    };
    const { client } = clientReturning({ final });
    const { result } = await execute({ client });
    expect(JSON.parse(result.screenshots ?? "[]")).toEqual([
      expect.objectContaining({ label: expect.stringContaining("3."), mimeType: "image/jpeg" }),
    ]);
    const trace = JSON.parse(result.stepTrace ?? "[]") as Array<{ id: string; status: string }>;
    expect(trace.map((entry) => entry.id)).toEqual(["open", "pw", "done"]);
  });

  it("keeps a placeholder entry, in flow order, for a step whose screenshot was omitted", async () => {
    const base = passingFinal({ steps });
    const final = {
      ...base,
      steps: base.steps.map((step, index) =>
        index === 1
          ? { ...step, screenshotOmitted: { reason: "too-large" as const, message: "larger than the 180 KB limit" } }
          : { ...step, screenshot: index === 0 ? 0 : 1 },
      ),
      screenshots: [
        { stepId: "open", mimeType: "image/jpeg" as const, base64: "AAAA", byteLength: 3, width: 10, height: 10, maskedElements: 0 },
        { stepId: "done", mimeType: "image/jpeg" as const, base64: "BBBB", byteLength: 3, width: 10, height: 10, maskedElements: 0 },
      ],
    };
    const { client } = clientReturning({ final });
    const { result } = await execute({ client });
    const entries = JSON.parse(result.screenshots ?? "[]") as Array<Record<string, unknown>>;
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ base64: "AAAA" });
    expect(entries[1]).toEqual({
      label: expect.stringContaining("2."),
      omitted: { reason: "too-large", message: "larger than the 180 KB limit" },
    });
    expect(entries[2]).toMatchObject({ base64: "BBBB" });
  });

  it("emits the screenshots list even when EVERY screenshot was omitted", async () => {
    const base = passingFinal({ steps });
    const final = {
      ...base,
      steps: base.steps.map((step) => ({
        ...step,
        screenshotOmitted: { reason: "capture-failed" as const, message: "the page was navigating" },
      })),
      screenshots: [],
    };
    const { client } = clientReturning({ final });
    const { result } = await execute({ client });
    const entries = JSON.parse(result.screenshots ?? "[]") as Array<Record<string, unknown>>;
    expect(entries).toHaveLength(base.steps.length);
    expect(entries.every((entry) => "omitted" in entry)).toBe(true);
  });

  it("the contract defaults to passed is true and declares every metric the plan names", () => {
    const fields = browserFlowResultContract.toDto().assertable.map((entry) => entry.field);
    for (const name of [
      "totalMs", "stepsPassed", "failedStep", "failureClass", "retriesUsed",
      "locatorFallbacksUsed", "consoleErrors", "failedRequests", "lcpMs", "cls", "ttfbMs",
    ]) {
      expect(fields).toContain(name);
    }
    expect(browserFlowResultContract.defaults).toBeDefined();
  });
});
