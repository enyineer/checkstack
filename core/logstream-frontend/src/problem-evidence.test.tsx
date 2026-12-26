import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { logErrorSpikeEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("logErrorSpikeEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: logErrorSpikeEvidence,
      evidence: {"streamName": "api-logs", "errorFatalCount": 250, "threshold": 100, "trailingAvgPerMinute": 12, "minuteStart": "2026-03-01T12:00:00.000Z"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("api-logs");
    expect(text).toContain("250");
    expect(text).toContain("100");
    expect(text).toContain("12");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: logErrorSpikeEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
