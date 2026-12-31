import { describe, expect, it } from "bun:test";
import {
  coverageWarning,
  reachIncomplete,
  unreadSourceNames,
} from "./situationCoverage.logic";

describe("unreadSourceNames", () => {
  it("is empty when every source was read", () => {
    expect(unreadSourceNames({ failedSources: [] })).toEqual([]);
  });

  it("names hub sources in plain words, health checks first", () => {
    expect(
      unreadSourceNames({ failedSources: ["slo", "healthcheck"] }),
    ).toEqual(["health checks", "SLOs"]);
  });

  it("does not repeat health checks when the open issues missed them too", () => {
    expect(
      unreadSourceNames({
        failedSources: ["healthcheck"],
        failedIssueSources: ["healthcheck.issues"],
      }),
    ).toEqual(["health checks"]);
  });

  it("uses the triage label for an issue source without a word here", () => {
    expect(
      unreadSourceNames({
        failedSources: [],
        failedIssueSources: ["logstream.issues"],
        issueSourceLabels: { "logstream.issues": "Log spikes" },
      }),
    ).toEqual(["Log spikes"]);
  });

  it("never shows a raw id", () => {
    expect(unreadSourceNames({ failedSources: ["acme.thing"] })).toEqual([
      "another source",
    ]);
  });
});

describe("coverageWarning", () => {
  it("is absent when nothing failed", () => {
    expect(coverageWarning({ failedSources: [] })).toBeUndefined();
  });

  it("says the health checks could not be read and that this is no all clear", () => {
    expect(coverageWarning({ failedSources: ["healthcheck"] })).toBe(
      "Could not read health checks. Problems may be missing here.",
    );
  });

  it("joins several names", () => {
    expect(
      coverageWarning({ failedSources: ["healthcheck", "incident", "slo"] }),
    ).toBe(
      "Could not read health checks, incidents and SLOs. Problems may be missing here.",
    );
  });
});

describe("reachIncomplete", () => {
  it("is true only when a source of the Used by list failed", () => {
    expect(reachIncomplete({ failedSources: ["healthcheck"] })).toBe(false);
    expect(reachIncomplete({ failedSources: ["dependency"] })).toBe(true);
    expect(reachIncomplete({ failedSources: ["status-page"] })).toBe(true);
  });
});
