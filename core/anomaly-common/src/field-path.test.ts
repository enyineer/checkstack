import { describe, expect, it } from "bun:test";
import {
  anomalyDirectionWord,
  anomalyHeadline,
  collectorFieldPath,
  collectorPathOwner,
  describeAnomalyReading,
  fieldUnitOf,
  formatAnomalyValue,
  parseFieldPath,
  sharedFieldPath,
} from "./field-path";

describe("parseFieldPath", () => {
  it("humanizes a collector field path", () => {
    expect(
      parseFieldPath("collectors.healthcheck-http.request.responseTimeMs"),
    ).toEqual({
      label: "Response time",
      source: "HTTP · Request",
      strategy: "healthcheck-http",
    });
  });

  it("humanizes unknown shapes instead of showing the raw path", () => {
    expect(parseFieldPath("custom.value")).toEqual({
      label: "Value",
      source: "",
      strategy: "",
    });
  });

  it("labels the platform latency field and never leaves camelCase", () => {
    expect(parseFieldPath("latencyMs").label).toBe("Response time");
    for (const path of ["latencyMs", "errorRate", "custom.someValueMs", "x"]) {
      expect(parseFieldPath(path).label).not.toMatch(/[a-z][A-Z]/);
    }
  });
});

describe("anomaly wording", () => {
  const ms = "collectors.healthcheck-http.request.responseTimeMs";

  it("derives the unit from the field name", () => {
    expect(fieldUnitOf({ fieldPath: ms })).toBe("ms");
    expect(fieldUnitOf({ fieldPath: "collectors.x.y.uptimeSeconds" })).toBe("s");
    expect(fieldUnitOf({ fieldPath: "collectors.x.y.ratio" })).toBe("");
  });

  it("formats values with rounding and units", () => {
    expect(formatAnomalyValue({ fieldPath: ms, value: "412.4" })).toBe("412 ms");
    expect(formatAnomalyValue({ fieldPath: "a.b.c.ratio", value: 0.93456 })).toBe("0.93");
    expect(formatAnomalyValue({ fieldPath: "a.b.c.ok", value: "true" })).toBe("true");
    expect(formatAnomalyValue({ fieldPath: "a.b.c.ok", value: false })).toBe("false");
  });

  it("names the direction, and falls back to unusual", () => {
    expect(anomalyDirectionWord({ observed: "412", baseline: 300 })).toBe("above");
    expect(anomalyDirectionWord({ observed: 0.5, baseline: 0.99 })).toBe("below");
    expect(anomalyDirectionWord({ observed: "200", baseline: null })).toBe("unusual");
    expect(anomalyDirectionWord({ observed: "ok", baseline: 1 })).toBe("unusual");
    expect(anomalyDirectionWord({ observed: true, baseline: 1 })).toBe("unusual");
    expect(anomalyDirectionWord({ observed: 5, baseline: 5 })).toBe("unusual");
  });

  it("says long durations in seconds", () => {
    expect(formatAnomalyValue({ fieldPath: ms, value: 5760 })).toBe("5.7 s");
  });

  it("says a reading next to its usual value", () => {
    expect(
      describeAnomalyReading({ fieldPath: "latencyMs", observedValue: "720", baselineValue: 300.4 }),
    ).toBe("720 ms, usually about 300 ms");
    expect(
      describeAnomalyReading({ fieldPath: "a.b.c.state", observedValue: "DOWN", baselineValue: null }),
    ).toBe("DOWN");
  });

  it("builds a headline from the field label and direction", () => {
    expect(
      anomalyHeadline({ fields: [{ fieldPath: ms, kind: "spike", direction: "above" }] }),
    ).toBe("Response time above normal");
    expect(
      anomalyHeadline({
        fields: [{ fieldPath: "collectors.healthcheck-http.request.successRate", kind: "spike", direction: "below" }],
      }),
    ).toBe("Success rate below normal");
    expect(
      anomalyHeadline({ fields: [{ fieldPath: ms, kind: "drift", direction: "above" }] }),
    ).toBe("Response time drifting up");
    expect(
      anomalyHeadline({
        fields: [
          { fieldPath: "collectors.metricstream.metric-window.ratio", kind: "spike", direction: "unusual" },
        ],
      }),
    ).toBe("Ratio unusual");
  });

  it("humanizes an unknown shape instead of showing the raw path and counts several metrics", () => {
    expect(
      anomalyHeadline({ fields: [{ fieldPath: "custom.value", kind: "spike", direction: "above" }] }),
    ).toBe("Value above normal");
    expect(
      anomalyHeadline({
        fields: [
          { fieldPath: ms, kind: "spike", direction: "above" },
          { fieldPath: "collectors.a.b.c", kind: "spike", direction: "below" },
          { fieldPath: "collectors.a.b.d", kind: "drift", direction: "above" },
        ],
      }),
    ).toBe("3 metrics unusual");
  });
});

describe("paths of checks with several items of one type", () => {
  const shared = collectorFieldPath({
    collectorId: "healthcheck-http.request",
    fieldName: "responseTimeMs",
  });
  const item = collectorFieldPath({
    collectorId: "healthcheck-http.request",
    instanceId: "8f.14#x",
    fieldName: "responseTimeMs",
  });

  it("reads the same to a person and shares the settings of its type", () => {
    expect(shared).toBe("collectors.healthcheck-http.request.responseTimeMs");
    expect(item).not.toBe(shared);
    expect(parseFieldPath(item)).toEqual(parseFieldPath(shared));
    expect(sharedFieldPath({ fieldPath: item })).toBe(shared);
    expect(sharedFieldPath({ fieldPath: shared })).toBe(shared);
  });

  it("names the check item a field belongs to", () => {
    expect(collectorPathOwner({ fieldPath: shared })).toBe("collectors.healthcheck-http.request");
    expect(collectorPathOwner({ fieldPath: item })).toBe(
      "collectors.healthcheck-http.request#8f.14#x",
    );
    expect(collectorPathOwner({ fieldPath: "latencyMs" })).toBe("");
  });
});
