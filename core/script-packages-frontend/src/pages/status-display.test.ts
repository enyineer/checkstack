import { describe, expect, it } from "bun:test";
import {
  auditPostureKind,
  installStatusKind,
  satelliteSyncKind,
} from "./status-display";

describe("installStatusKind", () => {
  it("maps known install statuses through the common mapper", () => {
    expect(installStatusKind("ready")).toBe("up");
    expect(installStatusKind("installing")).toBe("neutral");
    expect(installStatusKind("error")).toBe("down");
    expect(installStatusKind("idle")).toBe("neutral");
  });

  it("falls back to neutral for undefined or unrecognized values", () => {
    expect(installStatusKind(undefined)).toBe("neutral");
    expect(installStatusKind("bogus")).toBe("neutral");
  });
});

describe("satelliteSyncKind", () => {
  it("maps known satellite sync statuses through the common mapper", () => {
    expect(satelliteSyncKind("ready")).toBe("up");
    expect(satelliteSyncKind("syncing")).toBe("neutral");
    expect(satelliteSyncKind("pending")).toBe("neutral");
    expect(satelliteSyncKind("error")).toBe("down");
  });

  it("falls back to neutral for unrecognized values", () => {
    expect(satelliteSyncKind("bogus")).toBe("neutral");
  });
});

describe("auditPostureKind", () => {
  it("is up when there are no open advisories", () => {
    expect(auditPostureKind({ total: 0 })).toBe("up");
    expect(
      auditPostureKind({
        total: 0,
        counts: { critical: 0, high: 0, moderate: 0, low: 0 },
      }),
    ).toBe("up");
  });

  it("is down when any critical advisory is present", () => {
    expect(
      auditPostureKind({
        total: 3,
        counts: { critical: 1, high: 2, moderate: 0, low: 0 },
      }),
    ).toBe("down");
  });

  it("is degraded when the worst advisory is high", () => {
    expect(
      auditPostureKind({
        total: 2,
        counts: { critical: 0, high: 2, moderate: 0, low: 0 },
      }),
    ).toBe("degraded");
  });

  it("is neutral when only moderate or low advisories remain", () => {
    expect(
      auditPostureKind({
        total: 3,
        counts: { critical: 0, high: 0, moderate: 1, low: 2 },
      }),
    ).toBe("neutral");
  });

  it("falls back to down when advisories exist without a breakdown", () => {
    expect(auditPostureKind({ total: 5 })).toBe("down");
    expect(
      auditPostureKind({
        total: 5,
        counts: { critical: 0, high: 0, moderate: 0, low: 0 },
      }),
    ).toBe("down");
  });
});
