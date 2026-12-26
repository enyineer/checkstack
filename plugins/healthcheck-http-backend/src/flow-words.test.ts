import { describe, expect, it } from "bun:test";
import { explainRun, runToResultEnvelope } from "@checkstack/healthcheck-common";
import { flowResultContract } from "./flow-collector";
import { FLOW_FAILURE_CLASS_LABELS } from "./flow-runner";
import { describeFlowResult } from "./flow-words";

const steps = [
  { id: "log_in", name: "Log in" },
  { id: "check_out", name: "Check out" },
];

/** A flow item as releases before 1.0 stored it: keys and step ids in every text. */
const stored = {
  _collectorId: "healthcheck-http.flow",
  success: false,
  failedStep: "check_out",
  failureReason: 'Step "check_out": steps.check_out.statusCode should be 200, but was 409',
  "steps.log_in.ok": true,
  "steps.log_in.statusCode": 200,
  "steps.check_out.ok": false,
  "steps.check_out.statusCode": 409,
  "steps.gone_step.responseTimeMs": 12,
  _assertions: [
    { key: "a", field: "steps.check_out.statusCode", operator: "equals", value: "200", valueType: "number", passed: false, state: "fail", actual: "409", ruleId: "r1", message: "steps.check_out.statusCode should be 200, but was 409" },
    { key: "b", field: "success", operator: "isTrue", passed: false, state: "fail", actual: "false", ruleId: "r2", message: "success should be true" },
  ],
  _verdict: { verdict: "unhealthy", decidedBy: ["r1", "r2"], groups: [] },
};

const run = { status: "unhealthy", message: 'Check failed: steps.check_out.statusCode should be 200', metadata: { connected: true, collectors: { flow: stored } } };

function infos() {
  const words = describeFlowResult({
    steps,
    result: Object.fromEntries(Object.entries(stored).filter(([key]) => !key.startsWith("_"))),
    fields: Object.keys(stored).filter((key) => !key.startsWith("_")).map((field) => ({ field })),
  });
  return [{ entryId: "flow", label: "Multi-step request", instanceLabel: "Shop (2 steps)", ...words }];
}

/** Every string a reader can see (paths and ids address values, they are not text). */
function texts(value: unknown, key = ""): string[] {
  if (typeof value === "string") {
    return ["path", "field", "key", "id", "ruleId", "sectionId", "entryId", "itemId"].includes(key) ? [] : [value];
  }
  if (Array.isArray(value)) return value.flatMap((entry) => texts(entry, key));
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([name, entry]) => texts(entry, name));
  }
  return [];
}

// LATE-19: "steps.check_out.statusCode 409, expected 200" on the run page.
describe("a stored multi-step run in words", () => {
  it("names the step and the value, and does not count the summary rule next to it", () => {
    expect(explainRun({ run, collectors: infos() }).headline).toBe("Check out: status code 409, expected 200");
  });

  it("shows no result key and no step id in any text, also for a run of an old release", () => {
    const visible = [
      ...texts(explainRun({ run, collectors: infos() })),
      ...texts(runToResultEnvelope({ run, collectors: infos() })),
    ];
    expect(visible.length).toBeGreaterThan(5);
    for (const text of visible) {
      expect(text).not.toMatch(/steps\.\w+\./i);
      expect(text).not.toContain("check_out");
    }
  });

  it("names a step the check no longer has after its id", () => {
    const words = infos()[0]?.fields?.find((field) => field.field === "steps.gone_step.responseTimeMs");
    expect(words).toMatchObject({ part: "Gone step", label: "Response time", unit: "ms" });
  });

  it("says why, when the summary is the only rule that failed", () => {
    const alone = { ...stored, _assertions: [stored._assertions[1]], _verdict: { ...stored._verdict, decidedBy: ["r2"] } };
    const headline = explainRun({
      run: { ...run, metadata: { connected: true, collectors: { flow: alone } } },
      collectors: infos(),
    }).headline;
    expect(headline).toBe("Check out: status code should be 200, but was 409");
  });
});

// Regression (fin/4): "Failure class (failureClass): transport".
describe("why a multi-step run stopped", () => {
  it("names every kind of failure in the result contract", () => {
    const field = flowResultContract.toDto().assertable.find((entry) => entry.field === "failureClass");
    expect(field?.label).toBe("Kind of failure");
    expect(field?.enumLabels).toEqual(FLOW_FAILURE_CLASS_LABELS);
  });

  it("says the connection error in plain words", () => {
    const words = describeFlowResult({
      steps,
      result: {
        success: false,
        failureReason: 'Step "Log in": ECONNREFUSED: Unable to connect. Is the computer able to access the url?',
      },
      fields: [{ field: "failureReason" }],
    });
    expect(words.fields?.[0]?.value).toBe("Log in: connection refused");
  });
});
