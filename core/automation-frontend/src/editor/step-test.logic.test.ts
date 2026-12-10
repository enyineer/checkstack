import { describe, expect, it } from "bun:test";
import type { StepTestResult } from "@checkstack/automation-common";
import {
  describeStepTestResult,
  initialStepTestContextText,
  parseStepTestContext,
} from "./step-test.logic";

describe("step test context", () => {
  it("starts from the example scope and round-trips", () => {
    const text = initialStepTestContextText({
      exampleScope: {
        source: "last-run",
        runAt: new Date(),
        trigger: { event: "incident.created", payload: { id: 1 } },
        artifacts: { a: { k: 1 } },
      },
      event: "x",
    });
    const parsed = parseStepTestContext({ text });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.context.trigger.payload).toEqual({ id: 1 });
      expect(parsed.context.artifacts).toEqual({ a: { k: 1 } });
    }
  });

  it("falls back to the trigger event when there is no example", () => {
    const parsed = parseStepTestContext({
      text: initialStepTestContextText({ exampleScope: undefined, event: "e" }),
    });
    expect(parsed.ok && parsed.context.trigger.event).toBe("e");
  });

  it("rejects bad json and wrong shapes", () => {
    expect(parseStepTestContext({ text: "{" }).ok).toBe(false);
    expect(parseStepTestContext({ text: '{"artifacts": 5}' }).ok).toBe(false);
  });
});

const result = (over: Partial<StepTestResult>): StepTestResult => ({
  mode: "preview",
  executed: false,
  supportsDryRun: false,
  needsConfirmation: false,
  ...over,
});

describe("describeStepTestResult", () => {
  it("describes each outcome", () => {
    expect(describeStepTestResult({ result: result({}) }).title).toContain("exact inputs");
    expect(describeStepTestResult({ result: result({ mode: "dryRun", executed: true, success: true }) }).title).toBe("Dry run succeeded");
    expect(describeStepTestResult({ result: result({ mode: "execute", needsConfirmation: true }) }).tone).toBe("info");
    expect(describeStepTestResult({ result: result({ error: "boom" }) })).toMatchObject({ tone: "error", detail: "boom" });
    expect(describeStepTestResult({ result: result({ mode: "execute", executed: true, success: true }) }).title).toContain("for real");
  });

  it("shows the artifact issues a real run would fail on", () => {
    const outcome = describeStepTestResult({
      result: result({
        mode: "execute",
        executed: true,
        success: false,
        artifactError: 'Action "t.say" produced a "t.thing" artifact that its type rejects: id: expected string',
        error: "same",
      }),
    });
    expect(outcome.tone).toBe("error");
    expect(outcome.title).toContain("a real run would fail");
    expect(outcome.detail).toContain("id: expected string");
  });
});
