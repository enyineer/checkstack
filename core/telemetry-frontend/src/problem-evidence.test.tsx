import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { telemetrySourceFailingEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("telemetrySourceFailingEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: telemetrySourceFailingEvidence,
      evidence: {"sourceName": "prod-otel", "sourceTypeId": "otlp", "consecutiveFailures": 3, "lastError": "timeout"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("prod-otel");
    expect(text).toContain("otlp");
    expect(text).toContain("3");
    expect(text).toContain("timeout");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: telemetrySourceFailingEvidence,
      evidence: {"sourceName": "prod-otel", "sourceTypeId": "otlp", "consecutiveFailures": 3, "lastError": null},
    });
    expect(empty).toBe(false);
    expect(text).not.toContain("Last error");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: telemetrySourceFailingEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
