import { describe, expect, it } from "bun:test";
import {
  anomaliesTabFromSearch,
  anomalyPageInput,
  anomalyStateWord,
  describeDeviation,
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
  it("describes a spike against its baseline", () => {
    expect(
      describeDeviation({
        anomaly: {
          observedValue: "412.4",
          baselineValue: 300,
          deviation: 4.08,
          kind: "spike",
          direction: "above",
        },
      }),
    ).toBe("412 against a 300 baseline (+4.1σ)");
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
