import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import {
  automationDefinitionBrokenEvidence,
  automationProblemEvidence,
  automationRunFailingEvidence,
} from "./problem-evidence";

afterEach(() => cleanup());

describe("automationRunFailingEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: automationRunFailingEvidence,
      evidence: {"automationName": "Restart worker", "runId": "run-1", "error": "step 2 failed", "triggerEventId": "evt-9"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("Restart worker");
    expect(text).toContain("run-1");
    expect(text).toContain("step 2 failed");
    // A trigger event id is a plugin id: never shown.
    expect(text).not.toContain("evt-9");
    expect(text).not.toContain("Trigger");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: automationRunFailingEvidence,
      evidence: {"automationName": "Restart worker", "runId": "run-1", "error": null, "triggerEventId": null},
    });
    expect(empty).toBe(false);
    expect(text).not.toContain("Error");
    expect(text).not.toContain("Trigger");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: automationRunFailingEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});

describe("automationProblemEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: automationProblemEvidence,
      evidence: {"automationName": "Disk watch", "runId": "run-2", "facts": {"disk": "/var", "free": 3, "ok": false, "note": null}},
    });
    expect(empty).toBe(false);
    expect(text).toContain("Disk watch");
    expect(text).toContain("run-2");
    expect(text).toContain("/var");
    expect(text).toContain("3");
    expect(text).toContain("false");
    expect(text).toContain("-");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: automationProblemEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});

describe("automationDefinitionBrokenEvidence", () => {
  it("lists what is wrong in plain words", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: automationDefinitionBrokenEvidence,
      evidence: {
        automationName: "Slow checks",
        reasons: ['When 1: No field "p95LatencyMs".'],
      },
    });
    expect(empty).toBe(false);
    expect(text).toContain("Slow checks");
    expect(text).toContain('No field "p95LatencyMs"');
  });
});
