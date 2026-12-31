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
    expect(text).toContain("Response time");
    expect(text).not.toContain("http.latencyMs");
    expect(text).toContain("Slow change");
    expect(text).toContain("Now, on average");
    expect(text).toContain("812 ms");
    expect(text).toContain("Usually121 ms");
    expect(text).toContain("+42.25");
  });

  it("names the metric in words, never by its collector path", () => {
    const { text } = renderProblemEvidence({
      renderer: metricAnomalyEvidence,
      evidence: {"systemName": "Payments API", "fieldPath": "collectors.healthcheck-http.request.responseTimeMs", "anomalyKind": "spike", "observedValue": "812", "baselineMean": 120.5, "projectedChange": null, "startedAt": "2026-03-01T12:00:00.000Z"},
    });
    expect(text).toContain("Response time");
    expect(text).not.toContain("collectors.");
    expect(text).not.toContain("healthcheck-http");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: metricAnomalyEvidence,
      evidence: {"systemName": "Payments API", "fieldPath": "http.latencyMs", "anomalyKind": "spike", "observedValue": "812", "baselineMean": 120.5, "projectedChange": null, "startedAt": "2026-03-01T12:00:00.000Z"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("Sudden change");
    expect(text).toContain("Value812 ms");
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
