import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { queueLagEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("queueLagEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: queueLagEvidence,
      evidence: {"pending": 1500, "lagSeverity": "critical", "warningThreshold": 500, "criticalThreshold": 1000},
    });
    expect(empty).toBe(false);
    expect(text).toContain("1500");
    expect(text).toContain("critical");
    expect(text).toContain("500");
    expect(text).toContain("1000");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: queueLagEvidence,
      evidence: {"pending": 1500, "lagSeverity": "none", "warningThreshold": 500, "criticalThreshold": 1000},
    });
    expect(empty).toBe(false);
    expect(text).toContain("Below warning");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: queueLagEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
