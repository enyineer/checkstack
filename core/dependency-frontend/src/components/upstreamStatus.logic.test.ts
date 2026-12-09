import { describe, expect, it } from "bun:test";
import { resolveUpstreamStatus } from "./upstreamStatus.logic";

describe("resolveUpstreamStatus", () => {
  it("shows an upstream with healthy checks and an open major incident as down", () => {
    expect(resolveUpstreamStatus({ health: "healthy", verdict: "down" })).toBe("down");
  });

  it("shows an upstream with a major incident and no checks as down, not no data", () => {
    expect(resolveUpstreamStatus({ health: "unknown", verdict: "down" })).toBe("down");
    expect(resolveUpstreamStatus({ health: undefined, verdict: "down" })).toBe("down");
  });

  it("keeps a minor-incident-only upstream up (a neutral verdict is null)", () => {
    expect(resolveUpstreamStatus({ health: "healthy", verdict: null })).toBe("up");
  });

  it("falls back to the measured health when triage did not answer", () => {
    expect(resolveUpstreamStatus({ health: "unhealthy", verdict: undefined })).toBe("down");
  });

  it("has no status until some source answers", () => {
    expect(resolveUpstreamStatus({ health: undefined, verdict: undefined })).toBeNull();
    expect(resolveUpstreamStatus({ health: undefined, verdict: null })).toBeNull();
  });
});
