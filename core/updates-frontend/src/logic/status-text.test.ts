import { describe, expect, it } from "bun:test";
import type { UpdateCheckResult } from "@checkstack/updates-common";
import { describeUpdateStatus, updateStatusText } from "./status-text";

const base: UpdateCheckResult = {
  checkedAt: "2026-01-01T00:00:00.000Z",
  outcome: "ok",
  latestVersion: "v1.0.1",
  updateAvailable: true,
  url: "https://github.com/enyineer/checkstack/releases/tag/v1.0.1",
  reason: null,
};

describe("describeUpdateStatus", () => {
  it("is off when the check is disabled", () => {
    expect(describeUpdateStatus({ lastCheck: base, lastError: null, enabled: false })).toEqual({
      kind: "off",
    });
  });

  it("is never when no check has run", () => {
    expect(describeUpdateStatus({ lastCheck: null, lastError: null, enabled: true })).toEqual({
      kind: "never",
    });
  });

  it("is available with the version and link", () => {
    expect(describeUpdateStatus({ lastCheck: base, lastError: null, enabled: true })).toEqual({
      kind: "available",
      version: "v1.0.1",
      url: "https://github.com/enyineer/checkstack/releases/tag/v1.0.1",
    });
  });

  it("is up to date when no newer release is available", () => {
    expect(
      describeUpdateStatus({
        lastCheck: { ...base, updateAvailable: false },
        lastError: null,
        enabled: true,
      }),
    ).toEqual({ kind: "up-to-date", latestVersion: "v1.0.1" });
  });

  it("is unknown for an unparsable running version", () => {
    expect(
      describeUpdateStatus({
        lastCheck: null,
        lastError: {
          ...base,
          outcome: "error",
          latestVersion: null,
          updateAvailable: false,
          url: null,
          reason: "unparsable-version",
        },
        enabled: true,
      }),
    ).toEqual({ kind: "unknown" });
  });

  it("is error for a failed check", () => {
    expect(
      describeUpdateStatus({
        lastCheck: null,
        lastError: {
          ...base,
          outcome: "error",
          latestVersion: null,
          updateAvailable: false,
          url: null,
          reason: "http-503",
        },
        enabled: true,
      }),
    ).toEqual({ kind: "error", reason: "http-503" });
  });
});

describe("describeUpdateStatus after a failure", () => {
  it("keeps the last successful result", () => {
    expect(
      describeUpdateStatus({
        lastCheck: base,
        lastError: { ...base, outcome: "error", reason: "timeout" },
        enabled: true,
      }).kind,
    ).toBe("available");
  });

  it("says unknown when no release was found", () => {
    expect(
      describeUpdateStatus({
        lastCheck: null,
        lastError: { ...base, outcome: "error", reason: "no-release-found" },
        enabled: true,
      }),
    ).toEqual({ kind: "no-release" });
  });
});

describe("updateStatusText", () => {
  it("words each state for a person", () => {
    expect(updateStatusText({ kind: "off" })).toBe("Turned off");
    expect(updateStatusText({ kind: "never" })).toBe(
      "No update check has run yet. Select Check now to look for a newer release.",
    );
    expect(updateStatusText({ kind: "up-to-date", latestVersion: "v1.0.0" })).toBe(
      "Up to date",
    );
    expect(
      updateStatusText({ kind: "available", version: "v1.0.1", url: null }),
    ).toBe("v1.0.1 is available");
    expect(updateStatusText({ kind: "unknown" })).toContain("Unknown");
    expect(updateStatusText({ kind: "error", reason: "timeout" })).toContain(
      "failed",
    );
  });
});
