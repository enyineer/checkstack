import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { metricAnomalyEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("metricAnomalyEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: metricAnomalyEvidence,
      evidence: {"systemName": "Payments API", "fieldPath": "http.latencyMs", "anomalyKind": "drift", "observedValue": "812", "baselineMean": 120.5, "projectedChange": 42.25, "startedAt": "2026-03-01T12:00:00.000Z"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("Payments API");
    expect(text).toContain("http.latencyMs");
    expect(text).toContain("Trend drift");
    expect(text).toContain("Current mean");
    expect(text).toContain("812");
    expect(text).toContain("120.50");
    expect(text).toContain("+42.25");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: metricAnomalyEvidence,
      evidence: {"systemName": "Payments API", "fieldPath": "http.latencyMs", "anomalyKind": "spike", "observedValue": "812", "baselineMean": 120.5, "projectedChange": null, "startedAt": "2026-03-01T12:00:00.000Z"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("Spike");
    expect(text).toContain("Observed");
    expect(text).not.toContain("Projected change");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: metricAnomalyEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
