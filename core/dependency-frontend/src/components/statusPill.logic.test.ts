import { describe, expect, test } from "bun:test";
import {
  derivedStateStatusKind,
  impactTypeStatusKind,
  ownStatusKind,
} from "./statusPill.logic";

describe("ownStatusKind", () => {
  test("maps down-like values to down", () => {
    for (const v of ["down", "DOWN", "critical", "error", "unhealthy"]) {
      expect(ownStatusKind({ ownStatus: v })).toBe("down");
    }
  });

  test("maps degraded-like values to degraded", () => {
    for (const v of ["degraded", "warn", "Warning"]) {
      expect(ownStatusKind({ ownStatus: v })).toBe("degraded");
    }
  });

  test("maps healthy-like values to up", () => {
    for (const v of ["operational", "ok", "Healthy", "up"]) {
      expect(ownStatusKind({ ownStatus: v })).toBe("up");
    }
  });

  test("falls back to neutral for unknown values", () => {
    expect(ownStatusKind({ ownStatus: "pending" })).toBe("neutral");
    expect(ownStatusKind({ ownStatus: "" })).toBe("neutral");
  });
});

describe("derivedStateStatusKind", () => {
  test("down -> down, degraded -> degraded, info -> neutral", () => {
    expect(derivedStateStatusKind({ state: "down" })).toBe("down");
    expect(derivedStateStatusKind({ state: "degraded" })).toBe("degraded");
    expect(derivedStateStatusKind({ state: "info" })).toBe("neutral");
  });
});

describe("impactTypeStatusKind", () => {
  test("critical -> down, degraded -> degraded, informational -> neutral", () => {
    expect(impactTypeStatusKind({ impactType: "critical" })).toBe("down");
    expect(impactTypeStatusKind({ impactType: "degraded" })).toBe("degraded");
    expect(impactTypeStatusKind({ impactType: "informational" })).toBe("neutral");
  });
});
