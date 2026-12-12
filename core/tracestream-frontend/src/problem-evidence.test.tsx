import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { traceErrorSpikeEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("traceErrorSpikeEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: traceErrorSpikeEvidence,
      evidence: {"streamName": "api-traces", "errorSpanCount": 75, "threshold": 40, "trailingAvgPerMinute": 4, "minuteStart": "2026-03-01T12:00:00.000Z"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("api-traces");
    expect(text).toContain("75");
    expect(text).toContain("40");
    expect(text).toContain("4");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: traceErrorSpikeEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
