import { describe, expect, it } from "bun:test";
import type { StepTestResult } from "@checkstack/automation-common";
import {
  hasOwnScriptTest,
  describeStepTestResult,
  initialStepTestContextText,
  parseStepTestContext,
  stepTestEnvelope,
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

describe("stepTestEnvelope", () => {
  const base: StepTestResult = { mode: "dryRun", executed: true, supportsDryRun: true, needsConfirmation: false };

  it("a dry run passes with what it would send and the inputs as sections", () => {
    const envelope = stepTestEnvelope({
      result: { ...base, renderedConfig: { url: "x" }, dryRun: { summary: "Would POST to x", payload: { a: 1 } } },
    });
    expect(envelope.verdict).toBe("passed");
    expect(envelope.summary).toBe("Dry run succeeded. Would POST to x");
    expect(envelope.sections.map((section) => section.label)).toEqual(["Would send", "Inputs"]);
  });

  it("a rejected artifact fails and labels the output as not recorded", () => {
    const envelope = stepTestEnvelope({
      result: { ...base, mode: "execute", artifact: { id: 1 }, artifactError: "id must be a string" },
    });
    expect(envelope.verdict).toBe("failed");
    expect(envelope.sections[0]?.label).toBe("Output (rejected, not recorded)");
  });
});

describe("hasOwnScriptTest", () => {
  // Regression: the webhook action's body is a multi-type editor
  // (x-editor-types) and that alone hid "Test this step".
  it("is false for an action whose only code-like field is a multi-type body", () => {
    const webhook = {
      properties: {
        url: { type: "string" },
        body: { type: "string", "x-editor-types": ["raw", "json", "yaml", "xml", "formdata"] },
      },
    };
    expect(hasOwnScriptTest(webhook)).toBe(false);
  });

  it("is true for a script action", () => {
    const script = {
      properties: {
        script: { type: "string", "x-editor-types": ["typescript"], "x-script-testable": true },
      },
    };
    expect(hasOwnScriptTest(script)).toBe(true);
  });

  it("is false without properties", () => {
    expect(hasOwnScriptTest({})).toBe(false);
  });
});
