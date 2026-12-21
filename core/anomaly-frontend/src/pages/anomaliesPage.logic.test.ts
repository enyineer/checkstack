import { describe, expect, it } from "bun:test";
import {
  anomalyLandingLine,
  anomaliesTabFromSearch,
  anomalyPageInput,
  anomalyStateWord,
  describeDeviation,
  describeDeviationDetail,
  detectedViewCount,
  detectedViewFromSearch,
} from "./anomaliesPage.logic";

const range = {
  start: new Date("2026-12-01T00:00:00Z"),
  end: new Date("2026-12-02T00:00:00Z"),
};

describe("tab and view from the URL", () => {
  it("defaults to detected / open", () => {
    const search = new URLSearchParams("");
    expect(anomaliesTabFromSearch({ search })).toBe("detected");
    expect(detectedViewFromSearch({ search })).toBe("open");
  });

  it("reads rules and history, ignoring unknown values", () => {
    expect(
      anomaliesTabFromSearch({ search: new URLSearchParams("tab=rules") }),
    ).toBe("rules");
    expect(
      detectedViewFromSearch({ search: new URLSearchParams("view=history") }),
    ).toBe("history");
    expect(
      detectedViewFromSearch({ search: new URLSearchParams("view=early") }),
    ).toBe("early");
    expect(
      detectedViewFromSearch({ search: new URLSearchParams("view=bogus") }),
    ).toBe("open");
  });
});

describe("anomalyPageInput", () => {
  it("open view: open states, active only, no time window", () => {
    expect(
      anomalyPageInput({
        view: "open",
        systemId: "sys-1",
        environmentId: "env-1",
        range,
        cursor: undefined,
      }),
    ).toEqual({
      limit: 50,
      systemIds: ["sys-1"],
      environmentId: "env-1",
      states: ["anomaly", "suspicious"],
      suppression: "active",
    });
  });

  it("history view applies the time range and the cursor", () => {
    expect(
      anomalyPageInput({
        view: "history",
        systemId: undefined,
        environmentId: undefined,
        range,
        cursor: "abc",
      }),
    ).toEqual({
      limit: 50,
      cursor: "abc",
      suppression: "all",
      startDate: range.start,
      endDate: range.end,
    });
  });

  it("early view lists only unconfirmed rows and respects the system", () => {
    expect(
      anomalyPageInput({
        view: "early",
        systemId: "sys-1",
        environmentId: undefined,
        range,
        cursor: undefined,
      }),
    ).toEqual({
      limit: 50,
      systemIds: ["sys-1"],
      states: ["suspicious"],
      suppression: "active",
    });
  });

  it("suppressed view lists only suppressed rows", () => {
    expect(
      anomalyPageInput({
        view: "suppressed",
        systemId: undefined,
        environmentId: undefined,
        range,
        cursor: undefined,
      }),
    ).toEqual({ limit: 50, suppression: "suppressed" });
  });
});

describe("detectedViewCount", () => {
  const counts = { active: 2, suspicious: 3, suppressed: 1 };
  it("sums open rows and reports suppressed", () => {
    expect(detectedViewCount({ view: "open", counts })).toBe(5);
    expect(detectedViewCount({ view: "early", counts })).toBe(3);
    expect(detectedViewCount({ view: "suppressed", counts })).toBe(1);
    expect(detectedViewCount({ view: "history", counts })).toBeUndefined();
    expect(detectedViewCount({ view: "open", counts: undefined })).toBeUndefined();
  });
});

describe("describeDeviation", () => {
  const spike = {
    observedValue: "5760",
    baselineValue: 2400,
    deviation: 3.1,
    kind: "spike" as const,
    direction: "above" as const,
  };

  it("describes a spike with its unit and a plain ratio, never sigma", () => {
    const text = describeDeviation({
      anomaly: spike,
      fieldPath: "latencyMs",
    });
    expect(text).toBe("5.7 s, usually 2.4 s (2.4x higher)");
    expect(text).not.toContain("σ");
  });

  it("keeps sub-second values in ms and handles lower readings", () => {
    expect(
      describeDeviation({
        anomaly: { ...spike, observedValue: "120", baselineValue: 480, direction: "below" },
        fieldPath: "latencyMs",
      }),
    ).toBe("120 ms, usually 480 ms (4.0x lower)");
  });

  it("puts the sigma value in the tooltip text", () => {
    expect(describeDeviationDetail({ anomaly: spike })).toBe(
      "3.1 standard deviations above normal",
    );
  });

  it("falls back to the raw value without a baseline", () => {
    expect(
      describeDeviation({
        anomaly: {
          observedValue: "DOWN",
          baselineValue: null,
          deviation: 0,
          kind: "drift",
          direction: "changed",
        },
        fieldPath: "collectors.x.y.state",
      }),
    ).toBe("DOWN");
  });
});

describe("anomalyStateWord", () => {
  it("prefers Suppressed over the state for open rows", () => {
    expect(
      anomalyStateWord({ anomaly: { state: "anomaly", suppressedAt: "x" } }),
    ).toBe("Suppressed");
    expect(
      anomalyStateWord({ anomaly: { state: "recovered", suppressedAt: "x" } }),
    ).toBe("Recovered");
    expect(
      anomalyStateWord({ anomaly: { state: "suspicious", suppressedAt: null } }),
    ).toBe("Suspicious");
  });
});

describe("anomalyLandingLine", () => {
  it("never reads as an all-clear when no health check exists", () => {
    expect(anomalyLandingLine({ open: 0, checkCount: 0 }).text).toBe("Not set up yet");
  });
  it("reports counts", () => {
    expect(anomalyLandingLine({ open: 0, checkCount: 2 }).text).toBe("No open anomalies");
    expect(anomalyLandingLine({ open: 2, checkCount: 2 }).text).toBe("2 open anomalies");
  });
});
