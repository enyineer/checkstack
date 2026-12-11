import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, renderProblemEvidence } from "@checkstack/test-utils-frontend";
import { metricScrapeFailingEvidence } from "./problem-evidence";

afterEach(() => cleanup());

describe("metricScrapeFailingEvidence", () => {
  it("renders the stored evidence", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: metricScrapeFailingEvidence,
      evidence: {"sourceId": "src-1", "sourceName": "node-exporter", "consecutiveFailures": 4, "lastError": "connection refused"},
    });
    expect(empty).toBe(false);
    expect(text).toContain("node-exporter");
    expect(text).toContain("4");
    expect(text).toContain("connection refused");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { text, empty } = renderProblemEvidence({
      renderer: metricScrapeFailingEvidence,
      evidence: {"sourceId": "src-1", "sourceName": "node-exporter", "consecutiveFailures": 4, "lastError": null},
    });
    expect(empty).toBe(false);
    expect(text).not.toContain("connection refused");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { empty } = renderProblemEvidence({
      renderer: metricScrapeFailingEvidence,
      evidence: { unrelated: true },
    });
    expect(empty).toBe(true);
  });
});
