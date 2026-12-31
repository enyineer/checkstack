import { describe, expect, it } from "bun:test";
import {
  anomalyFilterKey,
  anomalyLandingLine,
  anomaliesTabFromSearch,
  anomalyPageInput,
  anomalyStateWord,
  describeFactor,
  detectedView,
  detectedViewCount,
  DETECTED_VIEWS,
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
  it("open view: confirmed anomalies only, no time window", () => {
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
      states: ["anomaly"],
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
  it("counts what each view lists", () => {
    expect(detectedViewCount({ view: "open", counts })).toBe(2);
    expect(detectedViewCount({ view: "early", counts })).toBe(3);
    expect(detectedViewCount({ view: "suppressed", counts })).toBe(1);
    expect(detectedViewCount({ view: "history", counts })).toBeUndefined();
    expect(detectedViewCount({ view: "open", counts: undefined })).toBeUndefined();
  });
});

describe("DETECTED_VIEWS", () => {
  it("each view has its own name and sentence, and Open does not promise watched values", () => {
    expect(new Set(DETECTED_VIEWS.map((view) => view.description)).size).toBe(DETECTED_VIEWS.length);
    expect(detectedView({ view: "open" }).description).toBe(
      "Confirmed anomalies that are still going on.",
    );
    expect(DETECTED_VIEWS.map((view) => view.label)).toEqual([
      "Open",
      "Possible",
      "Ignored",
      "History",
    ]);
  });
});

describe("describeFactor", () => {
  const spike = { observedValue: "5760", baselineValue: 2400, kind: "spike" as const };

  it("says how far a value is from the usual one, never in sigma", () => {
    expect(describeFactor({ anomaly: spike })).toBe("2.4 times higher than usual");
    expect(describeFactor({ anomaly: { ...spike, observedValue: "120", baselineValue: 480 } })).toBe(
      "4 times lower than usual",
    );
  });

  it("says nothing where a ratio means nothing", () => {
    for (const change of [
      { observedValue: "DOWN" },
      { observedValue: "" },
      { baselineValue: null },
      { baselineValue: 0 },
      { observedValue: "2401" },
      { kind: "drift" as const },
    ]) {
      expect(describeFactor({ anomaly: { ...spike, ...change } })).toBeUndefined();
    }
  });
});

describe("anomalyStateWord", () => {
  it("prefers Ignored over the state for open rows", () => {
    expect(
      anomalyStateWord({ anomaly: { state: "anomaly", suppressedAt: "x" } }),
    ).toBe("Ignored");
    expect(
      anomalyStateWord({ anomaly: { state: "recovered", suppressedAt: "x" } }),
    ).toBe("Recovered");
    expect(
      anomalyStateWord({ anomaly: { state: "suspicious", suppressedAt: null } }),
    ).toBe("Possible");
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

describe("anomalyFilterKey", () => {
  const key = (from: string, view: "history" | "open" = "history") =>
    anomalyFilterKey({
      view,
      systemId: undefined,
      environmentId: undefined,
      timeRange: { from, to: "now" },
    });

  it("is another list for another time range of the history only", () => {
    expect(key("now-24h")).not.toBe(key("now-30d"));
    expect(key("now-24h", "open")).toBe(key("now-30d", "open"));
  });
});
