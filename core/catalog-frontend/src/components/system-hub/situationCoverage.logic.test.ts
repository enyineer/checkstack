import { describe, expect, it } from "bun:test";
import { coverageWarning } from "./situationCoverage.logic";

const sourceLabels = {
  healthcheck: "health checks",
  incident: "incidents",
  slo: "SLOs",
  "acme.cost": "cost reports",
};

describe("coverageWarning", () => {
  it("is absent when nothing failed", () => {
    expect(coverageWarning({ failedSources: [] })).toBeUndefined();
  });

  it("says the health checks could not be read and that this is no all clear", () => {
    expect(
      coverageWarning({ failedSources: ["healthcheck"], sourceLabels }),
    ).toBe("Could not read health checks. Problems may be missing here.");
  });

  it("names any contributor by its own label and joins several", () => {
    expect(
      coverageWarning({
        failedSources: ["acme.cost", "healthcheck", "slo"],
        sourceLabels,
      }),
    ).toBe(
      "Could not read cost reports, health checks and SLOs. Problems may be missing here.",
    );
  });

  it("never shows a raw id", () => {
    expect(coverageWarning({ failedSources: ["gone.source"] })).toBe(
      "Could not read another source. Problems may be missing here.",
    );
  });

  it("does not repeat a plugin the open issues missed too", () => {
    expect(
      coverageWarning({
        failedSources: ["healthcheck"],
        sourceLabels,
        failedIssueSources: ["healthcheck.issues"],
        issueSourceLabels: { "healthcheck.issues": "Health checks" },
      }),
    ).toBe("Could not read health checks. Problems may be missing here.");
  });

  it("lists issue sources that only the open issues missed", () => {
    expect(
      coverageWarning({
        failedSources: [],
        failedIssueSources: ["logstream.issues"],
        issueSourceLabels: { "logstream.issues": "Log spikes" },
      }),
    ).toBe("Not checked: Log spikes. Problems may be missing here.");
  });
});
