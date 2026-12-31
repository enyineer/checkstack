import { describe, expect, it } from "bun:test";
import {
  DELETED_CHECK_LABEL,
  UNKNOWN_SYSTEM_LABEL,
  runHistoryHeading,
  runSubjectLabels,
  runTitle,
} from "./run-subjects.logic";

const UUID = "fca994c8-1b2d-4f0e-9a51-0b6c1c7e2d11";

describe("runSubjectLabels", () => {
  // Regression (final UX critique H2): "System ID" / "Configuration ID" columns.
  it("names the system and the check, never their ids", () => {
    const labels = runSubjectLabels({
      run: { systemId: UUID, configurationName: "Checkout API" },
      systemNames: new Map([[UUID, "Shop"]]),
    });
    expect(labels).toEqual({ system: "Shop", check: "Checkout API" });
  });

  it("says what it does not know instead of falling back to the id", () => {
    const labels = runSubjectLabels({ run: { systemId: UUID }, systemNames: new Map() });
    expect(labels).toEqual({ system: UNKNOWN_SYSTEM_LABEL, check: DELETED_CHECK_LABEL });
    expect(JSON.stringify(labels)).not.toContain(UUID.slice(0, 8));
  });
});

describe("runHistoryHeading", () => {
  it("uses the names in the title", () => {
    expect(runHistoryHeading({ checkName: "Checkout API", systemName: "Shop" })).toEqual({
      title: "Runs of Checkout API",
      subtitle: "Every run of this health check on Shop",
    });
  });

  it("never doubles the word when the check name ends in \"runs\"", () => {
    expect(runHistoryHeading({ checkName: "Player runs", systemName: "Schwifty" }).title).toBe(
      "Runs of Player runs",
    );
  });

  it("stays readable while the names load", () => {
    expect(runHistoryHeading({ checkName: undefined, systemName: undefined }).title).toBe("Health check runs");
  });
});

describe("runTitle", () => {
  // BC-66: every run's sheet and breadcrumb said "Run detail".
  it("names the check, the result and the time", () => {
    expect(runTitle({ checkName: "Checkout API health", verdict: "failed", at: "14:05" })).toBe(
      "Checkout API health, failed 14:05",
    );
    expect(runTitle({ checkName: "Orders DB", verdict: "transportFailure", at: "14:05" })).toBe(
      "Orders DB, could not complete 14:05",
    );
  });
});
