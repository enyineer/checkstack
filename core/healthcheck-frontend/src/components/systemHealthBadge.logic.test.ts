import { describe, it, expect } from "bun:test";
import { resolveHealthBadge, showNoChecksHint } from "./systemHealthBadge.logic";

describe("resolveHealthBadge", () => {
  it("renders no badge for a healthy system", () => {
    expect(resolveHealthBadge({ status: "healthy" })).toBeNull();
  });

  it("renders NO badge for an unknown (unmeasured) system - regression for the false 'Degraded'", () => {
    // A system with no checks (or none run yet) is `unknown`. It must NOT show
    // "Degraded": that was the bug where the badge only excluded `healthy`.
    expect(resolveHealthBadge({ status: "unknown" })).toBeNull();
  });

  it("renders no badge while status is still loading (undefined)", () => {
    expect(resolveHealthBadge({ status: undefined })).toBeNull();
  });

  it("renders a degraded 'Degraded' badge for a degraded system", () => {
    expect(resolveHealthBadge({ status: "degraded" })).toEqual({
      status: "degraded",
      label: "Degraded",
    });
  });

  it("renders a down 'Unhealthy' badge for an unhealthy system", () => {
    expect(resolveHealthBadge({ status: "unhealthy" })).toEqual({
      status: "down",
      label: "Unhealthy",
    });
  });

  it("appends the incident override reason without changing the status", () => {
    expect(
      resolveHealthBadge({
        status: "unhealthy",
        overrideReason: "Checkout outage",
      }),
    ).toEqual({
      status: "down",
      label: "Unhealthy - forced by incident: Checkout outage",
    });
  });

  describe("with the resolved system status (Systems list)", () => {
    it("shows Down for a major incident with healthy checks", () => {
      expect(
        resolveHealthBadge({ status: "healthy", resolvedStatus: "down" }),
      ).toEqual({ status: "down", label: "Down" });
    });

    it("shows nothing for a minor-only system (resolved up) even when it has no checks", () => {
      expect(
        resolveHealthBadge({ status: "healthy", resolvedStatus: "up" }),
      ).toBeNull();
      expect(
        resolveHealthBadge({ status: "unknown", resolvedStatus: "nodata" }),
      ).toBeNull();
    });

    it("keeps the check detail when the checks report the same problem", () => {
      expect(
        resolveHealthBadge({
          status: "unhealthy",
          overrideReason: "Checkout outage",
          resolvedStatus: "down",
        }),
      ).toEqual({
        status: "down",
        label: "Unhealthy - forced by incident: Checkout outage",
      });
    });

    it("the resolved status wins over the checks (degraded checks, down verdict)", () => {
      expect(
        resolveHealthBadge({ status: "degraded", resolvedStatus: "down" }),
      ).toEqual({ status: "down", label: "Down" });
    });
  });

  it("does not manufacture a badge from an override reason when the status itself is unknown", () => {
    // The status decides whether there is a badge at all; an override reason on
    // an unmeasured system must not resurrect the false "Degraded".
    expect(
      resolveHealthBadge({ status: "unknown", overrideReason: "stale" }),
    ).toBeNull();
  });
});

// Regression (final UX critique L6): a system without checks read "No data".
describe("showNoChecksHint", () => {
  it("says so only once the counts are in and the system has no check", () => {
    expect(showNoChecksHint({ countsLoaded: true, count: 0 })).toBe(true);
    expect(showNoChecksHint({ countsLoaded: false, count: 0 })).toBe(false);
    expect(showNoChecksHint({ countsLoaded: true, count: 2 })).toBe(false);
  });
});
